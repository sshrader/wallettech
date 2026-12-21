import { createSolanaRpc, address } from "@solana/kit";
import { eq } from "drizzle-orm";
import { wallets, type Db } from "@wallettech/db";

/**
 * Reads on-chain SOL balances for registered, active wallets on the configured network and stores
 * the observation on the wallet row. Read-only: the worker never signs. A failed read keeps the
 * previous balance and records the error, so stale data is visible rather than silently wrong.
 * Extend this to compare against the funding ledger and cross-check RPC_URL_FALLBACK (roadmap step 2).
 */
export async function reconcileBalances(db: Db) {
  const url = process.env.RPC_URL_PRIMARY;
  if (!url) return;
  const rpc = createSolanaRpc(url);
  const network = process.env.SOLANA_NETWORK === "mainnet" ? "mainnet" : "devnet";

  const active = await db.select().from(wallets).where(eq(wallets.active, true));
  for (const w of active.filter((x) => x.network === network)) {
    try {
      const { value } = await rpc.getBalance(address(w.address)).send();
      await db
        .update(wallets)
        .set({ balanceLamports: Number(value), balanceCheckedAt: new Date(), balanceError: null })
        .where(eq(wallets.id, w.id));
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      console.error(`balance check failed for ${w.label}: ${message}`);
      await db.update(wallets).set({ balanceError: message }).where(eq(wallets.id, w.id));
    }
  }
}
