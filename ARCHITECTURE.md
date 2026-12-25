# Architecture

```mermaid
flowchart LR
  subgraph clients [Clients]
    UI[Genie web app]
    EXT[Claude, Cursor, Inspector]
  end
  subgraph app [One Next.js app]
    CHAT["/api/chat (agent)"]
    MCP["/mcp (8 tools)"]
    REST["/api/* (REST, SSE)"]
    CORE["lib/commerce.ts: rules and guardrails"]
  end
  UI --> CHAT --> LLM[OpenAI]
  CHAT -- "bearer token" --> MCP
  EXT -- "bearer token" --> MCP
  UI --> REST
  MCP --> CORE
  REST --> CORE
  CORE --> DB[(Postgres)]
```

Genie has no private path to the data. It connects to `/mcp` with the user's own token, so an outside assistant gets exactly the same tools and the same limits.

## Data model

| Table | Purpose |
|---|---|
| `restaurants`, `dishes` | The dataset, ids unchanged |
| `users` | Login, diet, allergens, address, budget |
| `tokens` | SHA-256 of each bearer or session token, with expiry |
| `cart_items` | One cart per user, keyed by user and dish |
| `confirmations` | At most one live confirmation per user |
| `group_orders` | At most one open group link per host, with expiry |
| `orders`, `order_items` | Orders with the price at order time |

Every query on carts, confirmations and orders filters by the user taken from the token. No tool or route accepts a user id. The one exception to the token is a group link, described below.

## Why the confirmation id lives in code

A prompt can ask a model to confirm first, but a model can forget or be talked out of it. Here `place_order` cannot succeed without a row that only `preview_order` creates.

- The row is tied to the user and to a hash of the dishes, quantities, prices and address. Any change makes it invalid.
- It lasts 10 minutes and is deleted when used. A row lock on the user makes two simultaneous calls place one order.
- Above ₹2,000 or over budget, the first `place_order` places nothing and returns a new id. Only that second id works.
- In Genie, `place_order` also runs only if the user's latest message is a yes and the id is from the newest preview shown in an earlier reply (`lib/genie.ts`). The server cannot see what an outside assistant's user typed, so there the id flow and the client's own tool approval apply.

## Guardrails

Diet, allergens, closed restaurants and city are checked in `add_to_cart`, again in `preview_order` and again in `place_order`. `preview_order` also enforces limits stated for one order, such as "under ₹300", and returns a receipt of what it checked.

Prompt injection: restaurant descriptions are stored but never selected, so no model sees them. The confirmation gate would still hold if hostile text got through.

An allergen the dataset does not label (for example sesame) is rejected at sign-up, because the app could not honestly promise to avoid it.

## Group orders

The host opens a link with a random 128-bit code that lasts three hours, or until they order or close it. Anyone with the link can see and add to that cart, but cannot remove dishes, order, or see the host's profile.

- A dish must be safe for both the friend and the host. The server checks both on every add.
- A friend's pick changes the cart, so any preview the host already has stops working. The host must see and approve the new one.
- Friends' names appear only on web pages. They are never returned by the MCP tools, so a name cannot carry instructions to a model.
- One friend's limits do not filter what others add. Everyone sees each dish's allergens.

## Ask or act

Genie acts when the message has any usable detail: a dish, cuisine, taste, diet, price or time. It asks one question when there is nothing to go on, or when the message points at something missing, like "make it two" with an empty cart. A wrong guess is cheap because nothing is ordered without a yes.

## Trade-offs

| Choice | Why | Cost |
|---|---|---|
| One app instead of three services | One deployment, one copy of the rules | Pieces cannot scale separately |
| Status computed from the order's age | No worker to keep alive | Timing is fixed, not random |
| Stateless MCP over HTTP | Any serverless instance can answer | No server-initiated messages |
| Filtering one city's 500 dishes in memory | Simple, exact ETA filter | Needs SQL filters for a much larger catalogue |
| `is_open` decides, not `open_hours` | The dataset README defines it that way | Hours are only shown |
| Chat history held by the browser | No chat storage | History is lost on reload |
| Browser speech for voice | No extra service or key | Quality depends on the browser |
