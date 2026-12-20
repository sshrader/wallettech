export const WALLET_ROLES = [
  "treasury_main",
  "treasury_ops",
  "dev",
  "ops",
  "trade",
  "test",
] as const;
export type WalletRole = (typeof WALLET_ROLES)[number];

/** Roles that belong to a project (treasuries are not project-scoped). */
export const PROJECT_WALLET_ROLES = ["dev", "ops", "trade", "test"] as const;

export const PROJECT_STATUSES = ["draft", "active", "restricted", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const RISK_STATUSES = ["clear", "review", "restricted"] as const;
export type RiskStatus = (typeof RISK_STATUSES)[number];

export const NETWORKS = ["mainnet", "devnet"] as const;
export type Network = (typeof NETWORKS)[number];

/**
 * How a wallet signs. The database stores only this kind plus an opaque reference
 * (e.g. a Squads vault address or a KMS key id), never key material.
 */
export const SIGNER_KINDS = ["hardware", "squads", "kms", "external"] as const;
export type SignerKind = (typeof SIGNER_KINDS)[number];

/** requester: proposes funding; approver: approves it (never their own); admin: manages users/registry. */
export const USER_ROLES = ["requester", "approver", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const MAX_PROJECTS = 25;
export const MAX_PROJECT_WALLETS = 4;

/** Native SOL pseudo-mint used in ledger rows. */
export const NATIVE_SOL_MINT = "SOL";
