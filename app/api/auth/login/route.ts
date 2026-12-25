import { issueToken, logIn } from "@/lib/auth";
import { errorResponse, setSession } from "@/lib/http";
import { credentialsSchema } from "@/lib/schemas";

export async function POST(req: Request) {
  try {
    await setSession(await issueToken(await logIn(credentialsSchema.parse(await req.json()))));
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
