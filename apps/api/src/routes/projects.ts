import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { appendAudit, projects, type Db } from "@wallettech/db";
import { MAX_PROJECTS, NETWORKS } from "@wallettech/shared";
import { count } from "drizzle-orm";
import { actorOf, requireRole } from "../auth.js";

const createProject = z.object({
  slug: z.string().regex(/^p\d{2}$/, "slug looks like p01"),
  name: z.string().min(1).max(100),
  network: z.enum(NETWORKS).default("devnet"),
  notes: z.string().max(2000).optional(),
});

export function registerProjectRoutes(app: FastifyInstance, db: Db) {
  app.get("/projects", { preHandler: requireRole() }, async () => db.select().from(projects).orderBy(projects.slug));

  app.post("/projects", { preHandler: requireRole("admin") }, async (req, reply) => {
    const body = createProject.parse(req.body);
    const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(projects);
    if (n >= MAX_PROJECTS) return reply.code(409).send({ error: `Project limit (${MAX_PROJECTS}) reached` });

    const [row] = await db.insert(projects).values(body).returning();
    await appendAudit(db, {
      actor: actorOf(req),
      action: "project.create",
      subjectType: "project",
      subjectId: row!.id,
      details: { slug: body.slug, network: body.network },
    });
    return reply.code(201).send(row);
  });
}
