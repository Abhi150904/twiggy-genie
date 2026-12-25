"use client";

import { useState } from "react";
import { api } from "./api";
import { ProfileFields, readProfile } from "./profile-fields";

export function Auth({ onDone }: { onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(form: FormData) {
    setBusy(true);
    setError("");
    try {
      const login = { email: form.get("email"), password: form.get("password") };
      await api(`/api/auth/${mode}`, "POST", mode === "login" ? login : { ...login, ...readProfile(form) });
      await onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section className="pitch">
        <p className="brand">Twiggy Genie</p>
        <h1>Say what you feel like eating.</h1>
        <p>Genie finds it, checks it against your diet, allergens and budget, and orders only after you say yes.</p>
        <blockquote>“Something spicy under ₹300 that arrives in 30 minutes, no peanuts”</blockquote>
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
