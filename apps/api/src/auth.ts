import { timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Placeholder auth: a single static bearer token.
 * TODO (roadmap step 1): replace with passkeys + MFA, per-user roles, and approver separation.
 */
export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  const expected = process.env.ADMIN_API_TOKEN;
  if (!expected || expected.length < 24) {
    return reply.code(500).send({ error: "ADMIN_API_TOKEN is not configured (min 24 chars)" });
  }
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!safeEqual(token, expected)) return reply.code(401).send({ error: "Unauthorized" });
  (req as FastifyRequest & { actor: string }).actor = "admin";
}

export function actorOf(req: FastifyRequest): string {
  return (req as FastifyRequest & { actor?: string }).actor ?? "unknown";
}
