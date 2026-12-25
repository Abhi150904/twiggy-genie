import { createUser, issueToken } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { profileSchema } from "@/lib/schemas";

/** Required by the brief: makes a fresh user with this profile and returns their MCP bearer token. */
export async function POST(req: Request) {
  try {
    return Response.json({ token: await issueToken(await createUser(profileSchema.parse(await req.json()))) });
  } catch (e) {
    return errorResponse(e);
  }
}
