import { createDb, appendAudit, verifyAuditChain } from "@wallettech/db";
import { reconcileBalances } from "./reconcile.js";

const { db } = createDb();
const INTERVAL_MS = 5 * 60 * 1000;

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

await appendAudit(db, { actor: "worker", action: "worker.start" });
console.log(`worker started (network=${process.env.SOLANA_NETWORK ?? "devnet"})`);
await tick();
setInterval(tick, INTERVAL_MS);
