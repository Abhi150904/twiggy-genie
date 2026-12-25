import { listOrders, placeOrder } from "@/lib/commerce";
import { authed } from "@/lib/http";
import { placeInput } from "@/lib/schemas";

export const GET = authed((user) => listOrders(user));
export const POST = authed(async (user, req) => placeOrder(user, placeInput.parse(await req.json()).confirmation_id));
