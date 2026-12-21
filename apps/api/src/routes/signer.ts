import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { appendAudit, projects, wallets, type Db } from "@wallettech/db";
import { PROJECT_WALLET_ROLES } from "@wallettech/shared";
import { actorOf, requireFreshSignIn, requireRole } from "../auth.js";
import type { SignerProvider } from "../signer/provider.js";

export function registerSignerRoutes(app: FastifyInstance, db: Db, signer: SignerProvider | undefined) {
  /** Is a key service connected, and as whom? Never returns credentials. */
  app.get("/signer/status", { preHandler: requireRole("admin") }, async (_req, reply) => {
    if (!signer) return { configured: false };
    try {
      return { configured: true, ...(await signer.status()) };
    } catch (err) {
      reply.log.warn({ err: (err as Error).message }, "signer status check failed");
      return { configured: true, error: "Could not authenticate with the key service. Check the credentials." };
    }
  });

  /**
   * Creates the project's missing wallets inside the key service and registers their public addresses.
   * Treasury wallets are intentionally not creatable here: they stay on hardware / Squads.
   */
  app.post("/projects/:slug/wallets/generate", { preHandler: [requireRole("admin"), requireFreshSignIn()] }, async (req, reply) => {
    if (!signer) return reply.code(503).send({ error: "No key service is configured. See docs/TURNKEY.md." });
    const { slug } = z.object({ slug: z.string().regex(/^p\d{2}$/) }).parse(req.params);
    const { roles } = z.object({ roles: z.array(z.enum(PROJECT_WALLET_ROLES)).min(1).optional() }).parse(req.body ?? {});

    const [project] = await db.select().from(projects).where(eq(projects.slug, slug));
    if (!project) return reply.code(404).send({ error: "Unknown project" });
    if (project.status === "archived" || project.status === "restricted") {
      return reply.code(409).send({ error: `Project is ${project.status}` });
    }

    const existing = await db.select({ role: wallets.role }).from(wallets).where(eq(wallets.projectId, project.id));
    const have = new Set(existing.map((w) => w.role));
    const todo = (roles ?? PROJECT_WALLET_ROLES).filter((r) => !have.has(r));

    const created: { label: string; role: string; address: string }[] = [];
    for (const role of todo) {
      const label = `${slug.toUpperCase()}-${role.toUpperCase()}`;
      try {
        // Sequential on purpose: key-service APIs are rate limited and a half-finished batch must be resumable.
        const w = await signer.createWallet(label);
        await db.insert(wallets).values({
          projectId: project.id,
          address: w.address,
          label,
          role,
          network: project.network,
          signerKind: "kms",
          signerRef: w.signerRef,
        });
        await appendAudit(db, {
          actor: actorOf(req),
          action: "wallet.generate",
          subjectType: "project",
          subjectId: project.id,
          details: { label, role, address: w.address, signerRef: w.signerRef, provider: signer.name },
        });
        created.push({ label, role, address: w.address });
      } catch (err) {
        req.log.error({ err: (err as Error).message, label }, "wallet generation failed");
        return reply.code(502).send({
          error: `Stopped at ${label}. ${created.length} wallet(s) were created before the failure; run again to continue.`,
          created,
        });
      }
    }
    return reply.code(created.length > 0 ? 201 : 200).send({ created, alreadyHad: [...have] });
  });
}
