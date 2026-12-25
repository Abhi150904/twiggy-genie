import { cancelOrder, getOrder } from "@/lib/commerce";
import { authed } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };
export const GET = authed<Ctx>(async (user, _req, { params }) => getOrder(user, (await params).id));
/** Cancels the order. */
export const DELETE = authed<Ctx>(async (user, _req, { params }) => cancelOrder(user, (await params).id));
