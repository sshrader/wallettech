"use client";

import { useState } from "react";
import { api, errorText } from "../../lib/api";

/** One-time setup of the first admin. Only works while no passkey exists and BOOTSTRAP_TOKEN is set on the API. */
export default function BootstrapPage() {
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [token, setToken] = useState("");
  const [msg, setMsg] = useState("");

  async function submit() {
    setMsg("");
    const res = await api<{ code: string }>("/auth/bootstrap", { body: { email, displayName, token } });
    if (!res.ok) return setMsg(errorText(res.data));
    window.location.href = `/register?code=${encodeURIComponent(res.data.code)}`;
  }

  return (
    <main>
      <h1>First-time setup</h1>
      <p>Creates the first admin. After the first passkey is registered this page stops working. Remove BOOTSTRAP_TOKEN afterwards.</p>
      <p><input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Admin email" /></p>
      <p><input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Display name" /></p>
      <p><input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Bootstrap token" autoComplete="off" /></p>
      <button onClick={submit} disabled={!email || !displayName || !token}>Continue</button>
      {msg && <p role="alert">{msg}</p>}
    </main>
  );
}
