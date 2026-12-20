export interface Me {
  id: string;
  email: string;
  displayName: string;
  role: "requester" | "approver" | "admin";
}

export async function api<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(`/api${path}`, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: init?.body ? { "content-type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}

export function errorText(data: unknown): string {
  const d = data as { error?: string; issues?: { path: string; message: string }[] };
  if (d?.issues?.length) return d.issues.map((i) => `${i.path}: ${i.message}`).join("; ");
  return d?.error ?? "Something went wrong";
}
