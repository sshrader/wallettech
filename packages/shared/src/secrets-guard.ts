/**
 * Defensive guard: refuse to accept or store anything that looks like key material.
 * This is a heuristic backstop, not a substitute for never handling keys here.
 */

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

/** A Solana secret key (64 bytes) is ~87-88 base58 chars. Public keys are 32-44. */
function looksLikeSecretKey(s: string): boolean {
  return s.length >= 80 && s.length <= 90 && BASE58.test(s);
}

/** A JSON array of 64 small integers is the classic keypair file format. */
function looksLikeKeypairArray(s: string): boolean {
  return /^\s*\[\s*(\d{1,3}\s*,\s*){63}\d{1,3}\s*\]\s*$/.test(s);
}

/** 12 or 24 lowercase words is the shape of a BIP-39 seed phrase. */
function looksLikeSeedPhrase(s: string): boolean {
  const words = s.trim().split(/\s+/);
  return (
    (words.length === 12 || words.length === 24) && words.every((w) => /^[a-z]{3,8}$/.test(w))
  );
}

export function looksLikeKeyMaterial(s: string): boolean {
  return looksLikeSecretKey(s) || looksLikeKeypairArray(s) || looksLikeSeedPhrase(s);
}

/** Recursively scan a JSON-ish value. Returns the path of the first suspicious string, or null. */
export function findKeyMaterial(value: unknown, path = "$"): string | null {
  if (typeof value === "string") return looksLikeKeyMaterial(value) ? path : null;
  if (Array.isArray(value)) {
    // A numeric array of length 64 is also keypair-shaped.
    if (value.length === 64 && value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return path;
    }
    for (let i = 0; i < value.length; i++) {
      const hit = findKeyMaterial(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      const hit = findKeyMaterial(v, `${path}.${k}`);
      if (hit) return hit;
    }
  }
  return null;
}
