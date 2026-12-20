import type { FastifyInstance } from "fastify";
import { desc } from "drizzle-orm";
import { auditLogs, verifyAuditChain, type Db } from "@wallettech/db";

export function registerAuditRoutes(app: FastifyInstance, db: Db) {
  app.get("/audit", async () => db.select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(200));

  /** Returns the id of the first row whose hash chain is broken, or null if intact. */
  app.get("/audit/verify", async () => ({ brokenAt: await verifyAuditChain(db) }));
}
