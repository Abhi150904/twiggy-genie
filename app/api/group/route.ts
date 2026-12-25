import { closeGroup, hostGroup, openGroup } from "@/lib/group";
import { authed } from "@/lib/http";

export const GET = authed((user) => hostGroup(user));
export const POST = authed((user) => openGroup(user));
export const DELETE = authed(async (user) => {
  await closeGroup(user);
  return { ok: true };
});
