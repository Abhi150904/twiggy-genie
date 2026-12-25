import { createUser, issueToken } from "@/lib/auth";
import { errorResponse, setSession } from "@/lib/http";
import { credentialsSchema, profileSchema } from "@/lib/schemas";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    await setSession(await issueToken(await createUser(profileSchema.parse(body), credentialsSchema.parse(body))));
    return Response.json({ ok: true }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
