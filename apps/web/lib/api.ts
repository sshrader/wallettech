export interface Me {
  id: string;
  email: string;
  displayName: string;
  role: "requester" | "approver" | "admin";
  signedInAt: string;
  freshUntil: string;
}

export interface Project {
  id: string;
  slug: string;
  name: string;
  status: string;
  riskStatus: string;
  network: string;
  createdAt: string;
}
export interface Wallet {
  id: string;
  projectId: string | null;
  address: string;
  label: string;
  role: string;
  network: string;
  signerKind: string;
  signerRef: string | null;
  active: boolean;
  balanceLamports: number | null;
  balanceCheckedAt: string | null;
  balanceError: string | null;
}
export interface AuditRow {
  id: number;
  actor: string;
  action: string;
  subjectType: string | null;
  subjectId: string | null;
  createdAt: string;
}
export interface UserRow {
  id: string;
  email: string;
  displayName: string;
  role: Me["role"];
  disabled: boolean;
  createdAt: string;
}
export interface Passkey {
  id: string;
  label: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}
export interface TreasuryInfo {
  label: string;
  network: string;
  balanceLamports: number | null;
  balanceCheckedAt: string | null;
}
export interface Overview {
  projects: { total: number; active: number };
  wallets: { total: number };
  treasury: { main: TreasuryInfo | null; ops: TreasuryInfo | null };
  openRiskEvents: number;
  pendingApprovals: number;
  lastAuditAt: string | null;
}

export interface Result<T> {
  ok: boolean;
  status: number;
  data: T;
}

export async function api<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<Result<T>> {
  const res = await fetch(`/api${path}`, {
    method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}

export interface Failure {
  text: string;
  /** True when the server wants a fresh passkey sign-in before this action. */
  reauth: boolean;
}

export function failure(res: Result<unknown>): Failure {
  const d = res.data as { error?: string; code?: string; issues?: { path: string; message: string }[] };
  const text = d?.issues?.length
    ? d.issues.map((i) => `${i.path}: ${i.message}`).join("; ")
    : d?.error ?? `Request failed (${res.status})`;
  return { text, reauth: d?.code === "reauth_required" };
}

/** Kept for the sign-in pages. */
export function errorText(data: unknown): string {
  return failure({ ok: false, status: 0, data }).text;
}

export function when(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleString() : "never";
}

export function sol(lamports: number | null | undefined): string {
  if (lamports === null || lamports === undefined) return "not checked yet";
  return `${(lamports / 1e9).toLocaleString(undefined, { maximumFractionDigits: 4 })} SOL`;
}
