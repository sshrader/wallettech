import { createSolanaRpc, address } from "@solana/kit";
import { eq } from "drizzle-orm";
import { wallets, type Db } from "@wallettech/db";

/**
 * Reads on-chain SOL balances for registered, active wallets on the configured network.
 * Read-only: the worker never signs. Extend this to compare against the funding ledger and
 * cross-check against RPC_URL_FALLBACK (roadmap step 2).
 */
export async function reconcileBalances(db: Db) {
  const url = process.env.RPC_URL_PRIMARY;
  if (!url) return;
  const rpc = createSolanaRpc(url);
  const network = process.env.SOLANA_NETWORK === "mainnet" ? "mainnet" : "devnet";

  const active = await db.select().from(wallets).where(eq(wallets.active, true));
  for (const w of active.filter((x) => x.network === network)) {
    const { value } = await rpc.getBalance(address(w.address)).send();
    console.log(`${w.label} ${w.address} balance=${value} lamports`);
  }
}
