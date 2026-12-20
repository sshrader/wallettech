import Fastify from "fastify";
import { ZodError } from "zod";
import { createDb } from "@wallettech/db";
import { findKeyMaterial } from "@wallettech/shared";
import { requireAdmin } from "./auth.js";
import { registerProjectRoutes } from "./routes/projects.js";
import { registerWalletRoutes } from "./routes/wallets.js";
import { registerWebhookRoutes } from "./routes/webhooks.js";
import { registerAuditRoutes } from "./routes/audit.js";

const { db } = createDb();
const app = Fastify({
  logger: {
    level: "info",
    // Never log credentials or request bodies.
    redact: ["req.headers.authorization", "req.headers.cookie", "req.body"],
  },
  bodyLimit: 256 * 1024,
});

// Backstop: reject any request body that looks like private key material.
app.addHook("preValidation", async (req, reply) => {
  const hit = req.body ? findKeyMaterial(req.body) : null;
  if (hit) {
    req.log.error({ path: hit }, "request rejected: body looks like key material");
    return reply.code(400).send({ error: "Request looks like it contains key material. Never send keys to this service." });
  }
});

app.setErrorHandler((err, req, reply) => {
  if (err instanceof ZodError) {
    return reply.code(400).send({ error: "Invalid request", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
  }
  const status = (err as { statusCode?: number }).statusCode ?? 500;
  if (status >= 500) req.log.error({ err }, "unhandled error");
  return reply.code(status).send({ error: status >= 500 ? "Internal error" : (err as Error).message });
});

app.get("/health", async () => ({ ok: true }));

// Webhooks use their own shared-secret check; everything else needs the admin token.
await app.register(async (scope) => registerWebhookRoutes(scope, db));
await app.register(async (scope) => {
  scope.addHook("onRequest", requireAdmin);
  registerProjectRoutes(scope, db);
  registerWalletRoutes(scope, db);
  registerAuditRoutes(scope, db);
});

const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: "0.0.0.0" });
