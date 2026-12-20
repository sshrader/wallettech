"use client";

import { useEffect, useState } from "react";
import { api, type Me } from "../lib/api";

export default function Home() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    api<Me>("/auth/me").then((r) => {
      if (r.ok) setMe(r.data);
      else window.location.href = "/login";
    });
  }, []);

  async function logout() {
    await api("/auth/logout", { method: "POST", body: {} });
    window.location.href = "/login";
  }

  if (!me) return <main><p>Loading…</p></main>;
  return (
    <main>
      <h1>Wallettech</h1>
      <p>Signed in as <strong>{me.displayName}</strong> ({me.email}), role: <strong>{me.role}</strong>. <button onClick={logout}>Sign out</button></p>
      <p>Dashboard views (overview, wallets, funding, risk, audit) are the next step.</p>
    </main>
  );
}
