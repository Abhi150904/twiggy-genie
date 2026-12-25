"use client";

import { useCallback, useEffect, useState } from "react";
import type { Cart } from "@/lib/schemas";
import { api } from "./api";

type Group = { code: string | null; added_by: Record<string, string[]> };

/** The host's side of a group order: make, copy and close the link, and follow what friends add. */
export function GroupInvite({ cart, onAddedBy, onChange }: { cart?: Cart; onAddedBy: (names: Group["added_by"]) => void; onChange: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const show = useCallback((g: Group) => {
    setCode(g.code);
    onAddedBy(g.added_by);
  }, [onAddedBy]);

  // Refetch names whenever the cart changes, which also notices that ordering closed the group.
  useEffect(() => void api<Group>("/api/group").then(show, (e: Error) => setNote(e.message)), [cart, show]);
  useEffect(() => {
    if (!code) return;
    const timer = setInterval(onChange, 4000);
    return () => clearInterval(timer);
  }, [code, onChange]);

  if (!code) {
    if (!cart?.items.length) return null;
    return (
      <>
        <button onClick={() => { setNote(""); api<Group>("/api/group", "POST").then(show, (e: Error) => setNote(e.message)); }}>Invite friends</button>
        {note && <p className="error" role="alert">{note}</p>}
      </>
    );
  }
  const link = `${location.origin}/g/${code}`;
  return (
    <section className="group">
      <h3>Group order open</h3>
      <p className="muted">Friends can add dishes from this link. Only you can order. If they add something after your preview, Genie shows you a new one.</p>
      <input readOnly aria-label="Group order link" value={link} onFocus={(e) => e.target.select()} />
      <div className="row">
        <button className="primary" onClick={() => navigator.clipboard.writeText(link).then(() => setNote("Link copied"), () => setNote("Select the link and copy it"))}>Copy link</button>
        <button onClick={() => api("/api/group", "DELETE").then(() => { setCode(null); setNote(""); }, (e: Error) => setNote(e.message))}>Close link</button>
      </div>
      {note && <p role="status">{note}</p>}
    </section>
  );
}
