import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { sessions, users, type Db } from "@wallettech/db";
import type { UserRole } from "@wallettech/shared";
import type { Config } from "./config.js";

export const SESSION_COOKIE = "wt_session";

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  sessionId: string;
  /** When this sign-in happened (not last activity). Used for step-up on sensitive actions. */
  signedInAt: Date;
}

/** Sensitive actions (issuing invites, changing roles) require a sign-in at most this old. */
export const FRESH_SIGN_IN_MS = 15 * 60 * 1000;

declare module "fastify" {
  interface FastifyRequest {
    user?: SessionUser;
  }
}

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export async function createSession(db: Db, cfg: Config, userId: string, userAgent?: string) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + cfg.sessionTtlMs);
  await db.insert(sessions).values({ tokenHash: sha256(token), userId, userAgent: userAgent?.slice(0, 300), expiresAt });
  return { token, expiresAt };
}

export function setSessionCookie(reply: FastifyReply, cfg: Config, token: string, expiresAt: Date) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cfg.production,
    sameSite: "strict",
    path: "/",
    expires: expiresAt,
  });
}

/** Resolves the cookie to a live session, enforcing absolute expiry, idle timeout, revocation and disabled users. */
export function sessionLoader(db: Db, cfg: Config) {
  return async function loadSession(req: FastifyRequest): Promise<void> {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;
    const [row] = await db
      .select({
        sessionId: sessions.id,
        signedInAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
        expiresAt: sessions.expiresAt,
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        disabled: users.disabled,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt)));
    if (!row || row.disabled) return;
    const now = Date.now();
    if (row.expiresAt.getTime() <= now || now - row.lastSeenAt.getTime() > cfg.sessionIdleMs) return;
    if (now - row.lastSeenAt.getTime() > 60_000) {
      await db.update(sessions).set({ lastSeenAt: new Date(now) }).where(eq(sessions.id, row.sessionId));
    }
    req.user = {
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      role: row.role,
      sessionId: row.sessionId,
      signedInAt: row.signedInAt,
    };
  };
}

/** Step-up guard: the user must have signed in with their passkey recently. Use after requireRole. */
export function requireFreshSignIn(maxAgeMs = FRESH_SIGN_IN_MS) {
  return async function guard(req: FastifyRequest, reply: FastifyReply) {
    if (!req.user) return reply.code(401).send({ error: "Not signed in" });
    if (Date.now() - req.user.signedInAt.getTime() > maxAgeMs) {
      return reply.code(403).send({ error: "Please sign in again to do this", code: "reauth_required" });
    }
  };
}

/** Route guard: require a signed-in user, optionally restricted to certain roles. */
export function requireRole(...allowed: UserRole[]) {
  return async function guard(req: FastifyRequest, reply: FastifyReply) {
    if (!req.user) return reply.code(401).send({ error: "Not signed in" });
    if (allowed.length > 0 && !allowed.includes(req.user.role)) {
      return reply.code(403).send({ error: "Your role is not allowed to do this" });
    }
  };
}

export function actorOf(req: FastifyRequest): string {
  return req.user?.email ?? "anonymous";
}
