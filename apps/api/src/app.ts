import Fastify from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { ZodError } from "zod";
import type { Db } from "@wallettech/db";
import { findKeyMaterial } from "@wallettech/shared";
import { sessionLoader } from "./auth.js";
import type { Config } from "./config.js";
import { registerAuditRoutes } from "./routes/audit.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerOverviewRoutes } from "./routes/overview.js";
import { registerProjectRoutes } from "./routes/projects.js";
import { registerSignerRoutes } from "./routes/signer.js";
import type { SignerProvider } from "./signer/provider.js";
import { registerUserRoutes } from "./routes/users.js";
import { registerWalletRoutes } from "./routes/wallets.js";
import { registerWebhookRoutes } from "./routes/webhooks.js";

export async function buildApp(db: Db, cfg: Config, opts: { logger?: boolean; signer?: SignerProvider } = {}) {
  const app = Fastify({
    logger: opts.logger === false ? false : {
      level: "info",
      // Never log credentials, cookies or request bodies.
      redact: ["req.headers.authorization", "req.headers.cookie", "res.headers[\"set-cookie\"]", "req.body"],
    },
    bodyLimit: 256 * 1024,
    // Behind Railway's proxy the real client IP is in X-Forwarded-For. Only enable where a trusted proxy exists.
    trustProxy: process.env.TRUST_PROXY === "true",
  });

  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 300, timeWindow: "1 minute" });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: "Invalid request", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    }
    // Postgres unique violation (drizzle wraps the driver error in `cause`).
    const pgCode = (err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code;
    if (pgCode === "23505") return reply.code(409).send({ error: "Already exists" });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) req.log.error({ err }, "unhandled error");
    return reply.code(status).send({ error: status >= 500 ? "Internal error" : (err as Error).message });
  });

  const loadSession = sessionLoader(db, cfg);
  app.addHook("onRequest", async (req, reply) => {
    const isWebhook = req.url.startsWith("/webhooks/");
    // CSRF defence in depth (cookies are also SameSite=Strict): state-changing requests must come from our own origin.
    if (!isWebhook && !["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.origin !== cfg.origin) {
      return reply.code(403).send({ error: "Bad origin" });
    }
    if (!isWebhook) await loadSession(req);
  });

  // Backstop: reject any request body that looks like private key material.
  app.addHook("preValidation", async (req, reply) => {
    const hit = req.body ? findKeyMaterial(req.body) : null;
    if (hit) {
      req.log.error({ path: hit }, "request rejected: body looks like key material");
      return reply.code(400).send({ error: "Request looks like it contains key material. Never send keys to this service." });
    }
  });

  app.get("/health", { config: { rateLimit: false } }, async () => ({ ok: true }));

  registerWebhookRoutes(app, db, cfg.webhookSecret);
  registerAuthRoutes(app, db, cfg);
  registerUserRoutes(app, db, cfg);
  registerOverviewRoutes(app, db);
  registerProjectRoutes(app, db);
  registerWalletRoutes(app, db);
  registerSignerRoutes(app, db, opts.signer);
  registerAuditRoutes(app, db);
  return app;
}
