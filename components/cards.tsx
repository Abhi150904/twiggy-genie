"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import type { Order, previewOutput } from "@/lib/schemas";
import { api } from "./api";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
export const statusLabel = (s: string) => (s[0] + s.slice(1).toLowerCase()).replaceAll("_", " ");

const VEG_LABELS: Record<string, string> = { veg: "Veg", egg: "Contains egg", nonveg: "Non-veg" };
/** The square mark printed on Indian food packets: a dot for veg, a triangle for non-veg. */
export const VegMark = ({ type }: { type: string }) => <span className={`mark ${type}`} role="img" aria-label={VEG_LABELS[type]} title={VEG_LABELS[type]} />;

export function Receipt({ preview, active, onYes }: { preview: z.infer<typeof previewOutput>; active: boolean; onYes: () => void }) {
  const warnings = preview.safety_receipt.filter((c) => !c.ok).length;
  return (
    <section className="receipt" aria-label="Order preview">
      <div className="title"><h3>{preview.cart.restaurant?.name}</h3><span className="pill">{preview.cart.eta_minutes} min</span></div>
      <ul className="lines">
        {preview.cart.items.map((i) => <li key={i.dish_id}><span><VegMark type={i.veg_type} /> {i.quantity} × {i.name}<br /><span className="muted">Spice {i.spice_level} of 5</span></span><span>₹{i.line_total}</span></li>)}
        <li className="total"><span>Total</span><span>₹{preview.cart.total}</span></li>
      </ul>
      <p className="muted">To {preview.deliver_to}</p>
      <div className={`checked ${warnings ? "warn" : ""}`}>
        <h4>{warnings ? "Checked by Twiggy: please look at this" : "Checked by Twiggy: all clear"}</h4>
        <ul className="checklist">
          {preview.safety_receipt.map((c) => (
            <li key={c.check} className={c.ok ? "ok" : "warn"}><span aria-hidden>{c.ok ? "✓" : "!"}</span><span><b>{c.check}.</b> {c.detail}</span></li>
          ))}
        </ul>
      </div>
      {active && <button className="primary" onClick={onYes}>Yes, place this order</button>}
    </section>
  );
}

/** Follows one order live over server-sent events. */
export function OrderCard({ initial, onChange }: { initial: Order; onChange: () => void }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState("");
  const id = initial.order_id;
  useEffect(() => {
    const source = new EventSource(`/api/orders/${id}/events`);
    source.onmessage = (e) => {
      const next: Order = JSON.parse(e.data);
      setOrder(next);
      onChange();
      if (next.status === "DELIVERED" || next.status === "CANCELLED") source.close();
    };
    return () => source.close();
  }, [id, onChange]);

  const step = STEPS.indexOf(order.status);
  return (
    <section className="receipt" aria-label={`Order ${id}`}>
      <h3>{order.restaurant.name}</h3>
      <p className="muted">{id}, ₹{order.total}, about {order.eta_minutes} min</p>
      {order.status === "CANCELLED" ? <p><b>Cancelled</b></p> : (
        <ol className="steps">
          {STEPS.map((s, i) => <li key={s} className={i <= step ? "done" : ""} aria-current={i === step ? "step" : undefined}>{statusLabel(s)}</li>)}
        </ol>
      )}
      <p className="sr" role="status">Order is {statusLabel(order.status)}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {order.can_cancel && (
        <button onClick={() => api<Order>(`/api/orders/${id}`, "DELETE").then(setOrder, (e: Error) => setError(e.message))}>Cancel order</button>
      )}
    </section>
  );
}
