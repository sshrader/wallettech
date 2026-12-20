"use client";

import { startAuthentication } from "@simplewebauthn/browser";
import { useState } from "react";
import { api, errorText } from "../../lib/api";

export default function LoginPage() {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function login() {
    setBusy(true);
    setMsg("");
    try {
      const opts = await api<{ challengeId: string; options: Parameters<typeof startAuthentication>[0]["optionsJSON"] }>("/auth/login/options", { method: "POST", body: {} });
      if (!opts.ok) return setMsg(errorText(opts.data));
      const response = await startAuthentication({ optionsJSON: opts.data.options });
      const res = await api("/auth/login/verify", { body: { challengeId: opts.data.challengeId, response } });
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
      <h1>Sign in</h1>
      <p>Use your passkey (security key, phone, or device biometric).</p>
      <button onClick={login} disabled={busy}>Sign in with passkey</button>
      {msg && <p role="alert">{msg}</p>}
      <p><a href="/register">Have an invite code?</a></p>
    </main>
  );
}
