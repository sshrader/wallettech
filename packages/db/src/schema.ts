import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  NETWORKS,
  PROJECT_STATUSES,
  RISK_STATUSES,
  SIGNER_KINDS,
  USER_ROLES,
  WALLET_ROLES,
} from "@wallettech/shared";

/*
 * SECURITY: No table in this schema stores private keys, seed phrases or keypair files.
 * `wallets.signer_ref` is an opaque pointer (Squads vault address, KMS key id, device label).
 */

export const walletRole = pgEnum("wallet_role", WALLET_ROLES);
export const projectStatus = pgEnum("project_status", PROJECT_STATUSES);
export const riskStatus = pgEnum("risk_status", RISK_STATUSES);
export const network = pgEnum("network", NETWORKS);
export const signerKind = pgEnum("signer_kind", SIGNER_KINDS);
export const approvalStatus = pgEnum("approval_status", ["pending", "approved", "rejected", "expired"]);
export const reconciliationStatus = pgEnum("reconciliation_status", [
  "pending",
  "matched",
  "mismatch",
  "manual_review",
]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(), // e.g. "p01"
  name: text("name").notNull(),
  status: projectStatus("status").notNull().default("draft"),
  riskStatus: riskStatus("risk_status").notNull().default("clear"),
  network: network("network").notNull().default("devnet"),
  notes: text("notes"),
  createdAt: createdAt(),
});

export const wallets = pgTable(
  "wallets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Null for the two treasury wallets. */
    projectId: uuid("project_id").references(() => projects.id),
    address: text("address").notNull().unique(),
    label: text("label").notNull().unique(), // e.g. P01-DEV, TREASURY-OPS
    role: walletRole("role").notNull(),
    network: network("network").notNull(),
    signerKind: signerKind("signer_kind").notNull(),
    /** Opaque reference to the signing mechanism. Never a key. */
    signerRef: text("signer_ref"),
    active: boolean("active").notNull().default(true),
    /** Last observed on-chain SOL balance (lamports). Observation only; the chain is the source of truth. */
    balanceLamports: bigint("balance_lamports", { mode: "number" }),
    balanceCheckedAt: timestamp("balance_checked_at", { withTimezone: true }),
    /** Set when the last balance check failed; the previous balance is kept so it is visibly stale. */
    balanceError: text("balance_error"),
    createdAt: createdAt(),
  },
  (t) => [
    // At most one wallet per role per project.
    uniqueIndex("wallets_project_role_uq").on(t.projectId, t.role),
    index("wallets_project_idx").on(t.projectId),
  ],
);

export const walletOwners = pgTable("wallet_owners", {
  id: uuid("id").primaryKey().defaultRandom(),
  walletId: uuid("wallet_id").notNull().references(() => wallets.id),
  ownerName: text("owner_name").notNull(),
  controlType: text("control_type").notNull(), // e.g. "sole", "multisig-member", "custodian"
  notes: text("notes"),
  createdAt: createdAt(),
});

export const projectBudgets = pgTable("project_budgets", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  tokenMint: text("token_mint").notNull().default("SOL"),
  /** Base units (lamports for SOL). */
  maxAmount: bigint("max_amount", { mode: "bigint" }).notNull(),
  reserveAmount: bigint("reserve_amount", { mode: "bigint" }).notNull().default(sql`0`),
  approvalId: uuid("approval_id"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const approvals = pgTable("approvals", {
  id: uuid("id").primaryKey().defaultRandom(),
  subjectType: text("subject_type").notNull(), // "funding_transaction" | "project_budget" | ...
  subjectId: uuid("subject_id").notNull(),
  requestedBy: text("requested_by").notNull(),
  approver: text("approver"),
  status: approvalStatus("status").notNull().default("pending"),
  reason: text("reason"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const fundingTransactions = pgTable(
  "funding_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").references(() => projects.id),
    fromWalletId: uuid("from_wallet_id").notNull().references(() => wallets.id),
    toWalletId: uuid("to_wallet_id").notNull().references(() => wallets.id),
    tokenMint: text("token_mint").notNull().default("SOL"),
    amount: bigint("amount", { mode: "bigint" }).notNull(),
    purpose: text("purpose").notNull(),
    approvalId: uuid("approval_id").references(() => approvals.id),
    budgetBefore: bigint("budget_before", { mode: "bigint" }),
    budgetAfter: bigint("budget_after", { mode: "bigint" }),
    /** Set once the signed transaction is observed on-chain. */
    signature: text("signature").unique(),
    reconciliation: reconciliationStatus("reconciliation").notNull().default("pending"),
    createdAt: createdAt(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  },
  (t) => [index("funding_project_idx").on(t.projectId)],
);

/** Observed on-chain activity for registered wallets (populated by the worker / webhook). */
export const transactions = pgTable(
  "transactions",
  {
    signature: text("signature").primaryKey(),
    walletId: uuid("wallet_id").references(() => wallets.id),
    slot: bigint("slot", { mode: "bigint" }),
    blockTime: timestamp("block_time", { withTimezone: true }),
    success: boolean("success"),
    kind: text("kind"), // "transfer" | "swap" | "authority_change" | "unknown"
    /** True when every counterparty is a registered wallet of ours (related-party). */
    relatedParty: boolean("related_party").notNull().default(false),
    raw: jsonb("raw"),
    createdAt: createdAt(),
  },
  (t) => [index("tx_wallet_idx").on(t.walletId)],
);

export const riskEvents = pgTable("risk_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").references(() => projects.id),
  walletId: uuid("wallet_id").references(() => wallets.id),
  source: text("source").notNull(), // screening provider or internal rule name
  severity: integer("severity").notNull().default(1), // 1 info .. 5 critical
  status: riskStatus("status").notNull().default("review"),
  exposure: text("exposure"), // "direct" | "indirect" | "mistaken" | "confirmed"
  details: jsonb("details"),
  resolution: text("resolution"),
  createdAt: createdAt(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
});

export const platformAccounts = pgTable("platform_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  platform: text("platform").notNull(), // launchpad name
  rulesUrl: text("rules_url"),
  /** Whether the platform's terms allow the project's own wallets to trade the project's token. */
  relatedPartyTradingAllowed: boolean("related_party_trading_allowed"),
  complianceNotes: text("compliance_notes"),
  rulesReviewedAt: timestamp("rules_reviewed_at", { withTimezone: true }),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Authentication: passkeys (WebAuthn), role-based users, cookie sessions.
// Only public keys are stored. Session tokens are stored hashed.
// ---------------------------------------------------------------------------

export const userRole = pgEnum("user_role", USER_ROLES);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  role: userRole("role").notNull().default("requester"),
  disabled: boolean("disabled").notNull().default(false),
  createdAt: createdAt(),
});

export const passkeyCredentials = pgTable(
  "passkey_credentials",
  {
    /** WebAuthn credential ID, base64url. */
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id),
    /** COSE public key, base64url. */
    publicKey: text("public_key").notNull(),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    transports: jsonb("transports").$type<string[]>(),
    label: text("label"),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [index("passkey_user_idx").on(t.userId)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** SHA-256 of the opaque token held in the browser cookie. */
    tokenHash: text("token_hash").notNull().unique(),
    userId: uuid("user_id").notNull().references(() => users.id),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** Short-lived, single-use WebAuthn challenges. */
export const webauthnChallenges = pgTable("webauthn_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  challenge: text("challenge").notNull(),
  purpose: text("purpose").notNull(), // "register" | "login"
  userId: uuid("user_id").references(() => users.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/** One-time codes that let a user enrol a passkey (first admin bootstrap, new users, lost-device recovery). */
export const invites = pgTable("invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id),
  /** SHA-256 of the code; the code itself is shown once and never stored. */
  codeHash: text("code_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/**
 * Append-only, hash-chained audit trail. Each row's hash covers the previous hash plus
 * this row's content. A database trigger (see migrations) blocks UPDATE and DELETE.
 */
export const auditLogs = pgTable("audit_logs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  subjectType: text("subject_type"),
  subjectId: text("subject_id"),
  details: jsonb("details"),
  prevHash: text("prev_hash"),
  hash: text("hash").notNull(),
  createdAt: createdAt(),
});
