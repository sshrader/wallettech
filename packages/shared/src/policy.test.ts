import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAllocation } from "./policy.js";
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

test("secrets guard flags keypair arrays, seed phrases and long base58", () => {
  assert.ok(findKeyMaterial({ a: Array.from({ length: 64 }, (_, i) => i) }));
  assert.ok(findKeyMaterial({ n: "abandon ability able about above absent absorb abstract absurd abuse access accident" }));
  assert.ok(findKeyMaterial("5".repeat(88)));
  assert.equal(findKeyMaterial({ address: "11111111111111111111111111111111" }), null);
});
