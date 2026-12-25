import { z } from "zod";

export const CITIES = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
} as const;
export type City = keyof typeof CITIES;

export const CUISINES = ["South Indian", "Chinese", "Street Food", "Healthy", "North Indian", "Seafood", "Biryani", "Desserts"] as const;
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"] as const;
export type Allergen = (typeof ALLERGENS)[number];

const ALIASES: Record<string, Allergen[]> = {
  nut: ["peanut", "tree_nut"], groundnut: ["peanut"],
  cashew: ["tree_nut"], almond: ["tree_nut"], walnut: ["tree_nut"], pistachio: ["tree_nut"],
  milk: ["dairy"], lactose: ["dairy"], wheat: ["gluten"], soya: ["soy"],
  prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"],
};

/** Accepts "Peanuts", "tree nuts", "milk"… and rejects anything the menu data cannot vouch for. */
const allergenList = z.array(z.string()).transform((names, ctx) => {
  const found = new Set<Allergen>();
  for (const name of names) {
    const key = name.trim().toLowerCase().replace(/[\s-]+/g, "_");
    const match = [key, key.replace(/s$/, "")].flatMap((k) => ALLERGENS.filter((a) => a === k).concat(ALIASES[k] ?? []));
    if (!match.length) ctx.addIssue({ code: "custom", message: `Unknown allergen "${name}". Menus only label: ${ALLERGENS.join(", ")}` });
    match.forEach((a) => found.add(a));
  }
  return [...found];
});

const cityName = z.preprocess(
  (v) => (typeof v === "string" ? Object.keys(CITIES).find((c) => c.toLowerCase() === v.trim().toLowerCase()) ?? v : v),
  z.enum(Object.keys(CITIES) as [City, ...City[]]),
);

export const profileSchema = z.object({
  diet: z.enum(DIETS),
  allergens: allergenList.default([]),
  city: cityName,
  budget: z.number().int().positive().max(100_000).nullish().transform((b) => b ?? null),
  address: z.string().trim().min(1).max(300).optional(),
});
export type Profile = z.infer<typeof profileSchema>;

/** What a friend sends from a group link: their own limits, and optionally a dish to add. */
export const friendInput = profileSchema.pick({ diet: true, allergens: true }).extend({
  pick: z.object({
    name: z.string().trim().min(1).max(30),
    dish_id: z.string().max(20),
    quantity: z.number().int().min(1).max(10),
  }).optional(),
});

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8).max(200),
});

// ---- Tool inputs (shared by MCP and REST) ----

export const searchInput = z.object({
  query: z.string().max(100).optional().describe("Words from a dish or restaurant name, e.g. 'paneer biryani'. Leave out diet, allergens and taste: the profile and other filters handle those"),
  cuisine: z.enum(CUISINES).optional(),
  veg_only: z.boolean().optional().describe("Only vegetarian dishes (no egg), even if the profile allows more"),
  max_price: z.number().positive().optional().describe("Maximum price of one dish, in rupees"),
  min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating"),
  max_eta_minutes: z.number().positive().optional().describe("Maximum delivery time: prep plus travel"),
  min_spice: z.number().int().min(0).max(5).optional().describe("0 = not spicy, 5 = very hot. 'Spicy' means 4 or more"),
  max_spice: z.number().int().min(0).max(5).optional(),
  exclude_allergens: z.array(z.enum(ALLERGENS)).optional().describe("Extra allergens to avoid, on top of the profile"),
  include_closed: z.boolean().optional().describe("Also list closed restaurants. They cannot take orders"),
  sort_by: z.enum(["rating", "price", "eta"]).optional().describe("Default: rating"),
  limit: z.number().int().min(1).max(20).optional().describe("Maximum restaurants to return. Default 5"),
});

export const menuInput = z.object({ restaurant_id: z.string().max(20).describe("e.g. R001") });

export const addInput = z.object({
  dish_id: z.string().max(20).describe("e.g. D0001"),
  quantity: z.number().int().min(0).max(50).default(1),
  mode: z.enum(["add", "set", "replace_cart"]).default("add").describe(
    "add: add this many more. set: make the quantity exactly this (0 removes the dish). replace_cart: empty the cart first, e.g. to switch restaurant",
  ),
});

export const previewInput = z.object({
  max_total: z.number().positive().optional().describe("The user's spending limit for this order, if they gave one"),
  max_eta_minutes: z.number().positive().optional().describe("The user's time limit for this order, if they gave one"),
  exclude_allergens: z.array(z.enum(ALLERGENS)).optional().describe("Allergens the user mentioned for this order"),
  veg_only: z.boolean().optional().describe("Set when the user asked for vegetarian food in this order"),
});

export const placeInput = z.object({ confirmation_id: z.string().max(100).describe("The id returned by preview_order") });
export const trackInput = z.object({ order_id: z.string().max(100).optional().describe("Omit for the latest order") });
export const cancelInput = z.object({ order_id: z.string().max(100) });

// ---- Tool outputs ----

const dish = z.object({
  id: z.string(), name: z.string(), price: z.number(), veg_type: z.enum(["veg", "egg", "nonveg"]), jain_friendly: z.boolean(),
  spice_level: z.number(), allergens: z.array(z.string()), rating: z.number(), eta_minutes: z.number(),
});
const restaurant = z.object({
  id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), rating: z.number(), price_band: z.number(),
  is_open: z.boolean(), open_hours: z.string(), distance_km: z.number(), travel_minutes: z.number(),
});

export const searchOutput = z.object({
  restaurants: z.array(restaurant.extend({ matching_dishes: z.array(dish) })),
  total_matches: z.number().describe("Restaurants that matched before the limit"),
  skipped: z.object({ allergens: z.number(), diet: z.number() }).describe("Matching dishes hidden because they are unsafe for this user"),
});
export const menuOutput = z.object({
  restaurant,
  dishes: z.array(dish.extend({ allowed: z.boolean(), blocked_reason: z.string().nullable() })),
});
export const cartOutput = z.object({
  restaurant: z.object({ id: z.string(), name: z.string() }).nullable(),
  items: z.array(z.object({
    dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number(), line_total: z.number(),
    veg_type: z.string(), spice_level: z.number(), allergens: z.array(z.string()),
  })),
  total: z.number().describe("Rupees. There are no extra fees"),
  eta_minutes: z.number().nullable(),
  budget: z.number().nullable(),
  over_budget: z.boolean(),
});
export const previewOutput = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  cart: cartOutput,
  deliver_to: z.string(),
  safety_receipt: z.array(z.object({ check: z.string(), ok: z.boolean(), detail: z.string() })).describe("Checks run by the server. Show these to the user"),
  needs_second_confirmation: z.boolean(),
  next_step: z.string(),
});
export const orderOutput = z.object({
  order_id: z.string(),
  status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number() })),
  total: z.number(), deliver_to: z.string(), eta_minutes: z.number(), placed_at: z.string(), can_cancel: z.boolean(),
});
export const placeOutput = z.object({
  placed: z.boolean(),
  order: orderOutput.nullable(),
  confirmation_id: z.string().nullable().describe("When placed is false: the new id to use after the user says yes again"),
  message: z.string(),
});
export type Order = z.infer<typeof orderOutput>;
export type Cart = z.infer<typeof cartOutput>;
