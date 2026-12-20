# Wallettech

Private, self-custodied wallet-management system for operating multiple Solana projects:
a wallet registry, an approval-gated funding ledger, on-chain activity indexing, risk
monitoring, and a tamper-evident audit log.

> **Design rule:** this application can *observe* and *propose*. It must never be able to
> move significant funds on its own authority. Treasury keys live on hardware wallets or in
> Squads. If the whole hosting account were compromised, the worst case should be bad data
> or spam proposals, not drained treasuries.

## Layout

```
apps/
  api/      Fastify API: registry, audit, Helius webhook receiver
  worker/   Background jobs: balance reconciliation, audit-chain verification
  web/      Next.js dashboard (scaffold)
packages/
  db/       Drizzle schema, migrations, hash-chained audit log
  shared/   Constants, allocation policy, key-material guard
docs/       Threat model, roadmap, Railway deployment
```

## Local development

```bash
cp .env.example .env          # devnet defaults; never put keys in here
npm install
npm run db:up                 # Postgres via docker compose
npm run db:migrate
npm run dev:api               # http://localhost:3001
npm run dev:worker
npm run dev:web               # http://localhost:3000
npm run typecheck && npm test
```

Try it:

```bash
TOKEN=$(grep ADMIN_API_TOKEN .env | cut -d= -f2)
curl -s -X POST localhost:3001/projects -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"slug":"p01","name":"Pilot 1"}'
```

## Security properties built in

- **No key storage.** The schema holds public addresses and an opaque `signer_ref` only.
- **Key-material guard.** The API rejects any request body that looks like a secret key,
  keypair array, or seed phrase, and request bodies and auth headers are redacted from logs.
- **Append-only audit log.** Hash-chained rows, with database triggers blocking
  UPDATE/DELETE/TRUNCATE. The worker verifies the chain every 5 minutes.
- **Related-party tagging.** Transactions whose every moving account is a registered wallet
  are flagged `related_party` so own-wallet activity is always labelled, never disguised.
- **Policy checks.** `checkAllocation()` enforces budgets, restricted/archived states, and
  second-approver rules. These are app-level controls; back them with on-chain limits.

## Known gaps (see docs/ROADMAP.md)

- Auth is a single static admin token. Replace with passkeys + MFA and per-user roles before
  any real use.
- No signing flow yet. Funding proposals, simulation, and hardware/Squads approval are Step 3.
- Migrations have not been exercised against a live Postgres in CI yet.

## Deploying

See [docs/RAILWAY.md](docs/RAILWAY.md).
