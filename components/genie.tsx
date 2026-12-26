"use client";

import { useChat } from "@ai-sdk/react";
import type { DynamicToolUIPart, UIMessage } from "ai";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { Cart, Order } from "@/lib/schemas";
import { api } from "./api";
import { OrderCard, Receipt, statusLabel, VegMark } from "./cards";
import { GroupInvite } from "./group-invite";
import { ProfileFields, type ProfileView, readProfile } from "./profile-fields";
import { speak, useListening } from "./voice";

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searched restaurants", get_menu: "Read a menu", add_to_cart: "Updated the cart", view_cart: "Looked at the cart",
  preview_order: "Checked the order", place_order: "Asked to place the order", track_order: "Checked order status", cancel_order: "Cancelled an order",
};

function suggestions() {
  const h = new Date().getHours();
  const now = h < 11 ? "A light breakfast under ₹200" : h < 16 ? "A filling lunch in 35 minutes" : h < 19 ? "An evening snack, not too spicy" : h < 23 ? "A comforting dinner under ₹350" : "Something sweet, late night";
  return [now, "Kuch teekha mangwa do, 300 ke andar", "Biryani for two"];
}

type Output = { isError?: boolean; content?: { text?: string }[]; structuredContent?: Record<string, never> };

/** Steps the server stopped on purpose, in plain words. These are guardrails working, not failures. */
const STOPS: Record<string, string> = {
  unsafe_dish: "Kept an unsafe dish out", restaurant_closed: "That restaurant is closed", cart_changed: "Cart changed, so it needs a new preview",
  limit_broken: "Over the limit you set", different_restaurant: "Another restaurant is already in the cart", bad_confirmation: "Needs a new preview",
};

function describe(part: DynamicToolUIPart) {
  const out = part.output as Output | undefined;
  const text = part.errorText ?? out?.content?.[0]?.text ?? "";
  const label = TOOL_LABELS[part.toolName] ?? part.toolName;
  if (part.state !== "output-available" && part.state !== "output-error") return { text, label, running: true };
  if (part.state === "output-error" || out?.isError) {
    const stop = text.startsWith("Blocked:") ? "Waiting for your yes" : STOPS[/"code":"(\w+)"/.exec(text)?.[1] ?? ""];
    return { text, label: stop ?? `Didn't work: ${label.toLowerCase()}`, note: stop };
  }
  if (part.toolName === "search_restaurants" && out?.structuredContent) {
    const { total_matches, skipped } = out.structuredContent as unknown as { total_matches: number; skipped: { allergens: number; diet: number } };
    const unsafe = skipped.allergens + skipped.diet;
    return { text, label: `${label} (${total_matches} matched, skipped ${skipped.allergens} dishes for allergens, ${skipped.diet} for diet)`, note: unsafe ? `skipped ${unsafe} dishes that don't fit you` : undefined };
  }
  return { text, label };
}

/** Everything Genie did for one reply, folded into a line. Open it for each step's exact input and result. */
function Trace({ parts }: { parts: DynamicToolUIPart[] }) {
  const steps = parts.map((part) => ({ part, ...describe(part) }));
  const running = steps.find((s) => s.running);
  const notes = [...new Set(steps.map((s) => s.note).filter(Boolean))];
  return (
    <details className="tool">
      <summary>{running ? `Working: ${running.label.toLowerCase()}` : [`${steps.length} ${steps.length === 1 ? "step" : "steps"}`, ...notes].join(" · ")}</summary>
      {steps.map(({ part, label, text }) => (
        <details key={part.toolCallId}>
          <summary>{label}</summary>
          <pre>{part.toolName}({JSON.stringify(part.input ?? {}, null, 1)}){"\n\n"}{text}</pre>
        </details>
      ))}
    </details>
  );
}

export function Genie({ profile, reload }: { profile: ProfileView; reload: () => Promise<void> }) {
  const [cart, setCart] = useState<Cart>();
  const [orders, setOrders] = useState<Order[]>([]);
  const [input, setInput] = useState("");
  const [lang, setLang] = useState("hi-IN");
  const [aloud, setAloud] = useState(false);
  const [notice, setNotice] = useState("");
  const [token, setToken] = useState("");
  const [cartOpen, setCartOpen] = useState(false); // phones only: the cart is always visible on wide screens
  const dialog = useRef<HTMLDialogElement>(null);
  const connect = useRef<HTMLDialogElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const aloudRef = useRef(aloud);
  aloudRef.current = aloud;

  const refresh = useCallback(() => {
    api<Cart>("/api/cart").then(setCart, (e: Error) => setNotice(e.message));
    api<Order[]>("/api/orders").then(setOrders, (e: Error) => setNotice(e.message));
  }, []);
  const { messages, sendMessage, status, error, stop } = useChat({
    onFinish: ({ message }: { message: UIMessage }) => {
      if (aloudRef.current) speak(message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" "));
    },
  });
  const busy = status === "submitted" || status === "streaming";
  const send = (text: string) => {
    if (!text.trim() || busy) return;
    setInput("");
    setCartOpen(false);
    void sendMessage({ text });
  };
  const voice = useListening(lang, (text, done) => {
    setInput(text);
    if (done) send(text);
  });

  // Refetch the cart whenever a tool call finishes, so the panel follows Genie live.
  const [addedBy, setAddedBy] = useState<Record<string, string[]>>({});
  const finishedTools = messages.flatMap((m) => m.parts).filter((p) => p.type === "dynamic-tool" && p.state === "output-available").length;
  useEffect(refresh, [refresh, finishedTools]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" }); // braces matter: it returns a promise in newer browsers
  }, [messages]);

  const setQuantity = (dish_id: string, quantity: number) =>
    api<Cart>("/api/cart", "POST", { dish_id, quantity, mode: "set" }).then(setCart, (e: Error) => setNotice(e.message));

  const past = [...new Set(orders.filter((o) => o.status !== "CANCELLED").map((o) => `${o.items.map((i) => `${i.quantity} ${i.name}`).join(" and ")} from ${o.restaurant.name}`))].slice(0, 2);
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;

  return (
    <div className="app">
      <header>
        <p className="brand">Twiggy Genie</p>
        <nav>
          <button onClick={() => dialog.current?.showModal()}>Profile</button>
          <button onClick={() => connect.current?.showModal()}><span className="wide">Use in Claude or Cursor</span><span className="narrow">Connect</span></button>
          <button onClick={() => api("/api/auth/logout", "POST").then(reload, (e: Error) => setNotice(e.message))}>Log out</button>
        </nav>
      </header>

      <main className="chat">
        <div className="messages" aria-live="polite" aria-busy={busy}>
          {!messages.length && (
            <div className="empty">
              <h1>What are you in the mood for?</h1>
              <p>I will only suggest food that fits your profile: {profile.diet}{profile.allergens.length ? `, no ${profile.allergens.join(", ").replaceAll("_", " ")}` : ""}.</p>
              {voice.supported && <button className={`mic ${voice.listening ? "live" : ""}`} aria-pressed={voice.listening} onClick={voice.toggle}>{voice.listening ? "Listening, tap to stop" : "Speak your order"}</button>}
              <div className="ideas">{suggestions().map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
              {past.length > 0 && (
                <>
                  <h2>Order again</h2>
                  <div className="ideas">{past.map((p) => <button key={p} onClick={() => send(`Order ${p} again`)}>{p}</button>)}</div>
                </>
              )}
            </div>
          )}
          {messages.map((m, mi) => (
            <article key={m.id} className={m.role}>
              {m.parts.some((p) => p.type === "dynamic-tool") && <Trace parts={m.parts.filter((p) => p.type === "dynamic-tool")} />}
              {m.parts.map((p, i) => {
                if (p.type === "text") return p.text && <p key={i} className="text">{p.text.replaceAll("**", "")}</p>;
                if (p.type !== "dynamic-tool") return null;
                const data = (p.output as Output | undefined)?.structuredContent as never;
                const last = !m.parts.slice(i + 1).some((x) => x.type === "dynamic-tool" && x.toolName === p.toolName);
                return (
                  <Fragment key={p.toolCallId}>
                    {p.toolName === "preview_order" && data && last && <Receipt preview={data} active={mi === messages.length - 1 && !busy} onYes={() => send("Yes, place it")} />}
                    {p.toolName === "place_order" && data && (data as { order: Order | null }).order && <OrderCard initial={(data as { order: Order }).order} onChange={refresh} />}
                  </Fragment>
                );
              })}
            </article>
          ))}
          {status === "submitted" && <p className="muted">Genie is thinking…</p>}
          {error && <p className="error" role="alert">{error.message.startsWith("{") ? JSON.parse(error.message).error?.message : error.message}</p>}
          <div ref={end} />
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <input aria-label="Message Genie" placeholder={voice.listening ? "Listening…" : "Ask for food"} value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} />
          {voice.supported && <button type="button" className={voice.listening ? "live" : ""} aria-pressed={voice.listening} onClick={voice.toggle}>{voice.listening ? "Stop" : "Speak"}</button>}
          {busy ? <button type="button" onClick={stop}>Stop</button> : <button className="primary" disabled={!input.trim()}>Send</button>}
        </form>
        <div className="voice">
          {voice.supported && (
            <label><span className="wide">I speak</span> <select aria-label="Language you speak" value={lang} onChange={(e) => setLang(e.target.value)}><option value="hi-IN">Hindi or Hinglish</option><option value="en-IN">English</option></select></label>
          )}
          <label><input type="checkbox" checked={aloud} onChange={(e) => setAloud(e.target.checked)} /> Read replies aloud</label>
          {voice.error && <span className="error" role="alert">{voice.error}</span>}
        </div>
      </main>

      <aside>
        {notice && <p className="error" role="alert">{notice} <button className="link" onClick={() => setNotice("")}>Dismiss</button></p>}
        <button className="cart-bar" aria-expanded={cartOpen} aria-controls="cart" onClick={() => setCartOpen(!cartOpen)}>
          <span>{count ? `${count} ${count === 1 ? "item" : "items"}, ₹${cart?.total}` : "Cart is empty"}</span><span>{cartOpen ? "Close" : count ? "View cart" : orders.length ? "Past orders" : ""}</span>
        </button>
        <div id="cart" className={cartOpen ? "open" : ""}>
          <h2>Cart</h2>
          {!cart?.items.length ? <p className="muted">Empty. Ask Genie for something.</p> : (
            <>
              <p className="muted">{cart.restaurant?.name}, about {cart.eta_minutes} min</p>
              <ul className="lines">
                {cart.items.map((i) => (
                  <li key={i.dish_id}>
                    <span><VegMark type={i.veg_type} /> {i.name}
                      {addedBy[i.dish_id] && <span className="muted"><br />Added by {addedBy[i.dish_id].join(", ")}</span>}
                      <span className="stepper">
                        <button aria-label={`One less ${i.name}`} disabled={busy} onClick={() => setQuantity(i.dish_id, i.quantity - 1)}>−</button>
                        {i.quantity}
                        <button aria-label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => setQuantity(i.dish_id, i.quantity + 1)}>+</button>
                      </span>
                    </span>
                    <span>₹{i.line_total}</span>
                  </li>
                ))}
                <li className="total"><span>Total</span><span>₹{cart.total}</span></li>
              </ul>
              {cart.over_budget && <p className="warn-text">Over your ₹{cart.budget} budget. Genie will ask twice.</p>}
              <button className="primary" disabled={busy} onClick={() => send("Preview my cart")}>Review order</button>
            </>
          )}
          <GroupInvite cart={cart} onAddedBy={setAddedBy} onChange={refresh} />
          {orders.length > 0 && (
            <>
              <h2>Recent orders</h2>
              <ul className="lines">{orders.slice(0, 5).map((o) => <li key={o.order_id}><span>{o.restaurant.name}<br /><span className="muted">{statusLabel(o.status)}</span></span><span>₹{o.total}</span></li>)}</ul>
            </>
          )}
        </div>
      </aside>

      <dialog ref={dialog} aria-label="Profile">
        <form onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api("/api/profile", "PUT", readProfile(new FormData(e.currentTarget)));
            await reload();
            refresh();
            setNotice("");
          } catch (err) { setNotice((err as Error).message); }
          dialog.current?.close();
        }}>
          <h2>Your profile</h2>
          <ProfileFields value={profile} />
          <button className="primary">Save</button>
          <button type="button" className="link" onClick={() => dialog.current?.close()}>Close</button>
        </form>
      </dialog>

      <dialog ref={connect} aria-label="Connect another assistant" onClose={() => setToken("")}>
        <h2>Order from any AI assistant</h2>
        <p>Add this address as an MCP server, with a token as the bearer token:</p>
        <pre>{typeof window === "undefined" ? "" : `${location.origin}/mcp`}</pre>
        {token ? <pre>{token}</pre> : <button className="primary" onClick={() => api<{ token: string }>("/api/token", "POST").then((t) => setToken(t.token), (e: Error) => setNotice(e.message))}>Create a token</button>}
        <p className="muted">Anyone with the token can order as you. It is shown once and lasts 45 days.</p>
        <button className="link" onClick={() => connect.current?.close()}>Close</button>
      </dialog>
    </div>
  );
}
