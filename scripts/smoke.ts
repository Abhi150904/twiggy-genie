/** End-to-end check of a running server with the official MCP client. Usage: npm run smoke -- https://your-app.vercel.app */
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = process.argv[2] ?? "http://localhost:3000";

async function connect(profile: object) {
  const res = await fetch(`${base}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
  assert.equal(res.status, 200, "eval token");
  const { token } = (await res.json()) as { token: string };
  const client = new Client({ name: "smoke", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", base), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: r.isError ? JSON.stringify(r.content) : null, data: r.structuredContent as any };
  };
  return { client, call };
}

assert.equal((await fetch(`${base}/mcp`, { method: "POST" })).status, 401, "no token is rejected");
const { client, call } = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
const names = (await client.listTools()).tools.map((t) => (assert.ok(t.inputSchema && t.outputSchema, t.name), t.name));
assert.deepEqual(names.sort(), ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"]);

assert.ok((await call("search_restaurants", { max_price: 300, min_spice: 4 })).data.restaurants.length);
const menu = (await call("get_menu", { restaurant_id: "R001" })).data;
const unsafe = menu.dishes.find((d: any) => !d.allowed);
assert.match((await call("add_to_cart", { dish_id: unsafe.id })).error!, /Blocked/);
assert.match((await call("place_order", { confirmation_id: "fake" })).error!, /unknown, expired/);
assert.equal((await call("add_to_cart", { dish_id: "D0001" })).data.total, 343);
const preview = (await call("preview_order")).data;
const placed = (await call("place_order", { confirmation_id: preview.confirmation_id })).data;
assert.equal(placed.placed, true);
assert.match((await call("place_order", { confirmation_id: preview.confirmation_id })).error!, /already used/);
assert.equal((await call("track_order")).data.order_id, placed.order.order_id);
assert.equal((await call("cancel_order", { order_id: placed.order.order_id })).data.status, "CANCELLED");
assert.equal((await call("view_cart")).data.items.length, 0);

const other = await connect({ diet: "nonveg", allergens: [], city: "Bengaluru" });
assert.match((await other.call("track_order", { order_id: placed.order.order_id })).error!, /no order/);
console.log(`OK: ${names.length} tools, guardrails, confirmation flow and isolation work at ${base}/mcp`);
process.exit(0);
