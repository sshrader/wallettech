/**
 * A key-management service that creates wallets and (later) signs for them.
 *
 * The contract that matters for security: implementations return ONLY a public address and an
 * opaque reference. Private keys are generated and kept inside the provider's secure hardware and
 * are never returned to, or stored by, this application.
 */
export interface CreatedWallet {
  /** Public Solana address (base58). */
  address: string;
  /** Opaque pointer stored in the database, e.g. "turnkey:<walletId>". Never a key. */
  signerRef: string;
}

export interface SignerStatus {
  provider: string;
  organizationId: string;
  organizationName: string;
  /** The identity this application authenticates as. Should be a restricted, non-root user. */
  username: string;
}

export interface SignerProvider {
  readonly name: string;
  createWallet(label: string): Promise<CreatedWallet>;
  /** Cheap authenticated call used to verify credentials. Creates nothing. */
  status(): Promise<SignerStatus>;
}
