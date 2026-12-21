"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { MeProvider, signOut, useMe } from "../../lib/me";

function Nav() {
  const me = useMe();
  const path = usePathname();
  const links = [
    { href: "/", label: "Overview", show: true },
    { href: "/wallets", label: "Wallets", show: true },
    { href: "/audit", label: "Audit log", show: me.role !== "requester" },
    { href: "/users", label: "Users", show: me.role === "admin" },
    { href: "/security", label: "Security", show: true },
  ];
  return (
    <nav className="top">
      <div className="inner">
        <strong>Wallettech</strong>
        {links.filter((l) => l.show).map((l) => (
          <a key={l.href} href={l.href} className={path === l.href ? "active" : ""}>{l.label}</a>
        ))}
        <span className="spacer" />
        <span className="muted">{me.displayName} · <span className="pill">{me.role}</span></span>
        <button className="secondary" onClick={signOut}>Sign out</button>
      </div>
    </nav>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <MeProvider>
      <Nav />
      <main>{children}</main>
    </MeProvider>
  );
}
