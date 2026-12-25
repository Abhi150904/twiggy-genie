import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearerToken, userForToken } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { createMcpServer } from "@/lib/mcp";

async function handle(req: Request) {
  try {
    const user = await userForToken(bearerToken(req));
    if (!user) {
      return Response.json(
        { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized: send Authorization: Bearer <token>" } },
        { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="twiggy"' } },
      );
    }
    // Stateless: any serverless instance can answer any request.
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await createMcpServer(user).connect(transport);
    return await transport.handleRequest(req);
  } catch (e) {
    return errorResponse(e);
  }
}

// Stateless servers have no stream to resume and no session to delete.
const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export { handle as POST, notAllowed as DELETE, notAllowed as GET };
