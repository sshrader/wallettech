import { isAddress } from "@solana/kit";
import { Turnkey, defaultSolanaAccountAtIndex } from "@turnkey/sdk-server";
import type { CreatedWallet, SignerProvider, SignerStatus } from "./provider.js";

export interface TurnkeySignerConfig {
  organizationId: string;
  apiPublicKey: string;
  apiPrivateKey: string;
  apiBaseUrl: string;
}

/** Reads Turnkey settings from the environment. Returns null when the feature is not configured. */
export function turnkeyConfigFromEnv(env: NodeJS.ProcessEnv = process.env): TurnkeySignerConfig | null {
  const organizationId = env.TURNKEY_ORGANIZATION_ID;
  const apiPublicKey = env.TURNKEY_API_PUBLIC_KEY;
  const apiPrivateKey = env.TURNKEY_API_PRIVATE_KEY;
  if (!organizationId || !apiPublicKey || !apiPrivateKey) return null;
  return { organizationId, apiPublicKey, apiPrivateKey, apiBaseUrl: env.TURNKEY_API_BASE_URL ?? "https://api.turnkey.com" };
}

export class TurnkeySigner implements SignerProvider {
  readonly name = "turnkey";
  private readonly client: ReturnType<Turnkey["apiClient"]>;

  constructor(cfg: TurnkeySignerConfig) {
    const sdk = new Turnkey({
      apiBaseUrl: cfg.apiBaseUrl,
      apiPublicKey: cfg.apiPublicKey,
      apiPrivateKey: cfg.apiPrivateKey,
      defaultOrganizationId: cfg.organizationId,
    });
    this.client = sdk.apiClient();
  }

  /** Creates an Ed25519 wallet inside Turnkey's enclave and returns only its public Solana address. */
  async createWallet(label: string): Promise<CreatedWallet> {
    const res = await this.client.createWallet({
      walletName: label,
      accounts: [defaultSolanaAccountAtIndex(0)],
    });
    const address = res.addresses?.[0];
    if (!res.walletId || !address || !isAddress(address)) {
      throw new Error("Turnkey returned an unexpected response when creating a wallet");
    }
    return { address, signerRef: `turnkey:${res.walletId}` };
  }

  async status(): Promise<SignerStatus> {
    const who = await this.client.getWhoami({});
    return { provider: this.name, organizationId: who.organizationId, organizationName: who.organizationName, username: who.username };
  }
}
