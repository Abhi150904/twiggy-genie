import { getMenu } from "@/lib/commerce";
import { authed } from "@/lib/http";

export const GET = authed<{ params: Promise<{ id: string }> }>(async (user, _req, { params }) => getMenu(user, (await params).id));
