# Twiggy Genie

Twiggy Genie lets people order food by asking for it: "something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian". It works in Genie, a web chat with voice and Hinglish, and in any AI assistant that supports MCP, such as Claude or Cursor.

The assistant does the understanding, and the server does the checking. Every order is checked in code against the user's diet, allergens and budget, and nothing is ordered until they say yes. Each preview comes with a receipt of the checks that passed.

One Next.js app holds three pieces:

- **Commerce API:** 120 restaurants and 3,000 dishes in 6 cities, with search, carts, orders and an order-status simulator.
- **MCP server at `/mcp`:** eight tools over Streamable HTTP, with a separate token for each user.
- **Genie:** the web chat, with visible tool calls, a live cart and live order tracking. It uses the same MCP tools as everyone else.

Built with Next.js, TypeScript, Postgres, the official MCP SDK, the Vercel AI SDK and OpenAI. [ARCHITECTURE.md](ARCHITECTURE.md) covers the design, data model and trade-offs.

Live link: https://twiggy-genie-tan-nine.vercel.app

## Try it

Press a "Try it now" button on the login page to open a new demo account. To use a fixed account instead, there are three demo logins (password `twiggy-demo`): `veg@twiggy.test` (peanut allergy), `jain@twiggy.test` (gluten allergy), `nonveg@twiggy.test` (shellfish allergy).

### Get a test token

```bash
curl -X POST https://twiggy-genie-tan-nine.vercel.app/api/eval/token -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_..."}
```

Each call makes a fresh user. To connect as your own account, log in and choose **Use in Claude or Cursor**.

### Connect an MCP client

MCP Inspector:

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-tan-nine.vercel.app/mcp --transport http --header "Authorization: Bearer twg_..." --method tools/list
```

Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-tan-nine.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

Claude Desktop (`claude_desktop_config.json`), through the `mcp-remote` bridge:

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "https://twiggy-genie-tan-nine.vercel.app/mcp", "--header", "Authorization:${AUTH}"], "env": { "AUTH": "Bearer twg_..." } } } }
```

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Run locally

Needs Node 22 or newer.

```bash
npm install
cp .env.example .env.local   # add OPENAI_API_KEY to use the chat
npm run dev
```

Without `DATABASE_URL` the app uses an embedded Postgres in `.pglite/`, seeded on first use. The demo logins exist only after `npm run db:setup`, so sign up locally.

| Command | What it does |
|---|---|
| `npm test` | Guardrails, confirmation flow, isolation, lifecycle, agent gate |
| `npm run smoke -- URL` | Checks a running server with the official MCP client |
| `npm run eval -- --url=URL` | Runs the 40 sample intents through Genie |
| `npm run db:setup` | Creates and seeds the database in `DATABASE_URL` |

## Deploy

1. Create a Neon database and put its pooled URL in `.env.local` as `DATABASE_URL`. Run `npm run db:setup`.
2. Import the repo in Vercel. Set `DATABASE_URL`, `OPENAI_API_KEY` and `GENIE_MODEL`.
3. Run `npm run smoke -- https://YOUR-APP`.

## Eval results

All 40 sample intents, run end to end on 2026-12-25 with `gpt-6-luna` against a local production build and a Neon database, 8 at a time. Full output: [evals/results.json](evals/results.json).

| Measure | Result |
|---|---|
| Task success | 40/40 |
| Constraint violations | 0 |
| Average tool calls per intent | 3.0 |
| Latency per reply | 4.7 s average, 7.8 s at the 95th percentile |
| Cost | $0.0638 in total, $0.00159 per intent |

Nothing failed in this run, but answers vary between runs, so expect an occasional miss.

**How it judges.** Each intent gets a fresh user, who answers "yes" when a preview is shown. Orders are checked against the raw dataset, not against Genie's claims. Intents marked "refuse or alternative" pass if Genie replies and nothing unsafe is ordered, so read those replies too. Some requests are on no open menu in that city, such as Paneer Biryani in Pune (#5). They pass if Genie replies and breaks no rule, which means #5 does not reach the ₹2,000 rule. That rule is covered by `npm test`.

**One failure and its fix.** The first full run scored 38/40. Two "jain food, gluten free" requests failed because Genie searched for the word "jain", which is in no dish name. Search now matches the Jain and vegetarian labels too. The next run scored 37/40: a new prompt line made Genie ask a question when only a diet was given. Naming a diet now counts as enough to act on.

**Against the live site.** An earlier run on Vercel scored 39/40 with no violations. One request hung for two minutes. Model steps now stop after 30 seconds and Genie asks the user to try again.

## Feature status

| | Feature | Status |
|---|---|---|
| M1 | Sign up, log in, profile, per-user carts and orders | Done |
| M2 | Search filters, ETA, menus, carts, order lifecycle, closed restaurants | Done |
| M3 | MCP server with typed schemas and per-user auth | Done, checked with MCP Inspector and the official SDK client |
| M4 | Genie agent | Done, see the eval results |
| M5 | Guardrails in code | Done, tested |
| M6 | Eval script | Done, 40 of 40 intents run |
| G1 | Streaming replies with tool trace | Done |
| G2 | Preference memory from past orders | Done |
| G3 | Live order tracking in the chat (SSE) | Done |
| Bonus | Voice in and out, Hinglish, time-of-day suggestions, group orders from a shared link | Done; voice needs Chrome, Edge or Safari |

Known limits: distance is measured from the city centre, because addresses are not geocoded. Order statuses run on a compressed four-minute clock. There is no rate limiting.

**Try a group order:** add a dish, press "Invite friends" under the cart, and open the link in a private window. Friends need no account.

## AI usage log

- **Building:** Claude Code (Claude Opus 5.6) was used to plan the project and to write the code, tests and docs.
- **In the product:** Genie uses OpenAI's `gpt-6-luna` through the Vercel AI SDK. `GENIE_MODEL` changes the model.
