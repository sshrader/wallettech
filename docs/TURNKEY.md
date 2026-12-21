# Key service setup (Turnkey)

Project wallets (`dev`, `ops`, `trade`, `test`) are created inside Turnkey. Turnkey generates each
Ed25519 key inside a secure enclave and returns only the **public address**. This app stores that
address plus an opaque reference (`turnkey:<walletId>`) and never sees a private key.

Treasury wallets are deliberately **not** created this way. They stay on a hardware wallet or Squads.

## What this app can and cannot do with it

| | |
|---|---|
| Can | Create wallets, check that its credentials work |
| Cannot (by design, enforced by Turnkey policy) | Export keys, change policies, sign anything outside the policies you write |
| Not built yet | Signing and sending transactions from these wallets. Wallets generated now can receive devnet funds, but the app cannot spend from them yet |

## 1. Create the organization

1. Sign up at <https://app.turnkey.com> and create an organization.
2. Add **two human root users**, each with their own passkey or security key. Root users can change
   policies and export keys, so treat them like your treasury signers. **Root quorum bypasses
   policies**, so the application must never authenticate as a root user.

## 2. Create a restricted user for this app

1. Create an **API-only, non-root user**, e.g. `wallettech-backend`, and generate an API key pair
   for it. Save the private key straight into Railway (step 4). Do not paste it into chat, a
   document, or the repository.
2. By default a non-root user can do nothing. Add policies for only what the app needs.

## 3. Policies

Start with just wallet creation. Add signing policies later, when the funding flow exists.

```json
{
  "policyName": "Backend may create wallets",
  "effect": "EFFECT_ALLOW",
  "consensus": "approvers.any(user, user.id == '<BACKEND_USER_ID>')",
  "condition": "activity.resource == 'WALLET' && activity.action == 'CREATE'"
}
```

When signing is added, the pattern from Turnkey's Solana examples is one policy per wallet that
limits **which wallet**, **which program**, **which recipient**, and **how much**:

```json
{
  "policyName": "Allow bounded SOL transfers to allowlisted recipient",
  "effect": "EFFECT_ALLOW",
  "consensus": "approvers.any(user, user.id == '<BACKEND_USER_ID>')",
  "condition": "wallet.id == '<WALLET_ID>' && solana.tx.program_keys.all(p, p == '11111111111111111111111111111111') && solana.tx.transfers.count() == 1 && solana.tx.transfers.all(t, t.to == '<RECIPIENT_ADDRESS>' && t.amount > 0 && t.amount <= <MAX_LAMPORTS>)"
}
```

Notes from Turnkey's docs:
- That example is for **V1** transactions. Legacy/V0 transactions need their own version-scoped policy
  (V1 resource limits and priority-fee caps are checked separately).
- **Test policies while authenticated as the non-root user.** A root user can pass a check the
  backend would fail.
- Verify the exact syntax in the Turnkey dashboard's policy editor before relying on any policy.
  The examples above are templates, not a substitute for testing a denied request.

Never create a policy that allows the backend user to **export** wallets or **edit policies**.

## 4. Configure the API service

Set these variables on the `api` service in Railway:

| Variable | Value |
|---|---|
| `TURNKEY_ORGANIZATION_ID` | your organization ID |
| `TURNKEY_API_PUBLIC_KEY` | public half of the backend user's API key |
| `TURNKEY_API_PRIVATE_KEY` | private half of that API key (a secret; scoped by the policies above) |
| `TURNKEY_API_BASE_URL` | optional, defaults to `https://api.turnkey.com` |

Redeploy `api`. In the API logs you should see `key service: turnkey configured`.

## 5. Verify

Open **Wallets**. The banner should say *Key service connected* and show the user it is acting as.
That name must be your restricted backend user, not a root user. If it shows a root user, stop and
fix the credentials before generating anything.

Then click **Generate missing wallets** on a **devnet** project. It creates the four wallets
one at a time and registers their addresses. If it stops part-way, run it again: it resumes.

## Limits and costs (checked December 2026, confirm on Turnkey's pricing page)

- Signatures are billed: 25 free per month, then $0.10 each on Pay as You Go ($0.05 on Pro at $99/month).
- Free wallets: Pay as You Go includes up to 1,000. Some third-party pages list a 100-wallet cap on the
  free plan. A full fleet of 25 projects x 4 wallets is exactly 100, so confirm your plan's cap.
- API rate limits are about 1 request/second on Free and Pay as You Go, so generation is sequential.

## Risks to keep in mind

- **Vendor dependency.** If Turnkey is unreachable you cannot sign with these wallets. That is one
  reason treasury funds stay on hardware or Squads.
- **Blast radius of a leaked API key** equals what your policies allow. Keep them narrow, rotate the
  key if it may have leaked, and revoke the user in Turnkey's dashboard.
- **Recovery.** Decide and document how root users could export or migrate wallets if you ever leave
  Turnkey, and test that on devnet.
