import { cookies } from "next/headers";
import { ZodError } from "zod";
import { bearerToken, SESSION_COOKIE, TOKEN_DAYS, type User, userForToken } from "./auth";
import { AppError } from "./errors";

/** Turns expected failures into JSON errors and hides everything else. */
export function errorResponse(e: unknown) {
  if (e instanceof AppError) return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status });
  if (e instanceof ZodError || e instanceof SyntaxError) {
    const message = e instanceof ZodError ? e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") : "Body must be JSON";
    return Response.json({ error: { code: "bad_request", message } }, { status: 400 });
  }
  console.error(e);
  return Response.json({ error: { code: "internal", message: "Something went wrong" } }, { status: 500 });
}

export const requestToken = async (req: Request) => bearerToken(req) ?? (await cookies()).get(SESSION_COOKIE)?.value;

/** Wraps a route that needs a signed-in user: bearer token or session cookie. */
export const authed =
  <C>(handler: (user: User, req: Request, ctx: C) => Promise<unknown>) =>
  async (req: Request, ctx: C) => {
    try {
      const user = await userForToken(await requestToken(req));
      if (!user) throw new AppError("unauthorized", "Log in first", 401);
      const result = await handler(user, req, ctx);
      return result instanceof Response ? result : Response.json(result);
    } catch (e) {
      return errorResponse(e);
    }
  };

export async function setSession(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: TOKEN_DAYS * 86400,
  });
}
