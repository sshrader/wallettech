"use client";

import { useEffect, useState } from "react";
import { api, failure, when, type AuditRow, type Failure } from "../../../lib/api";
import { useMe } from "../../../lib/me";
import { Notice } from "../../../components/Notice";

export default function AuditPage() {
  const me = useMe();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [err, setErr] = useState<Failure | null>(null);
  const [chain, setChain] = useState<string>("");

  useEffect(() => {
    if (me.role === "requester") return;
    api<AuditRow[]>("/audit").then((r) => (r.ok ? setRows(r.data) : setErr(failure(r))));
  }, [me.role]);

  async function verify() {
    setChain("Checking…");
    const r = await api<{ brokenAt: number | null }>("/audit/verify");
    if (!r.ok) return setChain(failure(r).text);
    setChain(r.data.brokenAt === null ? "Intact: no entries have been altered or removed." : `BROKEN at entry #${r.data.brokenAt}. Investigate immediately.`);
  }

  if (me.role === "requester") return <><h1>Audit log</h1><p className="muted">Your role does not include access to the audit log.</p></>;

  return (
    <>
      <h1>Audit log</h1>
      <p className="muted">Append-only and hash-chained. Showing the latest 200 entries.</p>
      <Notice error={err} />
      <p>
        <button onClick={verify}>Verify chain</button>{" "}
        {chain && <span className={chain.startsWith("BROKEN") ? "pill" : "muted"}>{chain}</span>}
      </p>
      <table>
        <thead><tr><th>#</th><th>When</th><th>Who</th><th>Action</th><th>Subject</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.id}</td>
              <td>{when(r.createdAt)}</td>
              <td>{r.actor}</td>
              <td><code>{r.action}</code></td>
              <td className="muted">{r.subjectType ? `${r.subjectType} ${r.subjectId?.slice(0, 8) ?? ""}` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
