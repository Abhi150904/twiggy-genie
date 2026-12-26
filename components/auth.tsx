"use client";

import { useState } from "react";
import { api } from "./api";
import { ProfileFields, readProfile } from "./profile-fields";

const DEMOS = [
  { label: "Veg, no peanuts", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
  { label: "Jain, no gluten", diet: "jain", allergens: ["gluten"], city: "Mumbai", budget: 400 },
  { label: "Non-veg, no shellfish", diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: null },
];

export function Auth({ onDone }: { onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function enter(path: string, body: object) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/auth/${path}`, "POST", body);
      await onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function submit(form: FormData) {
    const login = { email: form.get("email"), password: form.get("password") };
    return enter(mode, mode === "login" ? login : { ...login, ...readProfile(form) });
  }
  // A new account each time, so two people trying the demo never share a cart.
  const tryDemo = ({ label: _, ...profile }: (typeof DEMOS)[number]) =>
    enter("signup", { ...profile, email: `demo-${crypto.randomUUID()}@twiggy.test`, password: crypto.randomUUID() });

  return (
    <main className="auth">
      <section className="pitch">
        <p className="brand">Twiggy Genie</p>
        <h1>Say what you feel like eating.</h1>
        <p>Genie finds it, checks it against your diet, allergens and budget, and orders only after you say yes.</p>
        <blockquote>“Something spicy under ₹300 that arrives in 30 minutes, no peanuts”</blockquote>
        <section className="demo" aria-labelledby="demo">
          <h2 id="demo">Try it now, no sign-up</h2>
          <div className="chips">{DEMOS.map((d) => <button key={d.label} type="button" disabled={busy} onClick={() => tryDemo(d)}>{d.label}</button>)}</div>
          <p>Opens a new demo account. No real food is ordered.</p>
        </section>
      </section>
      <form onSubmit={(e) => { e.preventDefault(); void submit(new FormData(e.currentTarget)); }}>
        <h2>{mode === "login" ? "Log in" : "Create your account"}</h2>
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
        {mode === "signup" && <ProfileFields />}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{mode === "login" ? "Log in" : "Create account"}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }}>
          {mode === "login" ? "New here? Create an account" : "Have an account? Log in"}
        </button>
      </form>
    </main>
  );
}
