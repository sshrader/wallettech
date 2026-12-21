# Roadmap

Status: **Step 2 mostly done**: registry, audit log, passkey auth, dashboard views, webhook ingest. Balances and reconciliation remain.

## Step 0: Decisions (before real funds)
- [ ] Choose signer model (Squads vs external policy signer).
- [ ] Complete `docs/THREAT_MODEL.md`.
- [ ] Decide owning entity, tax tracking approach.

## Step 1: Foundation
- [x] Monorepo, Postgres schema, append-only hash-chained audit log
- [x] Passkeys (user verification required), per-user roles (requester / approver / admin)
- [x] Step-up sign-in for sensitive actions; self-service add/remove passkeys

## Step 2: Registry and indexer
- [x] Project and wallet registry API
- [x] Helius webhook receiver with related-party tagging
- [x] Dashboard views: overview, wallets and projects, users, audit log, security
- [ ] Balances on the overview (worker stores them; API serves them)
- [ ] Second RPC provider cross-check; ledger-vs-chain reconciliation

## Step 3: Funding workflow
- [ ] Proposal builder (Solana Kit), simulation, `checkAllocation()` gate
- [ ] Approval flow; signing on hardware wallet / Squads
- [ ] Signature matching and reconciliation status

## Step 4: Project wallet operations
- [x] Key service (Turnkey) wallet generation for project wallets
- [ ] Signing through the key service, bounded by its policies
- [ ] Mint / freeze / upgrade authority register and revocation checklist
- [ ] Platform rules tracking; block self-trading unless explicitly approved and disclosed

## Step 5: Risk and kill switch
- [ ] Screening integration, alert rules, Clear / Review / Restricted workflow
- [ ] Kill switch + incident-response runbook (key rotation, sweep to safe vault)

## Step 6: Reporting
- [ ] Low-balance alerts, expense reports, tax exports
