import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { randomBytes, randomUUID } from "node:crypto";
import { getAddressDecoder } from "@solana/kit";
import { createDb, sessions, verifyAuditChain } from "@wallettech/db";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import type { Config } from "../src/config.js";
import { SoftAuthenticator } from "./soft-authenticator.js";
import type { SignerProvider } from "../src/signer/provider.js";

const url = process.env.DATABASE_URL ?? "";
if (!/\/[^/]*_test$/.test(url)) {
  throw new Error("Refusing to run: DATABASE_URL must point at a database whose name ends in _test (tests truncate auth tables).");
}

const ORIGIN = "https://wallet.test";
const RP_ID = "wallet.test";
const BOOTSTRAP = "bootstrap-secret-0123456789abcdef";
const cfg: Config = {
  production: false,
  rpId: RP_ID,
  origin: ORIGIN,
  rpName: "Wallettech Test",
  bootstrapToken: BOOTSTRAP,
  webhookSecret: "whsec",
  sessionTtlMs: 12 * 3600_000,
  sessionIdleMs: 2 * 3600_000,
  inviteTtlMs: 24 * 3600_000,
  authRateLimitMax: 1000, // high so the suite isn't throttled; the limit itself is tested separately below
};

const { db, pool } = createDb(url);
let app: FastifyInstance;

type Json = Record<string, any>;
async function call(method: "GET" | "POST" | "DELETE", path: string, opts: { body?: unknown; cookie?: string; origin?: string | null } = {}) {
  const headers: Record<string, string> = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.origin !== null && method !== "GET") headers.origin = opts.origin ?? ORIGIN;
  const res = await app.inject({ method, url: path, headers, payload: opts.body as any });
  const setCookie = res.cookies.find((c) => c.name === "wt_session");
  return { status: res.statusCode, json: (res.body ? safeJson(res.body) : {}) as Json, cookie: setCookie?.value ? `wt_session=${setCookie.value}` : undefined };
}
function safeJson(s: string) {
  try { return JSON.parse(s); } catch { return {}; }
}

async function enrol(code: string, device = new SoftAuthenticator(RP_ID, ORIGIN)) {
  const opts = await call("POST", "/auth/register/options", { body: { code } });
  assert.equal(opts.status, 200, JSON.stringify(opts.json));
  const reg = await call("POST", "/auth/register/verify", {
    body: { code, challengeId: opts.json.challengeId, response: device.register(opts.json.options.challenge) },
  });
  return { device, reg };
}

async function loginWith(device: SoftAuthenticator, o: Parameters<SoftAuthenticator["login"]>[1] = {}) {
  const opts = await call("POST", "/auth/login/options", { body: {} });
  assert.equal(opts.status, 200);
  const res = await call("POST", "/auth/login/verify", { body: { challengeId: opts.json.challengeId, response: device.login(opts.json.options.challenge, o) } });
  return { opts, res };
}


/** Stand-in for a key service: returns valid public addresses only, like the real contract. */
class FakeSigner implements SignerProvider {
  readonly name = "fake";
  labels: string[] = [];
  failOnCall: number | null = null;
  async createWallet(label: string) {
    this.labels.push(label);
    if (this.failOnCall === this.labels.length) throw new Error("boom");
    return { address: getAddressDecoder().decode(randomBytes(32)), signerRef: `fake:${randomUUID()}` };
  }
  async status() {
    return { provider: "fake", organizationId: "org-1", organizationName: "Test Org", username: "restricted-bot" };
  }
}

before(async () => {
  // Everything except audit_logs (append-only by design; the hash chain is checked, not reset).
  await db.execute(sql`truncate users, passkey_credentials, sessions, invites, webauthn_challenges, projects, wallets restart identity cascade`);
  app = await buildApp(db, cfg, { logger: false });
  await app.ready();
});
after(async () => {
  await app.close();
  await pool.end();
});

describe("passkey auth and roles", () => {
  let adminCookie = "";
  let adminDevice: SoftAuthenticator;
  let requesterDevice: SoftAuthenticator;
  let requesterCookie = "";
  let requesterId = "";

  test("unauthenticated requests are rejected", async () => {
    assert.equal((await call("GET", "/projects")).status, 401);
    assert.equal((await call("GET", "/auth/me")).status, 401);
    assert.equal((await call("GET", "/audit")).status, 401);
  });

  test("bootstrap needs the right token", async () => {
    const bad = await call("POST", "/auth/bootstrap", { body: { email: "a@x.io", displayName: "A", token: "nope" } });
    assert.equal(bad.status, 401);
  });

  test("first admin: bootstrap -> passkey registration -> signed in", async () => {
    const b = await call("POST", "/auth/bootstrap", { body: { email: "Admin@X.io", displayName: "Admin", token: BOOTSTRAP } });
    assert.equal(b.status, 201);
    const { device, reg } = await enrol(b.json.code);
    assert.equal(reg.status, 201, JSON.stringify(reg.json));
    assert.equal(reg.json.role, "admin");
    assert.equal(reg.json.email, "admin@x.io");
    assert.ok(reg.cookie, "session cookie set");
    adminDevice = device;
    adminCookie = reg.cookie!;
    const me = await call("GET", "/auth/me", { cookie: adminCookie });
    assert.equal(me.status, 200);
    assert.equal(me.json.role, "admin");
  });

  test("bootstrap closes once any passkey exists", async () => {
    const b = await call("POST", "/auth/bootstrap", { body: { email: "x@x.io", displayName: "X", token: BOOTSTRAP } });
    assert.equal(b.status, 409, "bootstrap is closed once a passkey exists");
  });

  test("login with passkey works; replaying the same response fails", async () => {
    const { opts, res } = await loginWith(adminDevice);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.ok(res.cookie);
    const replay = await call("POST", "/auth/login/verify", {
      body: { challengeId: opts.json.challengeId, response: adminDevice.login(opts.json.options.challenge) },
    });
    assert.equal(replay.status, 401, "challenge is single use");
  });

  test("login from the wrong origin or without user verification is rejected", async () => {
    assert.equal((await loginWith(adminDevice, { origin: "https://evil.test" })).res.status, 401);
    assert.equal((await loginWith(adminDevice, { userVerified: false })).res.status, 401);
  });

  test("a stale counter (cloned authenticator) is rejected", async () => {
    adminDevice.counter = 50;
    assert.equal((await loginWith(adminDevice, { counter: 51 })).res.status, 200);
    assert.equal((await loginWith(adminDevice, { counter: 10 })).res.status, 401);
    adminDevice.counter = 51; // the real device is unaffected by the replayed attempt
  });

  test("registering without user verification is rejected", async () => {
    const created = await call("POST", "/users", { cookie: adminCookie, body: { email: "weak@x.io", displayName: "Weak", role: "requester" } });
    assert.equal(created.status, 201);
    const code = created.json.inviteCode;
    const device = new SoftAuthenticator(RP_ID, ORIGIN);
    const opts = await call("POST", "/auth/register/options", { body: { code } });
    const reg = await call("POST", "/auth/register/verify", {
      body: { code, challengeId: opts.json.challengeId, response: device.register(opts.json.options.challenge, { userVerified: false }) },
    });
    assert.equal(reg.status, 400);
  });

  test("admin invites a requester who can enrol, then read but not write", async () => {
    const created = await call("POST", "/users", { cookie: adminCookie, body: { email: "req@x.io", displayName: "Req", role: "requester" } });
    assert.equal(created.status, 201);
    requesterId = created.json.id;
    const { device, reg } = await enrol(created.json.inviteCode);
    assert.equal(reg.status, 201);
    requesterDevice = device;
    requesterCookie = reg.cookie!;

    const reuse = await call("POST", "/auth/register/options", { body: { code: created.json.inviteCode } });
    assert.equal(reuse.status, 400, "used invite is dead");

    assert.equal((await call("GET", "/projects", { cookie: requesterCookie })).status, 200);
    assert.equal((await call("POST", "/projects", { cookie: requesterCookie, body: { slug: "p01", name: "x" } })).status, 403);
    assert.equal((await call("GET", "/users", { cookie: requesterCookie })).status, 403);
    assert.equal((await call("GET", "/audit", { cookie: requesterCookie })).status, 403);
  });

  test("admin can create projects and wallets; audit shows the acting user", async () => {
    const p = await call("POST", "/projects", { cookie: adminCookie, body: { slug: "p01", name: "Pilot" } });
    assert.equal(p.status, 201, JSON.stringify(p.json));
    const audit = await call("GET", "/audit", { cookie: adminCookie });
    assert.ok(audit.json.some((r: Json) => r.action === "project.create" && r.actor === "admin@x.io"));
    const dup = await call("POST", "/projects", { cookie: adminCookie, body: { slug: "p01", name: "Again" } });
    assert.equal(dup.status, 409, "duplicate slug is a conflict, not a server error");
  });

  test("state-changing requests need our own Origin (CSRF defence)", async () => {
    assert.equal((await call("POST", "/projects", { cookie: adminCookie, origin: null, body: { slug: "p02", name: "x" } })).status, 403);
    assert.equal((await call("POST", "/projects", { cookie: adminCookie, origin: "https://evil.test", body: { slug: "p02", name: "x" } })).status, 403);
  });

  test("admins cannot change their own role or disable themselves", async () => {
    const me = (await call("GET", "/auth/me", { cookie: adminCookie })).json;
    assert.equal((await call("POST", `/users/${me.id}/role`, { cookie: adminCookie, body: { role: "requester" } })).status, 409);
    assert.equal((await call("POST", `/users/${me.id}/disable`, { cookie: adminCookie, body: {} })).status, 409);
  });

  test("idle sessions expire", async () => {
    await db.execute(sql`update sessions set last_seen_at = now() - interval '3 hours' where user_id = ${requesterId}`);
    assert.equal((await call("GET", "/auth/me", { cookie: requesterCookie })).status, 401);
  });

  test("disabling a user revokes sessions and blocks login", async () => {
    const fresh = (await loginWith(requesterDevice)).res;
    assert.equal(fresh.status, 200);
    assert.equal((await call("GET", "/auth/me", { cookie: fresh.cookie })).status, 200);
    assert.equal((await call("POST", `/users/${requesterId}/disable`, { cookie: adminCookie, body: {} })).status, 200);
    assert.equal((await call("GET", "/auth/me", { cookie: fresh.cookie })).status, 401);
    assert.equal((await loginWith(requesterDevice)).res.status, 401);
    assert.equal((await call("POST", `/users/${requesterId}/enable`, { cookie: adminCookie, body: {} })).status, 200);
    assert.equal((await loginWith(requesterDevice)).res.status, 200);
  });

  test("logout revokes the session server-side", async () => {
    const s = (await loginWith(adminDevice)).res;
    assert.equal(s.status, 200, "login must succeed for this test to mean anything");
    assert.ok(s.cookie);
    assert.equal((await call("GET", "/auth/me", { cookie: s.cookie })).status, 200, "session works before logout");
    assert.equal((await call("POST", "/auth/logout", { cookie: s.cookie, body: {} })).status, 200);
    assert.equal((await call("GET", "/auth/me", { cookie: s.cookie })).status, 401);
    const rows = await db.select().from(sessions);
    assert.ok(rows.every((r) => r.tokenHash.length === 64), "only hashed tokens stored");
  });

  test("webhook uses its own secret and no session", async () => {
    assert.equal((await call("POST", "/webhooks/helius", { origin: null, body: [] })).status, 401);
    const ok = await app.inject({ method: "POST", url: "/webhooks/helius", headers: { authorization: "whsec" }, payload: [] });
    assert.equal(ok.statusCode, 200);
  });

  test("overview is available to any signed-in user", async () => {
    const o = await call("GET", "/overview", { cookie: adminCookie });
    assert.equal(o.status, 200);
    assert.equal(o.json.projects.total, 1);
    assert.equal(o.json.treasury.main, null);
    assert.equal((await call("GET", "/overview")).status, 401);
  });

  test("passkeys: list, add a second device via self-invite, remove one, never the last", async () => {
    const list1 = await call("GET", "/auth/passkeys", { cookie: adminCookie });
    assert.equal(list1.status, 200);
    assert.equal(list1.json.length, 1);
    const firstId = list1.json[0].id;

    const inv = await call("POST", "/auth/passkeys/invite", { cookie: adminCookie, body: {} });
    assert.equal(inv.status, 200, JSON.stringify(inv.json));
    const second = await enrol(inv.json.inviteCode);
    assert.equal(second.reg.status, 201, JSON.stringify(second.reg.json));

    const list2 = await call("GET", "/auth/passkeys", { cookie: adminCookie });
    assert.equal(list2.json.length, 2);

    // The same authenticator cannot be enrolled twice (excludeCredentials).
    const again = await call("POST", "/users/" + (await call("GET", "/auth/me", { cookie: adminCookie })).json.id + "/invite", { cookie: adminCookie, body: {} });
    const dupOpts = await call("POST", "/auth/register/options", { body: { code: again.json.inviteCode } });
    assert.ok(dupOpts.json.options.excludeCredentials.length >= 2, "existing passkeys are excluded");

    assert.equal((await call("DELETE", `/auth/passkeys/${encodeURIComponent(second.device.credentialId.toString("base64url"))}`, { cookie: adminCookie })).status, 200);
    assert.equal((await call("GET", "/auth/passkeys", { cookie: adminCookie })).json.length, 1);
    assert.equal((await call("DELETE", `/auth/passkeys/${encodeURIComponent(firstId)}`, { cookie: adminCookie })).status, 409, "cannot remove the only passkey");
    const theirs = requesterDevice.credentialId.toString("base64url");
    assert.equal((await call("DELETE", `/auth/passkeys/${encodeURIComponent(theirs)}`, { cookie: adminCookie })).status, 404, "cannot touch another user's passkey");
    assert.equal((await call("GET", "/auth/passkeys")).status, 401);
  });

  test("key service: not configured means generation is off", async () => {
    const st = await call("GET", "/signer/status", { cookie: adminCookie });
    assert.equal(st.status, 200);
    assert.equal(st.json.configured, false);
    const gen = await call("POST", "/projects/p01/wallets/generate", { cookie: adminCookie, body: {} });
    assert.equal(gen.status, 503);
  });

  test("key service: generates a project's wallets, resumes after a failure, never returns keys", async () => {
    // audit_logs is append-only and survives between runs, so only count entries made during this test.
    const startId = ((await call("GET", "/audit", { cookie: adminCookie })).json as Json[])[0]?.id ?? 0;
    const fake = new FakeSigner();
    const withSigner = await buildApp(db, cfg, { logger: false, signer: fake });
    await withSigner.ready();
    const go = async (method: "GET" | "POST", url: string, cookie: string | undefined, payload?: unknown) => {
      const r = await withSigner.inject({ method, url, headers: { ...(cookie ? { cookie } : {}), ...(method === "POST" ? { origin: ORIGIN } : {}) }, payload: payload as any });
      return { status: r.statusCode, json: safeJson(r.body) as Json };
    };

    // status
    const st = await go("GET", "/signer/status", adminCookie);
    assert.deepEqual([st.json.configured, st.json.provider, st.json.username], [true, "fake", "restricted-bot"]);

    // permissions: non-admins cannot generate
    const reqCookie = (await loginWith(requesterDevice)).res.cookie;
    assert.equal((await go("POST", "/projects/p01/wallets/generate", reqCookie, {})).status, 403);
    assert.equal((await go("POST", "/projects/p01/wallets/generate", undefined, {})).status, 401);
    assert.equal((await go("POST", "/projects/nope/wallets/generate", adminCookie, {})).status, 400);
    assert.equal((await go("POST", "/projects/p09/wallets/generate", adminCookie, {})).status, 404);

    // happy path: all four project roles, in order, labelled and stored as key-service wallets
    const all = await go("POST", "/projects/p01/wallets/generate", adminCookie, {});
    assert.equal(all.status, 201, JSON.stringify(all.json));
    assert.deepEqual(all.json.created.map((c: Json) => c.label), ["P01-DEV", "P01-OPS", "P01-TRADE", "P01-TEST"]);
    const rows = (await call("GET", "/wallets?projectSlug=p01", { cookie: adminCookie })).json as Json[];
    assert.equal(rows.length, 4);
    assert.ok(rows.every((w) => w.signerKind === "kms" && String(w.signerRef).startsWith("fake:") && w.network === "devnet"));
    assert.ok(!JSON.stringify(all.json).match(/secret|private|seed|mnemonic/i), "response carries no key material");

    // idempotent: nothing more to create
    const again = await go("POST", "/projects/p01/wallets/generate", adminCookie, {});
    assert.equal(again.status, 200);
    assert.deepEqual(again.json.created, []);

    // subset, then fill in the rest
    assert.equal((await call("POST", "/projects", { cookie: adminCookie, body: { slug: "p02", name: "Second" } })).status, 201);
    const part = await go("POST", "/projects/p02/wallets/generate", adminCookie, { roles: ["dev", "trade"] });
    assert.deepEqual(part.json.created.map((c: Json) => c.role), ["dev", "trade"]);
    const rest = await go("POST", "/projects/p02/wallets/generate", adminCookie, {});
    assert.deepEqual(rest.json.created.map((c: Json) => c.role), ["ops", "test"]);

    // failure part-way: what was created is kept, and a re-run resumes
    assert.equal((await call("POST", "/projects", { cookie: adminCookie, body: { slug: "p03", name: "Third" } })).status, 201);
    fake.labels = [];
    fake.failOnCall = 3;
    const broken = await go("POST", "/projects/p03/wallets/generate", adminCookie, {});
    assert.equal(broken.status, 502);
    assert.equal(broken.json.created.length, 2);
    assert.equal(((await call("GET", "/wallets?projectSlug=p03", { cookie: adminCookie })).json as Json[]).length, 2);
    fake.failOnCall = null;
    const resumed = await go("POST", "/projects/p03/wallets/generate", adminCookie, {});
    assert.deepEqual(resumed.json.created.map((c: Json) => c.role), ["trade", "test"]);

    // audit trail records who generated what, without secrets
    const audit = (await call("GET", "/audit", { cookie: adminCookie })).json as Json[];
    const gens = audit.filter((a) => a.action === "wallet.generate" && a.id > startId);
    assert.equal(gens.length, 4 + 4 + 4);
    assert.ok(gens.every((a) => a.actor === "admin@x.io"));
    await withSigner.close();
  });

  test("sensitive actions need a recent passkey sign-in (step-up)", async () => {
    await db.execute(sql`update sessions set created_at = now() - interval '20 minutes' where user_id = (select id from users where email = 'admin@x.io')`);
    const user = { email: "later@x.io", displayName: "Later", role: "requester" };
    for (const r of [
      await call("POST", "/users", { cookie: adminCookie, body: user }),
      await call("POST", "/auth/passkeys/invite", { cookie: adminCookie, body: {} }),
    ]) {
      assert.equal(r.status, 403);
      assert.equal(r.json.code, "reauth_required");
    }
    assert.equal((await call("GET", "/users", { cookie: adminCookie })).status, 200, "reads still work on an older session");

    const fresh = (await loginWith(adminDevice)).res;
    assert.equal(fresh.status, 200);
    assert.equal((await call("POST", "/users", { cookie: fresh.cookie, body: user })).status, 201, "works again after signing in");
  });

  test("auth endpoints are rate limited", async () => {
    const strict = await buildApp(db, { ...cfg, authRateLimitMax: 3 }, { logger: false });
    await strict.ready();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await strict.inject({ method: "POST", url: "/auth/login/options", headers: { origin: ORIGIN }, payload: {} });
      statuses.push(r.statusCode);
    }
    await strict.close();
    assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
  });

  test("audit hash chain is intact after all of the above", async () => {
    assert.equal(await verifyAuditChain(db), null);
  });
});
