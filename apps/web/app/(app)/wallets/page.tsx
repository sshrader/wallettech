"use client";

import { useCallback, useEffect, useState } from "react";
import { api, failure, sol, when, type Failure, type Project, type Wallet } from "../../../lib/api";
import { useMe } from "../../../lib/me";
import { Notice } from "../../../components/Notice";

interface SignerInfo {
  configured: boolean;
  provider?: string;
  organizationName?: string;
  username?: string;
  error?: string;
}

const PROJECT_ROLE_COUNT = 4;
const ROLES = ["treasury_main", "treasury_ops", "dev", "ops", "trade", "test"];
const SIGNERS = ["hardware", "squads", "kms", "external"];
const NETWORKS = ["devnet", "mainnet"];

function suggestLabel(role: string, slug: string): string {
  if (role === "treasury_main") return "TREASURY-MAIN";
  if (role === "treasury_ops") return "TREASURY-OPS";
  return slug ? `${slug.toUpperCase()}-${role.toUpperCase()}` : "";
}

function explorer(w: Wallet): string {
  return `https://solscan.io/account/${w.address}${w.network === "devnet" ? "?cluster=devnet" : ""}`;
}

function WalletTable({ wallets }: { wallets: Wallet[] }) {
  if (wallets.length === 0) return <p className="muted">No wallets registered.</p>;
  return (
    <table>
      <thead><tr><th>Label</th><th>Role</th><th>Address</th><th>Network</th><th>Balance</th><th>Signer</th></tr></thead>
      <tbody>
        {wallets.map((w) => (
          <tr key={w.id}>
            <td><strong>{w.label}</strong></td>
            <td>{w.role}</td>
            <td><a href={explorer(w)} target="_blank" rel="noreferrer noopener" title={w.address}><code>{w.address.slice(0, 6)}…{w.address.slice(-6)}</code></a></td>
            <td>{w.network}</td>
            <td title={w.balanceError ?? undefined}>{sol(w.balanceLamports)}{w.balanceError ? <span className="muted"> · stale (check failed)</span> : w.balanceCheckedAt ? <span className="muted"> · {when(w.balanceCheckedAt)}</span> : null}</td>
            <td>{w.signerKind}{w.signerRef ? <span className="muted"> · {w.signerRef}</span> : null}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function WalletsPage() {
  const me = useMe();
  const admin = me.role === "admin";
  const [projects, setProjects] = useState<Project[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [err, setErr] = useState<Failure | null>(null);
  const [signer, setSigner] = useState<SignerInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [info, setInfo] = useState<string>("");

  const [pf, setPf] = useState({ slug: "", name: "", network: "devnet" });
  const [wf, setWf] = useState({ projectSlug: "", role: "dev", label: "", address: "", network: "devnet", signerKind: "external", signerRef: "" });

  const load = useCallback(async () => {
    const [p, w] = await Promise.all([api<Project[]>("/projects"), api<Wallet[]>("/wallets")]);
    if (p.ok) setProjects(p.data); else setErr(failure(p));
    if (w.ok) setWallets(w.data); else setErr(failure(w));
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (admin) api<SignerInfo>("/signer/status").then((r) => r.ok && setSigner(r.data));
  }, [admin]);

  async function generate(p: Project) {
    setErr(null);
    setInfo("");
    setBusy(p.slug);
    const r = await api<{ created: { label: string }[]; error?: string }>(`/projects/${p.slug}/wallets/generate`, { body: {} });
    setBusy(null);
    if (!r.ok) {
      await load(); // a partial run may still have created some wallets
      return setErr(failure(r));
    }
    setInfo(r.data.created.length ? `Created ${r.data.created.map((c) => c.label).join(", ")}.` : "Nothing to create: this project already has all four wallets.");
    load();
  }

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const r = await api("/projects", { body: pf });
    if (!r.ok) return setErr(failure(r));
    setPf({ slug: "", name: "", network: pf.network });
    load();
  }

  async function registerWallet(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const isTreasury = wf.role.startsWith("treasury");
    const body = {
      ...(isTreasury ? {} : { projectSlug: wf.projectSlug }),
      role: wf.role,
      label: wf.label || suggestLabel(wf.role, wf.projectSlug),
      address: wf.address.trim(),
      network: wf.network,
      signerKind: wf.signerKind,
      ...(wf.signerRef ? { signerRef: wf.signerRef } : {}),
    };
    const r = await api("/wallets", { body });
    if (!r.ok) return setErr(failure(r));
    setWf({ ...wf, address: "", label: "", signerRef: "" });
    load();
  }

  const treasury = wallets.filter((w) => !w.projectId);
  const isTreasuryRole = wf.role.startsWith("treasury");

  return (
    <>
      <h1>Wallets and projects</h1>
      <p className="muted">A registry of public addresses and who controls them. Nothing here can move funds.</p>
      <Notice error={err} />
      {info && <div className="notice ok">{info}</div>}
      {admin && signer && (
        signer.configured && !signer.error ? (
          <div className="notice ok">Key service connected: {signer.organizationName} (acting as <code>{signer.username}</code>). Project wallets can be generated with one click; their private keys never leave the service.</div>
        ) : signer.configured ? (
          <div className="notice error">{signer.error}</div>
        ) : (
          <div className="notice warn">No key service is connected, so project wallets must be registered by hand. See <code>docs/TURNKEY.md</code> to enable one-click generation.</div>
        )
      )}

      <h2>Treasury</h2>
      <WalletTable wallets={treasury} />

      {projects.map((p) => (
        <section key={p.id}>
          <h2>{p.name} <span className="pill">{p.slug}</span> <span className="pill">{p.status}</span> <span className="pill">{p.network}</span></h2>
          <WalletTable wallets={wallets.filter((w) => w.projectId === p.id)} />
          {admin && signer?.configured && !signer.error && wallets.filter((w) => w.projectId === p.id).length < PROJECT_ROLE_COUNT && (
            <p><button disabled={busy !== null} onClick={() => generate(p)}>{busy === p.slug ? "Generating…" : "Generate missing wallets"}</button></p>
          )}
        </section>
      ))}
      {projects.length === 0 && <p className="muted">No projects yet.</p>}

      {admin && (
        <>
          <h2>New project</h2>
          <form className="grid" onSubmit={createProject}>
            <label>Slug<input required pattern="p\d{2}" placeholder="p01" value={pf.slug} onChange={(e) => setPf({ ...pf, slug: e.target.value })} /></label>
            <label>Name<input required maxLength={100} value={pf.name} onChange={(e) => setPf({ ...pf, name: e.target.value })} /></label>
            <label>Network
              <select value={pf.network} onChange={(e) => setPf({ ...pf, network: e.target.value })}>{NETWORKS.map((n) => <option key={n}>{n}</option>)}</select>
            </label>
            <div className="full"><button type="submit">Create project</button></div>
          </form>

          <h2>Register a wallet</h2>
          <div className="notice warn">Public addresses only. Never paste a private key, keypair, or seed phrase. The server rejects anything that looks like one.</div>
          <form className="grid" onSubmit={registerWallet}>
            <label>Role
              <select value={wf.role} onChange={(e) => setWf({ ...wf, role: e.target.value, label: "" })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
            </label>
            <label>Project
              <select disabled={isTreasuryRole} required={!isTreasuryRole} value={isTreasuryRole ? "" : wf.projectSlug} onChange={(e) => setWf({ ...wf, projectSlug: e.target.value, label: "" })}>
                <option value="">{isTreasuryRole ? "(treasury: none)" : "Choose…"}</option>
                {projects.map((p) => <option key={p.id} value={p.slug}>{p.slug} · {p.name}</option>)}
              </select>
            </label>
            <label>Label<input placeholder={suggestLabel(wf.role, wf.projectSlug) || "P01-DEV"} value={wf.label} onChange={(e) => setWf({ ...wf, label: e.target.value.toUpperCase() })} /></label>
            <label className="full">Public address<input required spellCheck={false} autoComplete="off" value={wf.address} onChange={(e) => setWf({ ...wf, address: e.target.value })} /></label>
            <label>Network
              <select value={wf.network} onChange={(e) => setWf({ ...wf, network: e.target.value })}>{NETWORKS.map((n) => <option key={n}>{n}</option>)}</select>
            </label>
            <label>Signer type
              <select value={wf.signerKind} onChange={(e) => setWf({ ...wf, signerKind: e.target.value })}>{SIGNERS.map((s) => <option key={s}>{s}</option>)}</select>
            </label>
            <label>Signer reference (optional)<input placeholder="e.g. Squads vault address, device name" value={wf.signerRef} onChange={(e) => setWf({ ...wf, signerRef: e.target.value })} /></label>
            <div className="full"><button type="submit">Register wallet</button></div>
          </form>
        </>
      )}
    </>
  );
}
