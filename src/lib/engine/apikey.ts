/**
 * API keys. The key is shown once; only its SHA-256 is stored, so a leaked database does not leak
 * working keys. Keys carry high entropy, so a fast hash is the right tool (nothing to brute force).
 */
const enc = new TextEncoder();
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

export const KEY_PREFIX = "rk_live_";
const BODY_LEN = 32;

export async function hashKey(key: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(key));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A new key: 32 characters of base32 from the system random source (160 bits). */
export function newKey(): { key: string; prefix: string } {
  const bytes = crypto.getRandomValues(new Uint8Array(BODY_LEN));
  const body = [...bytes].map((b) => ALPHABET[b & 31]).join("");
  const key = KEY_PREFIX + body;
  return { key, prefix: key.slice(0, KEY_PREFIX.length + 4) };
}

const SHAPE = new RegExp(`^${KEY_PREFIX}[${ALPHABET}]{${BODY_LEN}}$`);

/** The key out of "Authorization: Bearer ...", or null when it is missing or the wrong shape. */
export function keyFrom(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec((header ?? "").trim());
  return m && SHAPE.test(m[1]) ? m[1] : null;
}
