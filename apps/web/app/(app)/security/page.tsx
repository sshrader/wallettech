"use client";

import { useCallback, useEffect, useState } from "react";
import { api, failure, when, type Failure, type Passkey } from "../../../lib/api";
import { useMe } from "../../../lib/me";
import { InviteBox, Notice } from "../../../components/Notice";

export default function SecurityPage() {
  const me = useMe();
  const [keys, setKeys] = useState<Passkey[]>([]);
  const [err, setErr] = useState<Failure | null>(null);
  const [invite, setInvite] = useState<{ code: string; hours: number } | null>(null);

  const load = useCallback(async () => {
    const r = await api<Passkey[]>("/auth/passkeys");
    if (r.ok) setKeys(r.data);
    else setErr(failure(r));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function addDevice() {
    setErr(null);
    const r = await api<{ inviteCode: string; expiresInHours: number }>("/auth/passkeys/invite", { body: {} });
    if (!r.ok) return setErr(failure(r));
    setInvite({ code: r.data.inviteCode, hours: r.data.expiresInHours });
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this passkey? You will no longer be able to sign in with it.")) return;
    setErr(null);
    const r = await api(`/auth/passkeys/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!r.ok) return setErr(failure(r));
    load();
  }

  return (
    <>
      <h1>Security</h1>
      <p className="muted">Your passkeys are the only way into this account. Keep at least two, on different devices or security keys.</p>
      <Notice error={err} />
      {keys.length < 2 && (
        <div className="notice warn">You only have one passkey. If you lose that device you will be locked out. Add a second one below.</div>
      )}

      <h2>Your passkeys</h2>
      <table>
        <thead><tr><th>Label</th><th>Added</th><th>Last used</th><th /></tr></thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k.id}>
              <td>{k.label ?? <span className="muted">Unnamed</span>}</td>
              <td>{when(k.createdAt)}</td>
              <td>{when(k.lastUsedAt)}</td>
              <td><button className="danger" disabled={keys.length <= 1} onClick={() => remove(k.id)}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Add another device or security key</h2>
      <p className="muted">
        This creates a one-time link. Open it on the <strong>other</strong> device or with a different security key.
        The same authenticator cannot be registered twice.
      </p>
      <button onClick={addDevice}>Create invite link</button>
      {invite && <InviteBox code={invite.code} hours={invite.hours} />}

      <h2>Session</h2>
      <p className="muted">
        Sensitive actions (adding passkeys, creating users, changing roles) need a sign-in within the last 15 minutes. Yours counts
        until {new Date(me.freshUntil).toLocaleTimeString()}. Idle sessions end after 2 hours.
      </p>
    </>
  );
}
