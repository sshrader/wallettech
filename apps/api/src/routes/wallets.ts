import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { isAddress } from "@solana/kit";
import { and, eq } from "drizzle-orm";
import { appendAudit, projects, wallets, type Db } from "@wallettech/db";
import { NETWORKS, SIGNER_KINDS, WALLET_ROLES } from "@wallettech/shared";
import { actorOf, requireRole } from "../auth.js";

const registerWallet = z
  .object({
    projectSlug: z.string().regex(/^p\d{2}$/).optional(),
    address: z.string().refine((a) => isAddress(a), "not a valid Solana address"),
    label: z.string().regex(/^[A-Z0-9-]+$/, "e.g. P01-DEV or TREASURY-OPS").max(40),
    role: z.enum(WALLET_ROLES),
    network: z.enum(NETWORKS),
    signerKind: z.enum(SIGNER_KINDS),
    /** Opaque pointer to the signer (Squads vault address, KMS key id, device name). Not a key. */
    signerRef: z.string().max(200).optional(),
  })
  .refine((w) => (w.role.startsWith("treasury") ? !w.projectSlug : !!w.projectSlug), {
    message: "Treasury wallets have no project; all other roles require projectSlug",
  });

export function registerWalletRoutes(app: FastifyInstance, db: Db) {
  app.get("/wallets", { preHandler: requireRole() }, async (req) => {
    const { projectSlug } = z.object({ projectSlug: z.string().optional() }).parse(req.query);
    if (!projectSlug) return db.select().from(wallets).orderBy(wallets.label);
    const [p] = await db.select().from(projects).where(eq(projects.slug, projectSlug));
    if (!p) return [];
    return db.select().from(wallets).where(eq(wallets.projectId, p.id)).orderBy(wallets.label);
  });

  app.post("/wallets", { preHandler: requireRole("admin") }, async (req, reply) => {
    const body = registerWallet.parse(req.body);

    let projectId: string | null = null;
    if (body.projectSlug) {
      const [p] = await db.select().from(projects).where(eq(projects.slug, body.projectSlug));
      if (!p) return reply.code(404).send({ error: "Unknown project" });
      if (p.network !== body.network) {
        return reply.code(409).send({ error: `Project is on ${p.network}; wallet network must match` });
      }
      projectId = p.id;
      const [dup] = await db
        .select({ id: wallets.id })
        .from(wallets)
        .where(and(eq(wallets.projectId, p.id), eq(wallets.role, body.role)));
      if (dup) return reply.code(409).send({ error: `Project already has a ${body.role} wallet` });
    }

    const { projectSlug: _slug, ...rest } = body;
    const [row] = await db.insert(wallets).values({ ...rest, projectId }).returning();
    await appendAudit(db, {
      actor: actorOf(req),
      action: "wallet.register",
      subjectType: "wallet",
      subjectId: row!.id,
      details: { label: body.label, role: body.role, address: body.address },
    });
    return reply.code(201).send(row);
  });
}
