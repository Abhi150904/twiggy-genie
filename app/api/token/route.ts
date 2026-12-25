import { issueToken } from "@/lib/auth";
import { authed } from "@/lib/http";

/** A bearer token for connecting an outside MCP client as the signed-in user. */
export const POST = authed(async (user) => ({ token: await issueToken(user.id) }));
