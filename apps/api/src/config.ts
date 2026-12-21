function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

export interface Config {
  production: boolean;
  /** WebAuthn relying-party ID: the web app's domain, e.g. "wallettech.example.com" or "localhost". */
  rpId: string;
  /** Exact origin the browser uses for the web app, e.g. "https://wallettech.example.com". */
  origin: string;
  rpName: string;
  /** One-time secret that lets the very first admin enrol a passkey. Unused once a passkey exists. */
  bootstrapToken: string | undefined;
  webhookSecret: string | undefined;
  sessionTtlMs: number;
  sessionIdleMs: number;
  inviteTtlMs: number;
  /** Max attempts per minute per IP on sign-in, registration and bootstrap endpoints. */
  authRateLimitMax: number;
}

export function loadConfig(): Config {
  const production = process.env.NODE_ENV === "production";
  const origin = required("WEBAUTHN_ORIGIN");
  if (production && !origin.startsWith("https://")) throw new Error("WEBAUTHN_ORIGIN must be https in production");
  return {
    production,
    rpId: required("WEBAUTHN_RP_ID"),
    origin,
    rpName: process.env.WEBAUTHN_RP_NAME ?? "Wallettech",
    bootstrapToken: process.env.BOOTSTRAP_TOKEN,
    webhookSecret: process.env.HELIUS_WEBHOOK_SECRET,
    sessionTtlMs: 12 * 60 * 60 * 1000,
    sessionIdleMs: 2 * 60 * 60 * 1000,
    inviteTtlMs: 24 * 60 * 60 * 1000,
    authRateLimitMax: 10,
  };
}
