import type { FastifyInstance } from "fastify";
import { inArray } from "drizzle-orm";
import { transactions, wallets, type Db } from "@wallettech/db";
import { safeEqual } from "../auth.js";

/**
 * Helius enhanced-transaction webhook receiver.
 * Configure the webhook's authHeader to equal HELIUS_WEBHOOK_SECRET.
 * Only transactions touching REGISTERED wallets are stored. Everything else is dropped.
 */
export async function registerWebhookRoutes(app: FastifyInstance, db: Db) {
  app.post("/webhooks/helius", async (req, reply) => {
    const secret = process.env.HELIUS_WEBHOOK_SECRET;
    const provided = String(req.headers.authorization ?? "");
    if (!secret || !safeEqual(provided, secret)) return reply.code(401).send({ error: "Unauthorized" });

    const events = Array.isArray(req.body) ? (req.body as Array<Record<string, any>>) : [];
    if (events.length === 0) return { stored: 0 };

    const addresses = new Set<string>();
    for (const e of events) {
      for (const a of e.accountData ?? []) if (typeof a?.account === "string") addresses.add(a.account);
    }
    const known = addresses.size
      ? await db.select({ id: wallets.id, address: wallets.address }).from(wallets).where(inArray(wallets.address, [...addresses]))
      : [];
    const byAddress = new Map(known.map((w) => [w.address, w.id]));

    let stored = 0;
    for (const e of events) {
      if (typeof e.signature !== "string") continue;
      const touched = (e.accountData ?? []).map((a: any) => a?.account).filter((a: string) => byAddress.has(a));
      if (touched.length === 0) continue;
      // Related-party: every account with a native balance change is one of ours.
      const movers = (e.accountData ?? []).filter((a: any) => a?.nativeBalanceChange);
      const relatedParty = movers.length > 0 && movers.every((a: any) => byAddress.has(a.account));
      await db
        .insert(transactions)
        .values({
          signature: e.signature,
          walletId: byAddress.get(touched[0]) ?? null,
          slot: typeof e.slot === "number" ? BigInt(e.slot) : null,
          blockTime: typeof e.timestamp === "number" ? new Date(e.timestamp * 1000) : null,
          success: e.transactionError == null,
          kind: typeof e.type === "string" ? e.type.toLowerCase() : "unknown",
          relatedParty,
          raw: e,
        })
        .onConflictDoNothing();
      stored++;
    }
    return { stored };
  });
}
