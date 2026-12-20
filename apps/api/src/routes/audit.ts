import type { FastifyInstance } from "fastify";
import { desc } from "drizzle-orm";
import { auditLogs, verifyAuditChain, type Db } from "@wallettech/db";
import { requireRole } from "../auth.js";

export function registerAuditRoutes(app: FastifyInstance, db: Db) {
  const guard = { preHandler: requireRole("admin", "approver") };

  app.get("/audit", guard, async () => db.select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(200));

  /** Returns the id of the first row whose hash chain is broken, or null if intact. */
  app.get("/audit/verify", guard, async () => ({ brokenAt: await verifyAuditChain(db) }));
}
