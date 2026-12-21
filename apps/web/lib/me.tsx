"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type Me } from "./api";

const MeContext = createContext<Me | null>(null);

/** Loads the signed-in user; sends visitors without a session to /login. */
export function MeProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    api<Me>("/auth/me").then((r) => {
      if (r.ok) setMe(r.data);
      else window.location.href = "/login";
    });
  }, []);

  if (!me) return <main><p className="muted">Loading…</p></main>;
  return <MeContext.Provider value={me}>{children}</MeContext.Provider>;
}

export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside MeProvider");
  return me;
}

export async function signOut() {
  await api("/auth/logout", { method: "POST", body: {} });
  window.location.href = "/login";
}
