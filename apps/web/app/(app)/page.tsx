"use client";

import { useEffect, useState } from "react";
import { api, failure, sol, when, type Failure, type Overview } from "../../lib/api";
import { useMe } from "../../lib/me";
import { Notice } from "../../components/Notice";

export default function OverviewPage() {
  const me = useMe();
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState<Failure | null>(null);

  useEffect(() => {
    api<Overview>("/overview").then((r) => (r.ok ? setO(r.data) : setErr(failure(r))));
  }, []);

  const needsTreasury = o && (!o.treasury.main || !o.treasury.ops);

  return (
    <>
      <h1>Overview</h1>
      <p className="muted">Signed in as {me.email}.</p>
      <Notice error={err} />
      {o && (
        <>
          {needsTreasury && me.role === "admin" && (
            <div className="notice warn">
              Setup: register your treasury wallets (<code>TREASURY-MAIN</code> and <code>TREASURY-OPS</code>) on the{" "}
              <a href="/wallets">Wallets page</a>. Public addresses only, never keys.
            </div>
          )}
          <div className="cards">
            <div className="card"><div className="muted">Projects</div><div className="big">{o.projects.active} / {o.projects.total}</div><div className="muted">active / total</div></div>
            <div className="card"><div className="muted">Registered wallets</div><div className="big">{o.wallets.total}</div></div>
            <div className="card"><div className="muted">Main treasury</div><div className="big" style={{ fontSize: "1.1rem" }}>{o.treasury.main ? o.treasury.main.label : "Not registered"}</div>{o.treasury.main && <div>{sol(o.treasury.main.balanceLamports)}</div>}{o.treasury.main && <div className="muted">{o.treasury.main.network} · checked {when(o.treasury.main.balanceCheckedAt)}</div>}</div>
            <div className="card"><div className="muted">Operations treasury</div><div className="big" style={{ fontSize: "1.1rem" }}>{o.treasury.ops ? o.treasury.ops.label : "Not registered"}</div>{o.treasury.ops && <div>{sol(o.treasury.ops.balanceLamports)}</div>}{o.treasury.ops && <div className="muted">{o.treasury.ops.network} · checked {when(o.treasury.ops.balanceCheckedAt)}</div>}</div>
            <div className="card"><div className="muted">Open risk events</div><div className="big">{o.openRiskEvents}</div></div>
            <div className="card"><div className="muted">Pending approvals</div><div className="big">{o.pendingApprovals}</div></div>
          </div>
          <p className="muted" style={{ marginTop: 16 }}>Last recorded activity: {when(o.lastAuditAt)}</p>
          <p className="muted">Balances are read from the chain by the worker about once a minute (observation only). The funding workflow arrives in the next phase. This system never holds private keys.</p>
        </>
      )}
    </>
  );
}
