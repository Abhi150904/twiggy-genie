import { previewOrder } from "@/lib/commerce";
import { authed } from "@/lib/http";
import { previewInput } from "@/lib/schemas";

export const POST = authed(async (user, req) => previewOrder(user, previewInput.parse(await req.json())));
