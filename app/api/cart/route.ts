import { addToCart, viewCart } from "@/lib/commerce";
import { authed } from "@/lib/http";
import { addInput } from "@/lib/schemas";

export const GET = authed((user) => viewCart(user));
export const POST = authed(async (user, req) => addToCart(user, addInput.parse(await req.json())));
