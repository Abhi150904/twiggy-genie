import type { NextConfig } from "next";

export default {
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // /mcp is the public contract; the handler lives with the other API routes.
  rewrites: async () => [{ source: "/mcp", destination: "/api/mcp" }],
} satisfies NextConfig;
