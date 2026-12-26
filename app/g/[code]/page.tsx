"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/components/api";
import { VegMark } from "@/components/cards";
import { DietAndAllergens } from "@/components/profile-fields";
import type { GroupView } from "@/lib/group";

type Friend = { name: string; diet: FormDataEntryValue | null; allergens: FormDataEntryValue[] };

/** Where friends add dishes to someone's group order. No account needed. */
export default function GroupPage() {
  const { code } = useParams<{ code: string }>();
  const [friend, setFriend] = useState<Friend>();
  const [group, setGroup] = useState<GroupView>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(who: Friend, dish?: { id: string; name: string }) {
    setBusy(true);
    setError("");
    try {
      const pick = dish && { name: who.name, dish_id: dish.id, quantity: 1 };
      setGroup(await api<GroupView>(`/api/group/${code}`, "POST", { diet: who.diet, allergens: who.allergens, pick }));
      setFriend(who);
      setMessage(dish ? `Added ${dish.name}` : "");
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  useEffect(() => {
    if (!friend) return;
    const timer = setInterval(() => {
      api<GroupView>(`/api/group/${code}`, "POST", { diet: friend.diet, allergens: friend.allergens }).then(setGroup, (e: Error) => setError(e.message));
    }, 5000);
    return () => clearInterval(timer);
  }, [code, friend]);

  if (!friend || !group) {
    return (
      <main className="friend">
        <p className="brand">Twiggy Genie</p>
        <h1>Join the group order</h1>
        <p>Tell us what you avoid, and we will only show dishes that are safe for you and your host.</p>
        <form onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void send({ name: String(form.get("name")), diet: form.get("diet"), allergens: form.getAll("allergens") });
        }}>
          <label>Your name<input name="name" required maxLength={30} autoComplete="given-name" /></label>
          <DietAndAllergens />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>See the menu</button>
        </form>
      </main>
    );
  }
  return (
    <main className="friend">
      <p className="brand">Twiggy Genie</p>
      <h1>{group.restaurant}</h1>
      <p role="status">{message || `Hi ${friend.name}, pick what you like. Your host places the order.`}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <section>
        <h2>In the cart</h2>
        <ul className="lines">
          {group.cart.map((i) => <li key={i.dish_id}><span>{i.quantity} × {i.name}{i.added_by.length > 0 && <span className="muted"><br />Added by {i.added_by.join(", ")}</span>}</span><span>₹{i.line_total}</span></li>)}
          <li className="total"><span>Total</span><span>₹{group.total}</span></li>
        </ul>
        <p className="muted">To remove a dish, ask your host.</p>
      </section>
      <section>
        <h2>Menu</h2>
        {group.hidden > 0 && <p className="muted">{group.hidden} dishes are hidden because they don’t fit everyone.</p>}
        <ul className="lines">
          {group.dishes.map((d) => (
            <li key={d.id}>
              <span><VegMark type={d.veg_type} /> {d.name}<br /><span className="muted">₹{d.price}, spice {d.spice_level} of 5{d.allergens.length > 0 && `, contains ${d.allergens.join(", ").replaceAll("_", " ")}`}</span></span>
              <button disabled={busy} aria-label={`Add ${d.name}, ₹${d.price}`} onClick={() => send(friend, d)}>Add</button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
