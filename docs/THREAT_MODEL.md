# Threat model (draft: fill in before handling real funds)

Goal: for each failure below, state the worst-case loss and what limits it.

| # | Scenario | Worst case today | Required control |
|---|---|---|---|
| 1 | API / backend compromised | Spam or malicious proposals, data tampering | Backend holds no treasury key; every transfer needs human approval on a separate signer; audit chain exposes tampering |
| 2 | Railway or GitHub account takeover | Same as #1, plus secret exfiltration | Hardware-key MFA, scoped tokens, no key material in env vars |
| 3 | Signer API credential leaked (project wallets) | Spend up to the signer-side limits | On-chain / signer-side spending limits, destination allowlist, short-lived credentials |
| 4 | Operator laptop compromised | Approver session hijack | Hardware-wallet confirmation with transaction decoding; dedicated signing device |
| 5 | Malicious dependency | Arbitrary code in API/worker | Lockfile, pinned versions, review, minimal dependencies in services touching signing |
| 6 | Helius / RPC outage or lies | Stale or false balances | Fallback provider; reconcile across two sources before trusting |
| 7 | Phishing / malicious transaction shown for approval | Approver signs a drain | Simulate and decode every transaction; allowlist programs and destinations |
| 8 | Insider / second operator | Unilateral spend | Separate requester and approver roles; second approver above threshold |
| 9 | Leaked mint / upgrade authority | Token or program takeover | Authority register, custody on multisig, revocation checklist at project close |
| 10 | Launchpad or screening flags a wallet | Frozen operations, reputational damage | Risk status workflow; pause activity; investigate; never route funds to evade |

## Open questions

- Which signer will project wallets use (Squads vaults, Turnkey, cloud KMS)?
- Who are the approvers, and what is the second-approver threshold?
- What entity owns the wallets, and who handles tax and legal review?
