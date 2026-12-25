import { searchRestaurants } from "@/lib/commerce";
import { authed } from "@/lib/http";
import { searchInput } from "@/lib/schemas";

const NUMBERS = ["max_price", "min_rating", "max_eta_minutes", "min_spice", "max_spice", "limit"];
const BOOLEANS = ["veg_only", "include_closed"];

export const GET = authed(async (user, req) => {
  const params = Object.fromEntries(
    [...new URL(req.url).searchParams].map(([k, v]) => [
      k, NUMBERS.includes(k) ? Number(v) : BOOLEANS.includes(k) ? v === "true" : k === "exclude_allergens" ? v.split(",") : v,
    ]),
  );
  return searchRestaurants(user, searchInput.parse(params));
});
