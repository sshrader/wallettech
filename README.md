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

### First sign-in

1. Set `BOOTSTRAP_TOKEN` in `.env` to a long random value and restart the API.
2. Open <http://localhost:3000/bootstrap>, enter your email, name and the token, then create a
   passkey (a PIN or biometric is required). `localhost` is a valid WebAuthn origin for dev.
3. Remove `BOOTSTRAP_TOKEN` from the environment. The bootstrap endpoint also refuses to run
   once any passkey exists.
4. Create more users from the API (`POST /users`, admin only). Each gets a one-time invite
   code, shown once, valid 24h, that they redeem at `/register`.

### Tests

API integration tests run against a real Postgres and **truncate auth tables**, so they refuse
to run unless the database name ends in `_test`:

```bash
createdb wallettech_test   # or: docker compose exec postgres createdb -U wallettech wallettech_test
export DATABASE_URL=postgres://wallettech:wallettech@localhost:5432/wallettech_test
npm run db:migrate && npm test
```

They use a software passkey authenticator, so the real WebAuthn verification code runs end to
end without a browser.

## Security properties built in

- **Passkey-only sign-in.** WebAuthn with required user verification (PIN/biometric) and
  discoverable credentials. No passwords exist. Sign-in counters detect cloned authenticators.
- **Roles and separation of duties.** `requester`, `approver`, `admin`. Admins cannot change
  their own role or disable themselves, and `canApprove()` forbids self-approval.
- **Sessions.** Opaque random tokens stored hashed, `HttpOnly` + `SameSite=Strict` cookie,
  12h absolute and 2h idle expiry, revoked on logout or when a user is disabled.
- **Step-up for sensitive actions.** Issuing invites, creating users, changing roles, and adding
  or removing passkeys require a passkey sign-in within the last 15 minutes.
- **CSRF and abuse controls.** State-changing requests must carry our own `Origin`; auth
  endpoints are rate limited; failed sign-ins are written to the audit log.
- **Keys live in a key service, not here.** Project wallets can be generated through Turnkey (keys are
  created inside its enclaves; this app only receives public addresses). See [docs/TURNKEY.md](docs/TURNKEY.md).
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

- Lost-admin recovery: if the only admin loses every passkey there is no in-app recovery.
  Add a second passkey on the Security page, and keep a documented break-glass procedure
  (direct database access) in the threat model.
- Wallet generation exists, but signing does not yet: the app cannot spend from generated wallets.
- No signing flow yet. Funding proposals, simulation, and hardware/Squads approval are Step 3.
- The dashboard shows the registry, users, audit log and security settings. There are no
  balances, budgets or funding screens yet (next phase).
- Passkey flows are tested with a software authenticator, not yet by hand in a real browser
  with a hardware key. Do that once on a dev deployment.

## Deploying

See [docs/RAILWAY.md](docs/RAILWAY.md).
