import { createHash, randomBytes } from "node:crypto";
import type { z } from "zod";
import type { User } from "./auth";
import { type Query, query, tx } from "./db";
import { AppError } from "./errors";
import type { addInput, Cart, menuOutput, Order, placeOutput, previewInput, previewOutput, searchInput, searchOutput } from "./schemas";

export const RECONFIRM_ABOVE = 2000;
const CONFIRMATION_MINUTES = 10;
const SPEED_KMPH = 25;

/** Seconds after placing at which each status starts. Compressed so a whole delivery can be watched in a demo. */
export const TIMELINE = [
  ["DELIVERED", 240], ["OUT_FOR_DELIVERY", 120], ["PREPARING", 60], ["ACCEPTED", 20], ["PLACED", 0],
] as const;

type Row = {
  id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; spice_level: number;
  allergens: string[]; price: number; prep_minutes: number; rating: number;
  r_id: string; r_name: string; city: string; cuisine: string; lat: number; lng: number;
  r_rating: number; open_hours: string; is_open: boolean; price_band: number;
};
// restaurants.description is deliberately absent: it is untrusted text and must never reach a model.
const DISH_SQL = `SELECT d.id, d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens, d.price, d.prep_minutes, d.rating,
  r.id r_id, r.name r_name, r.city, r.cuisine, r.lat, r.lng, r.rating r_rating, r.open_hours, r.is_open, r.price_band
  FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id`;

function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export const travelMinutes = (user: { lat: number; lng: number }, r: { lat: number; lng: number }) => Math.ceil((distanceKm(user, r) / SPEED_KMPH) * 60);

// ---- Guardrails: every path to an order goes through these ----

function dietProblem(diet: User["diet"], d: Row) {
  const ok = diet === "nonveg" || d.veg_type === "veg" ? diet !== "jain" || d.jain_friendly : diet === "eggetarian" && d.veg_type === "egg";
  return ok ? null : `${d.name} does not fit a ${diet} diet`;
}
function allergenProblem(avoid: readonly string[], d: Row) {
  const hits = d.allergens.filter((a) => avoid.includes(a));
  return hits.length ? `${d.name} contains ${hits.join(" and ")}, which the user must avoid` : null;
}
const unsafeReason = (user: User, d: Row) => allergenProblem(user.allergens, d) ?? dietProblem(user.diet, d);

function assertOrderable(user: User, d: Row) {
  const unsafe = unsafeReason(user, d);
  if (unsafe) throw new AppError("unsafe_dish", `Blocked: ${unsafe}. Offer a safe alternative.`, 422);
  if (!d.is_open) throw new AppError("restaurant_closed", `${d.r_name} is closed and cannot take orders`, 409);
  if (d.city !== user.city) throw new AppError("out_of_area", `${d.r_name} is in ${d.city} and does not deliver to ${user.city}`, 409);
}

// ---- Catalogue ----

const toDish = (user: User, d: Row) => ({
  id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, jain_friendly: d.jain_friendly, spice_level: d.spice_level,
  allergens: d.allergens, rating: d.rating, eta_minutes: d.prep_minutes + travelMinutes(user, d),
});
const toRestaurant = (user: User, d: Row) => ({
  id: d.r_id, name: d.r_name, city: d.city, cuisine: d.cuisine, rating: d.r_rating, price_band: d.price_band, is_open: d.is_open,
  open_hours: d.open_hours, distance_km: Math.round(distanceKm(user, d) * 10) / 10, travel_minutes: travelMinutes(user, d),
});

export async function searchRestaurants(user: User, f: z.infer<typeof searchInput>): Promise<z.infer<typeof searchOutput>> {
  const rows = await query<Row>(`${DISH_SQL} WHERE r.city = $1`, [user.city]);
  const words = (f.query ?? "").toLowerCase().split(/\s+/).map((w) => w.replace(/s$/, "")).filter(Boolean);
  const matches = rows.filter((d) => {
    // Models put diet words in the query, but dish names do not contain them.
    const text = `${d.name} ${d.r_name} ${d.cuisine} ${d.jain_friendly ? "jain" : ""} ${d.veg_type === "veg" ? "vegetarian" : ""}`.toLowerCase();
    const eta = d.prep_minutes + travelMinutes(user, d);
    return words.every((w) => text.includes(w)) && (f.include_closed || d.is_open) && (!f.cuisine || d.cuisine === f.cuisine) &&
      (!f.veg_only || d.veg_type === "veg") && d.price <= (f.max_price ?? Infinity) && d.r_rating >= (f.min_rating ?? 0) &&
      eta <= (f.max_eta_minutes ?? Infinity) && d.spice_level >= (f.min_spice ?? 0) && d.spice_level <= (f.max_spice ?? 5);
  });

  const skipped = { allergens: 0, diet: 0 };
  const avoid = [...user.allergens, ...(f.exclude_allergens ?? [])];
  const safe = matches.filter((d) => {
    if (allergenProblem(avoid, d)) return void skipped.allergens++;
    if (dietProblem(user.diet, d)) return void skipped.diet++;
    return true;
  });
  const rank = {
    rating: (d: Row) => -d.r_rating * 10 - d.rating,
    price: (d: Row) => d.price,
    eta: (d: Row) => d.prep_minutes + travelMinutes(user, d),
  }[f.sort_by ?? "rating"];
  safe.sort((a, b) => rank(a) - rank(b));

  const groups = Map.groupBy(safe, (d) => d.r_id);
  return {
    restaurants: [...groups.values()].slice(0, f.limit ?? 5).map((dishes) => ({
      ...toRestaurant(user, dishes[0]),
      // The data repeats dish names within a restaurant; show different dishes.
      matching_dishes: [...new Map(dishes.toReversed().map((d) => [d.name, d])).values()].reverse().slice(0, 4).map((d) => toDish(user, d)),
    })),
    total_matches: groups.size,
    skipped,
  };
}

export async function openCuisines(city: string) {
  const rows = await query<{ cuisine: string }>("SELECT DISTINCT cuisine FROM restaurants WHERE city = $1 AND is_open ORDER BY cuisine", [city]);
  return rows.map((r) => r.cuisine);
}

export async function getMenu(user: User, restaurantId: string): Promise<z.infer<typeof menuOutput>> {
  const rows = await query<Row>(`${DISH_SQL} WHERE r.id = $1 ORDER BY d.id`, [restaurantId]);
  if (!rows.length) throw new AppError("not_found", `No restaurant with id ${restaurantId}`, 404);
  return {
    restaurant: toRestaurant(user, rows[0]),
    dishes: rows.map((d) => {
      const reason = unsafeReason(user, d);
      return { ...toDish(user, d), allowed: !reason, blocked_reason: reason };
    }),
  };
}

// ---- Cart ----

type CartRow = Row & { quantity: number };
const cartRows = (userId: string, q: Query) =>
  q<CartRow>(`${DISH_SQL.replace("SELECT", "SELECT c.quantity,")} JOIN cart_items c ON c.dish_id = d.id WHERE c.user_id = $1 ORDER BY c.added_at, d.id`, [userId]);

function toCart(user: User, rows: CartRow[]): Cart {
  const total = rows.reduce((sum, d) => sum + d.price * d.quantity, 0);
  return {
    restaurant: rows[0] ? { id: rows[0].r_id, name: rows[0].r_name } : null,
    items: rows.map((d) => ({
      dish_id: d.id, name: d.name, quantity: d.quantity, unit_price: d.price, line_total: d.price * d.quantity,
      veg_type: d.veg_type, spice_level: d.spice_level, allergens: d.allergens,
    })),
    total,
    eta_minutes: rows[0] ? Math.max(...rows.map((d) => d.prep_minutes)) + travelMinutes(user, rows[0]) : null,
    budget: user.budget,
    over_budget: user.budget !== null && total > user.budget,
  };
}

export const viewCart = async (user: User) => toCart(user, await cartRows(user.id, query));

/** Serialises everything that touches one user's cart or orders. */
const lockUser = (q: Query, user: User) => q("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", [user.id]);

export function addToCart(user: User, { dish_id, quantity, mode }: z.infer<typeof addInput>) {
  return tx(async (q) => {
    await lockUser(q, user);
    if (quantity === 0) {
      if (mode !== "set") throw new AppError("bad_quantity", "Quantity must be at least 1. Use mode 'set' with 0 to remove a dish");
      await q("DELETE FROM cart_items WHERE user_id=$1 AND dish_id=$2", [user.id, dish_id]);
      return toCart(user, await cartRows(user.id, q));
    }
    const [dish] = await q<Row>(`${DISH_SQL} WHERE d.id = $1`, [dish_id]);
    if (!dish) throw new AppError("not_found", `No dish with id ${dish_id}`, 404);
    assertOrderable(user, dish);

    if (mode === "replace_cart") await q("DELETE FROM cart_items WHERE user_id=$1", [user.id]);
    const current = await cartRows(user.id, q);
    if (current[0] && current[0].r_id !== dish.r_id) {
      throw new AppError("different_restaurant", `The cart has dishes from ${current[0].r_name}. One order is from one restaurant: use mode 'replace_cart' to switch`, 409);
    }
    const next = quantity + (mode === "add" ? (current.find((d) => d.id === dish_id)?.quantity ?? 0) : 0);
    if (next > 50) throw new AppError("bad_quantity", "At most 50 of one dish per order");
    await q(
      "INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1,$2,$3) ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity",
      [user.id, dish_id, next],
    );
    return toCart(user, await cartRows(user.id, q));
  });
}

// ---- Confirmation and ordering ----

/** Reads the cart and re-runs every guardrail, since the profile or restaurant may have changed. */
async function checkedCart(user: User, q: Query) {
  const rows = await cartRows(user.id, q);
  if (!rows.length) throw new AppError("empty_cart", "The cart is empty");
  rows.forEach((d) => assertOrderable(user, d));
  const cart = toCart(user, rows);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([user.address, rows.map((d) => [d.id, d.quantity, d.price]).sort()]))
    .digest("hex");
  const reasons = [
    ...(cart.total > RECONFIRM_ABOVE ? [`it is above ₹${RECONFIRM_ABOVE}`] : []),
    ...(cart.over_budget ? [`it is over the user's ₹${user.budget} budget`] : []),
  ];
  return { rows, cart, fingerprint, reasons };
}

async function saveConfirmation(q: Query, userId: string, fingerprint: string, reconfirmed: boolean) {
  const [row] = await q<{ id: string; expires_at: Date }>(
    `INSERT INTO confirmations (user_id, id, fingerprint, reconfirmed, expires_at)
     VALUES ($1,$2,$3,$4, now() + make_interval(mins => $5))
     ON CONFLICT (user_id) DO UPDATE SET id=EXCLUDED.id, fingerprint=EXCLUDED.fingerprint, reconfirmed=EXCLUDED.reconfirmed, expires_at=EXCLUDED.expires_at
     RETURNING id, expires_at`,
    [userId, `cnf_${randomBytes(18).toString("base64url")}`, fingerprint, reconfirmed, CONFIRMATION_MINUTES],
  );
  return row;
}

export function previewOrder(user: User, limits: z.infer<typeof previewInput>): Promise<z.infer<typeof previewOutput>> {
  return tx(async (q) => {
    await lockUser(q, user);
    const { rows, cart, fingerprint, reasons } = await checkedCart(user, q);
    const eta = cart.eta_minutes!;
    const avoid = [...new Set([...user.allergens, ...(limits.exclude_allergens ?? [])])];
    const problem =
      rows.map((d) => allergenProblem(avoid, d)).find(Boolean) ??
      (limits.veg_only ? rows.map((d) => dietProblem("veg", d)).find(Boolean) : null) ??
      (cart.total > (limits.max_total ?? Infinity) ? `The total ₹${cart.total} is over the ₹${limits.max_total} limit` : null) ??
      (eta > (limits.max_eta_minutes ?? Infinity) ? `Delivery takes ${eta} minutes, over the ${limits.max_eta_minutes} minute limit` : null);
    if (problem) throw new AppError("limit_broken", `${problem}. Change the cart, then preview again.`, 422);

    const confirmation = await saveConfirmation(q, user.id, fingerprint, false);
    const diet = limits.veg_only && user.diet !== "jain" ? "veg" : user.diet;
    return {
      confirmation_id: confirmation.id,
      expires_at: confirmation.expires_at.toISOString(),
      cart,
      deliver_to: user.address,
      safety_receipt: [
        { check: "Diet", ok: true, detail: diet === "nonveg" ? "No diet restriction" : `Every dish fits a ${diet} diet` },
        { check: "Allergens", ok: true, detail: avoid.length ? `No dish is labelled with ${avoid.join(", ")}` : "No allergens to avoid" },
        { check: "Restaurant", ok: true, detail: `${cart.restaurant!.name} is open and delivers to ${user.city}` },
        { check: "Total", ok: !reasons.length, detail: `₹${cart.total}${limits.max_total ? ` of ₹${limits.max_total} limit` : user.budget ? ` of ₹${user.budget} budget` : ""}` },
        { check: "Delivery", ok: true, detail: `About ${eta} min${limits.max_eta_minutes ? ` of ${limits.max_eta_minutes} min limit` : ""}` },
      ],
      needs_second_confirmation: reasons.length > 0,
      next_step: `Show this to the user and wait for a clear yes before place_order.${reasons.length ? ` The user will be asked twice because ${reasons.join(" and ")}.` : ""}`,
    };
  });
}

export function placeOrder(user: User, confirmationId: string): Promise<z.infer<typeof placeOutput>> {
  return tx(async (q) => {
    await lockUser(q, user);
    const [confirmation] = await q<{ fingerprint: string; reconfirmed: boolean }>(
      "SELECT fingerprint, reconfirmed FROM confirmations WHERE user_id=$1 AND id=$2 AND expires_at > now()",
      [user.id, confirmationId],
    );
    if (!confirmation) throw new AppError("bad_confirmation", "This confirmation id is unknown, expired or already used. Call preview_order again.", 409);
    const { rows, cart, fingerprint, reasons } = await checkedCart(user, q);
    if (fingerprint !== confirmation.fingerprint) {
      throw new AppError("cart_changed", "The cart or address changed after the preview. Call preview_order again.", 409);
    }
    if (reasons.length && !confirmation.reconfirmed) {
      const next = await saveConfirmation(q, user.id, fingerprint, true);
      return {
        placed: false, order: null, confirmation_id: next.id,
        message: `NOT placed yet. The total is ₹${cart.total} and ${reasons.join(" and ")}. Ask the user again, and only after a second yes call place_order with this new confirmation_id.`,
      };
    }

    const orderId = `ORD-${randomBytes(5).toString("hex").toUpperCase()}`;
    await q("INSERT INTO orders (id, user_id, restaurant_id, total, address, eta_minutes) VALUES ($1,$2,$3,$4,$5,$6)", [
      orderId, user.id, cart.restaurant!.id, cart.total, user.address, cart.eta_minutes,
    ]);
    for (const d of rows) {
      await q("INSERT INTO order_items (order_id, dish_id, name, price, quantity) VALUES ($1,$2,$3,$4,$5)", [orderId, d.id, d.name, d.price, d.quantity]);
    }
    await q("DELETE FROM cart_items WHERE user_id=$1", [user.id]);
    await q("DELETE FROM confirmations WHERE user_id=$1", [user.id]);
    await q("DELETE FROM group_orders WHERE user_id=$1", [user.id]);
    return { placed: true, order: await getOrder(user, orderId, q), confirmation_id: null, message: `Order ${orderId} is placed` };
  });
}

// ---- Orders. Status is derived from time, so no background worker is needed. ----

export function statusAt(ageSeconds: number, cancelled: boolean): Order["status"] {
  return cancelled ? "CANCELLED" : TIMELINE.find(([, start]) => ageSeconds >= start)?.[0] ?? "PLACED";
}

export async function listOrders(user: User, limit = 10, orderId?: string, q: Query = query): Promise<Order[]> {
  const rows = await q<{
    id: string; r_id: string; r_name: string; total: number; address: string; eta_minutes: number; placed_at: Date;
    age: number; cancelled: boolean; items: Order["items"];
  }>(
    `SELECT o.id, r.id r_id, r.name r_name, o.total, o.address, o.eta_minutes, o.placed_at,
       extract(epoch FROM clock_timestamp() - o.placed_at)::float8 age, o.cancelled_at IS NOT NULL cancelled,
       (SELECT json_agg(json_build_object('dish_id', i.dish_id, 'name', i.name, 'quantity', i.quantity, 'unit_price', i.price) ORDER BY i.dish_id)
        FROM order_items i WHERE i.order_id = o.id) items
     FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
     WHERE o.user_id = $1 AND ($2::text IS NULL OR o.id = $2) ORDER BY o.placed_at DESC LIMIT $3`,
    [user.id, orderId ?? null, limit],
  );
  return rows.map((o) => {
    const status = statusAt(o.age, o.cancelled);
    return {
      order_id: o.id, status, restaurant: { id: o.r_id, name: o.r_name }, items: o.items, total: o.total, deliver_to: o.address,
      eta_minutes: o.eta_minutes, placed_at: o.placed_at.toISOString(), can_cancel: status === "PLACED" || status === "ACCEPTED",
    };
  });
}

export async function getOrder(user: User, orderId?: string, q: Query = query) {
  const [order] = await listOrders(user, 1, orderId, q);
  if (!order) throw new AppError("not_found", orderId ? `You have no order ${orderId}` : "You have no orders yet", 404);
  return order;
}

export function cancelOrder(user: User, orderId: string) {
  return tx(async (q) => {
    await lockUser(q, user);
    const order = await getOrder(user, orderId, q);
    if (!order.can_cancel) throw new AppError("cannot_cancel", `Order ${orderId} is ${order.status} and can no longer be cancelled`, 409);
    await q("UPDATE orders SET cancelled_at = now() WHERE id=$1", [orderId]);
    return getOrder(user, orderId, q);
  });
}
