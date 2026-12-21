import type { FastifyInstance } from "fastify";
import { count, desc, eq, isNull } from "drizzle-orm";
import { approvals, auditLogs, projects, riskEvents, wallets, type Db } from "@wallettech/db";
import { requireRole } from "../auth.js";

export function registerOverviewRoutes(app: FastifyInstance, db: Db) {
  app.get("/overview", { preHandler: requireRole() }, async () => {
    const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
    const [projectsTotal, projectsActive, walletsTotal, openRisk, pendingApprovals, treasury, [lastAudit]] = await Promise.all([
      n(db.select({ n: count() }).from(projects)),
      n(db.select({ n: count() }).from(projects).where(eq(projects.status, "active"))),
      n(db.select({ n: count() }).from(wallets)),
      n(db.select({ n: count() }).from(riskEvents).where(isNull(riskEvents.resolvedAt))),
      n(db.select({ n: count() }).from(approvals).where(eq(approvals.status, "pending"))),
      db.select({ role: wallets.role, label: wallets.label, network: wallets.network, balanceLamports: wallets.balanceLamports, balanceCheckedAt: wallets.balanceCheckedAt }).from(wallets).where(isNull(wallets.projectId)),
      db.select({ createdAt: auditLogs.createdAt }).from(auditLogs).orderBy(desc(auditLogs.id)).limit(1),
    ]);
    return {
      projects: { total: projectsTotal, active: projectsActive },
      wallets: { total: walletsTotal },
      treasury: {
        main: treasury.find((t) => t.role === "treasury_main") ?? null,
        ops: treasury.find((t) => t.role === "treasury_ops") ?? null,
      },
      openRiskEvents: openRisk,
      pendingApprovals,
      lastAuditAt: lastAudit?.createdAt ?? null,
    };
  });
}
