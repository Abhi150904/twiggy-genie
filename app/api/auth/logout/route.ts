import { cookies } from "next/headers";
import { revokeToken, SESSION_COOKIE } from "@/lib/auth";
import { authed, requestToken } from "@/lib/http";

export const POST = authed(async (_user, req) => {
  await revokeToken((await requestToken(req))!);
  (await cookies()).delete(SESSION_COOKIE);
  return { ok: true };
});
