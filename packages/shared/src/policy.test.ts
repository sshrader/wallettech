import { test } from "node:test";
import assert from "node:assert/strict";
import { canApprove, checkAllocation } from "./policy.js";
import { findKeyMaterial } from "./secrets-guard.js";

const base = {
  budgetMax: 1_000n,
  allocated: 200n,
  amount: 300n,
  projectStatus: "active",
  riskStatus: "clear",
} as const;

test("allows allocation within budget", () => {
  const r = checkAllocation(base);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.budgetAfter, 500n);
});

test("rejects allocation over budget", () => {
  assert.equal(checkAllocation({ ...base, amount: 900n }).ok, false);
});

test("rejects restricted and archived projects", () => {
  assert.equal(checkAllocation({ ...base, riskStatus: "restricted" }).ok, false);
  assert.equal(checkAllocation({ ...base, projectStatus: "archived" }).ok, false);
});

test("review status requires a second approver", () => {
  const r = checkAllocation({ ...base, riskStatus: "review" });
  assert.equal(r.ok && r.requiresSecondApprover, true);
});

test("separation of duties: no self-approval, requesters cannot approve", () => {
  assert.equal(canApprove({ id: "u1", role: "approver" }, "u1").ok, false, "own request");
  assert.equal(canApprove({ id: "u1", role: "admin" }, "u1").ok, false, "admins are not exempt");
  assert.equal(canApprove({ id: "u2", role: "requester" }, "u1").ok, false, "wrong role");
  assert.equal(canApprove({ id: "u2", role: "approver" }, "u1").ok, true);
});

test("secrets guard flags keypair arrays, seed phrases and long base58", () => {
  assert.ok(findKeyMaterial({ a: Array.from({ length: 64 }, (_, i) => i) }));
  assert.ok(findKeyMaterial({ n: "abandon ability able about above absent absorb abstract absurd abuse access accident" }));
  assert.ok(findKeyMaterial("5".repeat(88)));
  assert.equal(findKeyMaterial({ address: "11111111111111111111111111111111" }), null);
});
