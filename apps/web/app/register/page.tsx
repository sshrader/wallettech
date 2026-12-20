"use client";

import { startRegistration } from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import { api, errorText } from "../../lib/api";

export default function RegisterPage() {
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("code");
    if (c) setCode(c);
  }, []);

  async function register() {
    setBusy(true);
    setMsg("");
    try {
      const opts = await api<{ challengeId: string; options: Parameters<typeof startRegistration>[0]["optionsJSON"] }>("/auth/register/options", { body: { code } });
      if (!opts.ok) return setMsg(errorText(opts.data));
      const response = await startRegistration({ optionsJSON: opts.data.options });
      const res = await api("/auth/register/verify", { body: { code, challengeId: opts.data.challengeId, response, label: label || undefined } });
      if (!res.ok) return setMsg(errorText(res.data));
      window.location.href = "/";
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>Register a passkey</h1>
      <p>Paste the one-time invite code an admin gave you. A passkey that requires a PIN or biometric is mandatory.</p>
      <p><input value={code} onChange={(e) => setCode(e.target.value.trim())} placeholder="Invite code" size={50} autoComplete="off" /></p>
      <p><input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Device label (optional)" /></p>
      <button onClick={register} disabled={busy || code.length < 10}>Create passkey</button>
      {msg && <p role="alert">{msg}</p>}
    </main>
  );
}
