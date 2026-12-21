"use client";

import type { Failure } from "../lib/api";
import { signOut } from "../lib/me";

/** Shows an error. When the server asks for a fresh sign-in, offers a one-click way to do it. */
export function Notice({ error }: { error: Failure | null }) {
  if (!error) return null;
  return (
    <div className="notice error" role="alert">
      {error.reauth ? (
        <>
          For safety, this action needs a recent sign-in.{" "}
          <button className="link" onClick={signOut}>Sign out and sign in again</button>, then retry.
        </>
      ) : (
        error.text
      )}
    </div>
  );
}

/** Shows an invite code once, with a ready-to-use link. */
export function InviteBox({ code, hours }: { code: string; hours: number }) {
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/register?code=${encodeURIComponent(code)}`;
  return (
    <div className="notice ok">
      <p>
        <strong>One-time invite.</strong> Shown once, works once, expires in {hours} hours. Treat it like a password.
      </p>
      <p>Open this link on the device that should get the passkey:</p>
      <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} style={{ width: "100%" }} />
      <p className="muted">Or paste this code at /register: <code>{code}</code></p>
    </div>
  );
}
