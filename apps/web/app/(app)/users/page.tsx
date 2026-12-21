"use client";

import { useCallback, useEffect, useState } from "react";
import { api, failure, when, type Failure, type Me, type UserRow } from "../../../lib/api";
import { useMe } from "../../../lib/me";
import { InviteBox, Notice } from "../../../components/Notice";

const ROLES: Me["role"][] = ["requester", "approver", "admin"];

export default function UsersPage() {
  const me = useMe();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [err, setErr] = useState<Failure | null>(null);
  const [invite, setInvite] = useState<{ who: string; code: string; hours: number } | null>(null);
  const [form, setForm] = useState({ email: "", displayName: "", role: "requester" as Me["role"] });

  const load = useCallback(async () => {
    const r = await api<UserRow[]>("/users");
    if (r.ok) setUsers(r.data); else setErr(failure(r));
  }, []);
  useEffect(() => { if (me.role === "admin") load(); }, [me.role, load]);

  if (me.role !== "admin") return <><h1>Users</h1><p className="muted">Only admins can manage users.</p></>;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setInvite(null);
    const r = await api<{ inviteCode: string; expiresInHours: number }>("/users", { body: form });
    if (!r.ok) return setErr(failure(r));
    setInvite({ who: form.email, code: r.data.inviteCode, hours: r.data.expiresInHours });
    setForm({ email: "", displayName: "", role: "requester" });
    load();
  }

  async function act(path: string, body: unknown, who?: string) {
    setErr(null);
    const r = await api<{ inviteCode?: string; expiresInHours?: number }>(path, { body });
    if (!r.ok) return setErr(failure(r));
    if (r.data.inviteCode && who) setInvite({ who, code: r.data.inviteCode, hours: r.data.expiresInHours ?? 24 });
    load();
  }

  return (
    <>
      <h1>Users</h1>
      <p className="muted">People get access through a one-time invite. They create their own passkey; there are no passwords.</p>
      <Notice error={err} />
      {invite && (
        <>
          <p><strong>Invite for {invite.who}</strong></p>
          <InviteBox code={invite.code} hours={invite.hours} />
        </>
      )}

      <h2>Invite a person</h2>
      <form className="grid" onSubmit={create}>
        <label>Email<input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
        <label>Name<input required maxLength={100} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></label>
        <label>Role
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Me["role"] })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
        </label>
        <div className="full"><button type="submit">Create invite</button></div>
      </form>
      <p className="muted"><strong>requester</strong> proposes funding · <strong>approver</strong> approves it (never their own) · <strong>admin</strong> manages users and the registry.</p>

      <h2>People</h2>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Added</th><th /></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.displayName} {u.disabled && <span className="pill">disabled</span>}</td>
              <td>{u.email}</td>
              <td>
                <select value={u.role} disabled={u.id === me.id} onChange={(e) => act(`/users/${u.id}/role`, { role: e.target.value })}>
                  {ROLES.map((r) => <option key={r}>{r}</option>)}
                </select>
              </td>
              <td>{when(u.createdAt)}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                <button className="secondary" onClick={() => act(`/users/${u.id}/invite`, {}, u.email)}>New invite</button>{" "}
                {u.id !== me.id && (u.disabled
                  ? <button className="secondary" onClick={() => act(`/users/${u.id}/enable`, {})}>Enable</button>
                  : <button className="danger" onClick={() => window.confirm(`Disable ${u.email}? Their sessions end immediately.`) && act(`/users/${u.id}/disable`, {})}>Disable</button>)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">“New invite” also serves as recovery: it lets that person enrol a replacement passkey.</p>
    </>
  );
}
