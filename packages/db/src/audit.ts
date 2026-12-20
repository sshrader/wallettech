import { createHash } from "node:crypto";
import { desc, sql } from "drizzle-orm";
import { auditLogs } from "./schema.js";
import type { Db } from "./client.js";

export interface AuditEntry {
  actor: string;
  action: string;
  subjectType?: string;
  subjectId?: string;
  details?: Record<string, unknown>;
}

/** JSON with recursively sorted keys. Postgres jsonb does not preserve key order, so hashing must not depend on it. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function hashEntry(prevHash: string | null, e: AuditEntry, ts: string): string {
  return createHash("sha256")
    .update(canonical([prevHash, e.actor, e.action, e.subjectType ?? null, e.subjectId ?? null, e.details ?? null, ts]))
    .digest("hex");
}

/** Appends a hash-chained audit row. Serialised with an advisory lock so the chain never forks. */
export async function appendAudit(db: Db, entry: AuditEntry): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(727001)`);
    const [last] = await tx.select({ hash: auditLogs.hash }).from(auditLogs).orderBy(desc(auditLogs.id)).limit(1);
    const prevHash = last?.hash ?? null;
    const ts = new Date().toISOString();
    await tx.insert(auditLogs).values({
      ...entry,
      details: entry.details ?? null,
      prevHash,
      hash: hashEntry(prevHash, entry, ts),
      createdAt: new Date(ts),
    });
  });
}

/** Walks the chain and returns the id of the first broken link, or null if intact. */
export async function verifyAuditChain(db: Db): Promise<number | null> {
  const rows = await db.select().from(auditLogs).orderBy(auditLogs.id);
  let prev: string | null = null;
  for (const r of rows) {
    const expected = hashEntry(
      prev,
      {
        actor: r.actor,
        action: r.action,
        subjectType: r.subjectType ?? undefined,
        subjectId: r.subjectId ?? undefined,
        details: (r.details as Record<string, unknown> | null) ?? undefined,
      },
      r.createdAt.toISOString(),
    );
    if (r.prevHash !== prev || r.hash !== expected) return r.id;
    prev = r.hash;
  }
  return null;
}
