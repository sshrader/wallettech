import type { ProjectStatus, RiskStatus, UserRole } from "./constants.js";

/** Separation of duties: the person who requested an action may never approve it, and only approvers/admins can. */
export function canApprove(
  approver: { id: string; role: UserRole },
  requestedByUserId: string,
): { ok: true } | { ok: false; reason: string } {
  if (approver.id === requestedByUserId) return { ok: false, reason: "Requester cannot approve their own request" };
  if (approver.role !== "approver" && approver.role !== "admin") {
    return { ok: false, reason: "Role is not allowed to approve" };
  }
  return { ok: true };
}

export interface AllocationCheckInput {
  /** Maximum approved for the project, in base units (lamports for SOL). */
  budgetMax: bigint;
  /** Already allocated to the project, in base units. */
  allocated: bigint;
  /** Amount being requested now. */
  amount: bigint;
  projectStatus: ProjectStatus;
  riskStatus: RiskStatus;
  /** Amounts at or above this require an explicit second approver. */
  highValueThreshold?: bigint;
}

export type AllocationCheckResult =
  | { ok: true; budgetBefore: bigint; budgetAfter: bigint; requiresSecondApprover: boolean }
  | { ok: false; reason: string };

/**
 * Pure policy check run by the API before a funding proposal is created.
 * This is an application-level control only: it cannot stop someone who holds a key.
 * On-chain limits (Squads spending limits / external signer policy) must back it up.
 */
export function checkAllocation(i: AllocationCheckInput): AllocationCheckResult {
  if (i.amount <= 0n) return { ok: false, reason: "Amount must be positive" };
  if (i.projectStatus === "archived") return { ok: false, reason: "Project is archived" };
  if (i.projectStatus === "restricted" || i.riskStatus === "restricted") {
    return { ok: false, reason: "Project is restricted pending investigation" };
  }
  const remaining = i.budgetMax - i.allocated;
  if (i.amount > remaining) {
    return { ok: false, reason: `Exceeds remaining budget (${remaining} base units left)` };
  }
  return {
    ok: true,
    budgetBefore: remaining,
    budgetAfter: remaining - i.amount,
    requiresSecondApprover:
      i.riskStatus === "review" ||
      (i.highValueThreshold !== undefined && i.amount >= i.highValueThreshold),
  };
}
