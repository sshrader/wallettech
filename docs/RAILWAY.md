# Deploying on Railway

One Railway **project** per environment (`dev` on devnet, `prod` on mainnet), each with:

| Service | Source | Config file | Public? |
|---|---|---|---|
| `postgres` | Railway Postgres | n/a | No (private network only) |
| `api` | this repo | `apps/api/railway.json` | Yes (webhook + dashboard calls) |
| `worker` | this repo | `apps/worker/railway.json` | No |
| `web` | this repo | `apps/web/railway.json` | Yes, behind Cloudflare Access |

## Setup

1. Create a Railway project and add the Postgres plugin.
2. Add three services from the GitHub repo. Leave **Root Directory** at the repo root (the
   workspaces need the lockfile) and set each service's **Config as Code** path to its
   `apps/<name>/railway.json`. Config-file field names change over time, so confirm against
   Railway's current docs if a deploy ignores them.
3. Set variables per service (see `.env.example`):
   - `DATABASE_URL` = reference to the Postgres service's private URL.
   - `SOLANA_NETWORK` = `devnet` in dev, `mainnet` in prod.
   - `HELIUS_WEBHOOK_SECRET`: long random value, different per environment.
   - `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGIN` on `api`: the **web** service's final domain, e.g.
     `wallettech.example.com` / `https://wallettech.example.com`. Passkeys are bound to this
     domain; changing it later invalidates every passkey, so set your custom domain first.
   - `TRUST_PROXY=true` on `api` so rate limiting sees real client IPs.
   - `BOOTSTRAP_TOKEN` on `api`: long random value, only until the first admin exists.
   - Optional, for one-click wallet generation (`docs/TURNKEY.md`) on `api`: `TURNKEY_ORGANIZATION_ID`,
     `TURNKEY_API_PUBLIC_KEY`, `TURNKEY_API_PRIVATE_KEY` (a secret; use a restricted, non-root key service user).
   - `API_URL` on `web` = the API's **private-network** URL (e.g. `http://api.railway.internal:3001`).
     The browser only talks to the web origin, which proxies `/api/*` to the API.
4. The `api` service runs `npm run db:migrate` as a pre-deploy command.
5. In Helius, point the webhook at `https://<api-domain>/webhooks/helius` and set its auth
   header to the same value as `HELIUS_WEBHOOK_SECRET`. This is the only path that must be
   reachable on the API's public domain; consider blocking everything else there at the edge.
6. Open `https://<web-domain>/bootstrap`, create the first admin passkey, register a second
   passkey on a different device, then **delete `BOOTSTRAP_TOKEN`** and redeploy.

## Hardening checklist

- [ ] Hardware-key MFA on the Railway and GitHub accounts; minimum team access.
- [ ] Cloudflare (or similar) in front of `web` and `api` with access policies / IP allowlist.
- [ ] Automated Postgres backups on, and a restore tested. Also export the ledger and audit
      log to storage outside Railway on a schedule.
- [ ] Separate secrets per environment. Never reuse the prod token in dev.
- [ ] No private keys, seed phrases or keypair files in any variable, volume, or image.
      Project signing goes through an external signer (Squads / KMS / Turnkey) holding the
      policy limits; Railway holds only a scoped API credential for it.
- [ ] Dependabot or similar, committed lockfile, and review of any new dependency.
- [ ] Ship application logs and the audit table to an external, append-only destination.
- [ ] Check whether your Railway plan offers static outbound IPs if your RPC or signer
      provider supports IP allowlisting.
