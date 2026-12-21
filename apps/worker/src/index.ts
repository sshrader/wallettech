import { createDb, appendAudit, verifyAuditChain } from "@wallettech/db";
import { reconcileBalances } from "./reconcile.js";

const { db } = createDb();
const INTERVAL_MS = Number(process.env.WORKER_INTERVAL_MS ?? 60_000);

async function tick() {
  try {
    const broken = await verifyAuditChain(db);
    if (broken !== null) {
      // Tamper evidence: surface loudly. Wire this to a real alert channel in roadmap step 5.
      console.error(`ALERT: audit chain broken at row ${broken}`);
    }
    await reconcileBalances(db);
  } catch (err) {
    console.error("worker tick failed", err);
  }
}

// Wait for the database schema (the api service runs migrations on deploy) instead of crash-looping.
for (let attempt = 1; ; attempt++) {
  try {
    await appendAudit(db, { actor: "worker", action: "worker.start" });
    break;
  } catch (err) {
    console.error(`database not ready (attempt ${attempt}); retrying in 10s`, (err as Error).message);
    await new Promise((r) => setTimeout(r, 10_000));
  }
}
console.log(`worker started (network=${process.env.SOLANA_NETWORK ?? "devnet"})`);
await tick();
setInterval(tick, INTERVAL_MS);
