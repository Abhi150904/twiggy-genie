import { randomBytes } from "node:crypto";
import type { z } from "zod";
import { type User, USER_COLUMNS } from "./auth";
import { addToCart, getMenu, viewCart } from "./commerce";
import { query } from "./db";
import { AppError } from "./errors";
import type { friendInput } from "./schemas";

const HOURS = 3;

/** Opens a group order for the restaurant in the host's cart. Opening again replaces the old link. */
export async function openGroup(host: User) {
  const cart = await viewCart(host);
  if (!cart.restaurant) throw new AppError("empty_cart", "Add a dish first, so friends know which restaurant it is");
  await query(
    `INSERT INTO group_orders (user_id, code, restaurant_id, expires_at) VALUES ($1, $2, $3, now() + make_interval(hours => $4))
     ON CONFLICT (user_id) DO UPDATE SET code=EXCLUDED.code, restaurant_id=EXCLUDED.restaurant_id, expires_at=EXCLUDED.expires_at`,
    [host.id, randomBytes(16).toString("base64url"), cart.restaurant.id, HOURS],
  );
  return hostGroup(host);
}

export const closeGroup = (host: User) => query("DELETE FROM group_orders WHERE user_id=$1", [host.id]);

const addedBy = async (hostId: string) =>
  Object.fromEntries(
    (await query<{ dish_id: string; added_by: string[] }>("SELECT dish_id, added_by FROM cart_items WHERE user_id=$1 AND added_by <> '{}'", [hostId])).map((r) => [r.dish_id, r.added_by]),
  );

export async function hostGroup(host: User) {
  const [group] = await query<{ code: string }>("SELECT code FROM group_orders WHERE user_id=$1 AND expires_at > now()", [host.id]);
  return { code: group?.code ?? null, added_by: await addedBy(host.id) };
}

/** A friend's view of the group, after adding their pick if they sent one. Never reveals the host's profile. */
export async function joinGroup(code: string, { diet, allergens, pick }: z.infer<typeof friendInput>) {
  const [host] = await query<User & { restaurant_id: string }>(
    `SELECT ${USER_COLUMNS}, g.restaurant_id FROM group_orders g JOIN users u ON u.id = g.user_id WHERE g.code=$1 AND g.expires_at > now()`,
    [code],
  );
  if (!host) throw new AppError("group_closed", "This group order is closed. Ask your friend for a new link", 404);

  // Food is shared, so a dish must be safe for the friend and for the host.
  const [forHost, forFriend] = await Promise.all([getMenu(host, host.restaurant_id), getMenu({ ...host, diet, allergens }, host.restaurant_id)]);
  const dishes = forHost.dishes.filter((d, i) => d.allowed && forFriend.dishes[i].allowed);
  if (pick) {
    if (!dishes.some((d) => d.id === pick.dish_id)) throw new AppError("unsafe_dish", "That dish does not fit everyone in this group order", 422);
    await addToCart(host, { dish_id: pick.dish_id, quantity: pick.quantity, mode: "add" });
    await query("UPDATE cart_items SET added_by = array_append(added_by, $3) WHERE user_id=$1 AND dish_id=$2 AND NOT ($3 = ANY(added_by))", [host.id, pick.dish_id, pick.name]);
  }
  const [cart, names] = await Promise.all([viewCart(host), addedBy(host.id)]);
  return {
    restaurant: forHost.restaurant.name,
    dishes: dishes.map(({ id, name, price, veg_type, spice_level, allergens }) => ({ id, name, price, veg_type, spice_level, allergens })),
    hidden: forHost.dishes.length - dishes.length,
    cart: cart.items.map((i) => ({ dish_id: i.dish_id, name: i.name, quantity: i.quantity, line_total: i.line_total, added_by: names[i.dish_id] ?? [] })),
    total: cart.total,
  };
}
export type GroupView = Awaited<ReturnType<typeof joinGroup>>;
