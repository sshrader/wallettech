import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { appendAudit, sessions, users, type Db } from "@wallettech/db";
import { USER_ROLES } from "@wallettech/shared";
import { actorOf, requireFreshSignIn, requireRole } from "../auth.js";
import type { Config } from "../config.js";
import { issueInvite } from "./auth.js";

const idParam = z.object({ id: z.string().uuid() });

export function registerUserRoutes(app: FastifyInstance, db: Db, cfg: Config) {
  const adminOnly = { preHandler: requireRole("admin") };
  // Sensitive: also needs a recent passkey sign-in.
  const adminFresh = { preHandler: [requireRole("admin"), requireFreshSignIn()] };

  app.get("/users", adminOnly, async () =>
    db
      .select({ id: users.id, email: users.email, displayName: users.displayName, role: users.role, disabled: users.disabled, createdAt: users.createdAt })
      .from(users)
      .orderBy(users.email),
  );

  // Creates the user and returns a one-time invite code. The code is shown once and is not stored.
  app.post("/users", adminFresh, async (req, reply) => {
    const body = z
      .object({ email: z.string().email().max(200).transform((e) => e.toLowerCase()), displayName: z.string().min(1).max(100), role: z.enum(USER_ROLES) })
      .parse(req.body);
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email));
    if (existing) return reply.code(409).send({ error: "User already exists. Use the re-invite endpoint to add a passkey." });
    const [user] = await db.insert(users).values(body).returning();
    const code = await issueInvite(db, cfg, user!.id);
    await appendAudit(db, { actor: actorOf(req), action: "user.create", subjectType: "user", subjectId: user!.id, details: { email: body.email, role: body.role } });
    return reply.code(201).send({ id: user!.id, email: user!.email, role: user!.role, inviteCode: code, expiresInHours: cfg.inviteTtlMs / 3_600_000 });
  });

  // Lost device / extra passkey: issue a fresh one-time code for an existing user.
  app.post("/users/:id/invite", adminFresh, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const [user] = await db.select().from(users).where(eq(users.id, id));
    if (!user) return reply.code(404).send({ error: "Unknown user" });
    const code = await issueInvite(db, cfg, id);
    await appendAudit(db, { actor: actorOf(req), action: "user.reinvite", subjectType: "user", subjectId: id });
    return { inviteCode: code, expiresInHours: cfg.inviteTtlMs / 3_600_000 };
  });

  app.post("/users/:id/role", adminFresh, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { role } = z.object({ role: z.enum(USER_ROLES) }).parse(req.body);
    if (id === req.user!.id) return reply.code(409).send({ error: "You cannot change your own role" });
    const [row] = await db.update(users).set({ role }).where(eq(users.id, id)).returning({ id: users.id });
    if (!row) return reply.code(404).send({ error: "Unknown user" });
    await appendAudit(db, { actor: actorOf(req), action: "user.role_change", subjectType: "user", subjectId: id, details: { role } });
    return { ok: true };
  });

  const setDisabled = (disabled: boolean) => async (req: Parameters<typeof actorOf>[0], reply: any) => {
    const { id } = idParam.parse((req as any).params);
    if (disabled && id === req.user!.id) return reply.code(409).send({ error: "You cannot disable yourself" });
    const [row] = await db.update(users).set({ disabled }).where(eq(users.id, id)).returning({ id: users.id });
    if (!row) return reply.code(404).send({ error: "Unknown user" });
    if (disabled) {
      await db.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.userId, id), isNull(sessions.revokedAt)));
    }
    await appendAudit(db, { actor: actorOf(req), action: disabled ? "user.disable" : "user.enable", subjectType: "user", subjectId: id });
    return { ok: true };
  };
  app.post("/users/:id/disable", adminOnly, setDisabled(true));
  app.post("/users/:id/enable", adminOnly, setDisabled(false));
}
