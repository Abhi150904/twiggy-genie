import { joinGroup } from "@/lib/group";
import { errorResponse } from "@/lib/http";
import { friendInput } from "@/lib/schemas";

/** Public: the unguessable code in the link is the permission. It can add dishes, but not order, remove or see the host. */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    return Response.json(await joinGroup((await params).code, friendInput.parse(await req.json())));
  } catch (e) {
    return errorResponse(e);
  }
}
