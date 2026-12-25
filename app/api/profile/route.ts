import { updateProfile } from "@/lib/auth";
import { authed } from "@/lib/http";
import { profileSchema } from "@/lib/schemas";

export const GET = authed(async ({ id: _id, lat: _lat, lng: _lng, ...profile }) => profile);
export const PUT = authed(async (user, req) => {
  await updateProfile(user.id, profileSchema.parse(await req.json()));
  return { ok: true };
});
