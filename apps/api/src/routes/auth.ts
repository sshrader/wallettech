import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import {
  appendAudit,
  invites,
  passkeyCredentials,
  sessions,
  users,
  webauthnChallenges,
  type Db,
} from "@wallettech/db";
import {
  FRESH_SIGN_IN_MS,
  SESSION_COOKIE,
  createSession,
  randomToken,
  requireFreshSignIn,
  requireRole,
  safeEqual,
  setSessionCookie,
  sha256,
} from "../auth.js";
import type { Config } from "../config.js";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

const emailSchema = z.string().email().max(200).transform((e) => e.toLowerCase());

export async function issueInvite(db: Db, cfg: Config, userId: string): Promise<string> {
  const code = randomToken(24);
  await db.insert(invites).values({
    userId,
    codeHash: sha256(code),
    expiresAt: new Date(Date.now() + cfg.inviteTtlMs),
  });
  return code;
}

async function findInvite(db: Db, code: string) {
  const [row] = await db
    .select({ invite: invites, user: users })
    .from(invites)
    .innerJoin(users, eq(users.id, invites.userId))
    .where(and(eq(invites.codeHash, sha256(code)), isNull(invites.usedAt), gt(invites.expiresAt, new Date())));
  return row && !row.user.disabled ? row : null;
}

async function storeChallenge(db: Db, challenge: string, purpose: "register" | "login", userId?: string) {
  const [row] = await db
    .insert(webauthnChallenges)
    .values({ challenge, purpose, userId: userId ?? null, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) })
    .returning({ id: webauthnChallenges.id });
  return row!.id;
}

/** Single use: the challenge is deleted as it is read, so a response can never be replayed. */
async function consumeChallenge(db: Db, id: string, purpose: "register" | "login") {
  const [row] = await db.delete(webauthnChallenges).where(eq(webauthnChallenges.id, id)).returning();
  if (!row || row.purpose !== purpose || row.expiresAt.getTime() < Date.now()) return null;
  return row;
}

const b64u = {
  toBytes: (s: string) => new Uint8Array(Buffer.from(s, "base64url")),
  fromBytes: (b: Uint8Array) => Buffer.from(b).toString("base64url"),
};

export function registerAuthRoutes(app: FastifyInstance, db: Db, cfg: Config) {
  const AUTH_LIMIT = { config: { rateLimit: { max: cfg.authRateLimitMax, timeWindow: "1 minute" } } };
  // First admin only: allowed while no passkey exists anywhere, and only with BOOTSTRAP_TOKEN.
  app.post("/auth/bootstrap", AUTH_LIMIT, async (req, reply) => {
    const body = z.object({ email: emailSchema, displayName: z.string().min(1).max(100), token: z.string() }).parse(req.body);
    if (!cfg.bootstrapToken || !safeEqual(body.token, cfg.bootstrapToken)) {
      return reply.code(401).send({ error: "Invalid bootstrap token" });
    }
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(727002)`);
      const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(passkeyCredentials);
      if (n > 0) return null;
      const [user] = await tx
        .insert(users)
        .values({ email: body.email, displayName: body.displayName, role: "admin" })
        .onConflictDoUpdate({ target: users.email, set: { displayName: body.displayName, role: "admin", disabled: false } })
        .returning();
      return user!;
    });
    if (!result) return reply.code(409).send({ error: "Already initialised. Ask an admin for an invite." });
    const code = await issueInvite(db, cfg, result.id);
    await appendAudit(db, { actor: "bootstrap", action: "auth.bootstrap", subjectType: "user", subjectId: result.id, details: { email: result.email } });
    return reply.code(201).send({ code });
  });

  app.post("/auth/register/options", AUTH_LIMIT, async (req, reply) => {
    const { code } = z.object({ code: z.string().min(10).max(200) }).parse(req.body);
    const found = await findInvite(db, code);
    if (!found) return reply.code(400).send({ error: "Invalid or expired invite" });

    const existing = await db.select({ id: passkeyCredentials.id }).from(passkeyCredentials).where(eq(passkeyCredentials.userId, found.user.id));
    const options = await generateRegistrationOptions({
      rpName: cfg.rpName,
      rpID: cfg.rpId,
      userName: found.user.email,
      userDisplayName: found.user.displayName,
      userID: new TextEncoder().encode(found.user.id),
      attestationType: "none",
      excludeCredentials: existing.map((c) => ({ id: c.id })),
      // Discoverable credential + required user verification (PIN/biometric) = possession + inherence/knowledge.
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    const challengeId = await storeChallenge(db, options.challenge, "register", found.user.id);
    return { challengeId, options };
  });

  app.post("/auth/register/verify", AUTH_LIMIT, async (req, reply) => {
    const body = z
      .object({ code: z.string(), challengeId: z.string().uuid(), response: z.record(z.string(), z.unknown()), label: z.string().max(60).optional() })
      .parse(req.body);
    const found = await findInvite(db, body.code);
    const challenge = await consumeChallenge(db, body.challengeId, "register");
    if (!found || !challenge || challenge.userId !== found.user.id) {
      return reply.code(400).send({ error: "Invalid or expired registration" });
    }
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: body.response as unknown as RegistrationResponseJSON,
        expectedChallenge: challenge.challenge,
        expectedOrigin: cfg.origin,
        expectedRPID: cfg.rpId,
        requireUserVerification: true,
      });
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, "passkey registration failed");
      return reply.code(400).send({ error: "Passkey registration failed" });
    }
    if (!verification.verified) return reply.code(400).send({ error: "Passkey registration failed" });

    const cred = verification.registrationInfo.credential;
    await db.transaction(async (tx) => {
      await tx.insert(passkeyCredentials).values({
        id: cred.id,
        userId: found.user.id,
        publicKey: b64u.fromBytes(cred.publicKey),
        counter: cred.counter,
        transports: cred.transports ?? null,
        label: body.label ?? null,
      });
      await tx.update(invites).set({ usedAt: new Date() }).where(eq(invites.id, found.invite.id));
    });
    await appendAudit(db, { actor: found.user.email, action: "auth.passkey.register", subjectType: "user", subjectId: found.user.id });

    const session = await createSession(db, cfg, found.user.id, req.headers["user-agent"]);
    setSessionCookie(reply, cfg, session.token, session.expiresAt);
    return reply.code(201).send({ id: found.user.id, email: found.user.email, role: found.user.role });
  });

  app.post("/auth/login/options", AUTH_LIMIT, async () => {
    // No allowCredentials: the browser offers discoverable passkeys for this site (no username step).
    const options = await generateAuthenticationOptions({ rpID: cfg.rpId, userVerification: "required" });
    const challengeId = await storeChallenge(db, options.challenge, "login");
    return { challengeId, options };
  });

  app.post("/auth/login/verify", AUTH_LIMIT, async (req, reply) => {
    const body = z.object({ challengeId: z.string().uuid(), response: z.record(z.string(), z.unknown()) }).parse(req.body);
    const fail = async (reason: string, who?: string) => {
      await appendAudit(db, { actor: who ?? "anonymous", action: "auth.login_failed", details: { reason } });
      return reply.code(401).send({ error: "Sign-in failed" });
    };

    const challenge = await consumeChallenge(db, body.challengeId, "login");
    if (!challenge) return fail("bad_challenge");
    const response = body.response as unknown as AuthenticationResponseJSON;

    const [row] = await db
      .select({ cred: passkeyCredentials, user: users })
      .from(passkeyCredentials)
      .innerJoin(users, eq(users.id, passkeyCredentials.userId))
      .where(eq(passkeyCredentials.id, String(response.id)));
    if (!row) return fail("unknown_credential");
    if (row.user.disabled) return fail("user_disabled", row.user.email);

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge.challenge,
        expectedOrigin: cfg.origin,
        expectedRPID: cfg.rpId,
        requireUserVerification: true,
        credential: {
          id: row.cred.id,
          publicKey: b64u.toBytes(row.cred.publicKey),
          counter: row.cred.counter,
          transports: (row.cred.transports ?? undefined) as never,
        },
      });
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, "passkey login failed");
      return fail("verification_error", row.user.email);
    }
    if (!verification.verified) return fail("not_verified", row.user.email);

    await db
      .update(passkeyCredentials)
      .set({ counter: verification.authenticationInfo.newCounter, lastUsedAt: new Date() })
      .where(eq(passkeyCredentials.id, row.cred.id));
    const session = await createSession(db, cfg, row.user.id, req.headers["user-agent"]);
    setSessionCookie(reply, cfg, session.token, session.expiresAt);
    await appendAudit(db, { actor: row.user.email, action: "auth.login", subjectType: "user", subjectId: row.user.id });
    return { id: row.user.id, email: row.user.email, displayName: row.user.displayName, role: row.user.role };
  });

  // ---- Self-service passkey management ----
  app.get("/auth/passkeys", { preHandler: requireRole() }, async (req) =>
    db
      .select({
        id: passkeyCredentials.id,
        label: passkeyCredentials.label,
        transports: passkeyCredentials.transports,
        createdAt: passkeyCredentials.createdAt,
        lastUsedAt: passkeyCredentials.lastUsedAt,
      })
      .from(passkeyCredentials)
      .where(eq(passkeyCredentials.userId, req.user!.id))
      .orderBy(passkeyCredentials.createdAt),
  );

  // Issues a one-time code so a NEW authenticator (another device or key) can be enrolled for yourself.
  app.post("/auth/passkeys/invite", { preHandler: [requireRole(), requireFreshSignIn()] }, async (req) => {
    const code = await issueInvite(db, cfg, req.user!.id);
    await appendAudit(db, { actor: req.user!.email, action: "auth.passkey.invite_self", subjectType: "user", subjectId: req.user!.id });
    return { inviteCode: code, expiresInHours: cfg.inviteTtlMs / 3_600_000 };
  });

  app.delete("/auth/passkeys/:id", { preHandler: [requireRole(), requireFreshSignIn()] }, async (req, reply) => {
    const { id } = z.object({ id: z.string().min(1).max(512) }).parse(req.params);
    const mine = await db.select({ id: passkeyCredentials.id }).from(passkeyCredentials).where(eq(passkeyCredentials.userId, req.user!.id));
    if (!mine.some((c) => c.id === id)) return reply.code(404).send({ error: "Passkey not found" });
    if (mine.length <= 1) return reply.code(409).send({ error: "You cannot remove your only passkey. Add another first." });
    await db.delete(passkeyCredentials).where(and(eq(passkeyCredentials.id, id), eq(passkeyCredentials.userId, req.user!.id)));
    await appendAudit(db, { actor: req.user!.email, action: "auth.passkey.remove", subjectType: "user", subjectId: req.user!.id });
    return { ok: true };
  });

  app.get("/auth/me", async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: "Not signed in" });
    const { id, email, displayName, role, signedInAt } = req.user;
    return { id, email, displayName, role, signedInAt, freshUntil: new Date(signedInAt.getTime() + FRESH_SIGN_IN_MS) };
  });

  app.post("/auth/logout", async (req, reply) => {
    if (req.user) {
      await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, req.user.sessionId));
      await appendAudit(db, { actor: req.user.email, action: "auth.logout" });
    }
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });
}
