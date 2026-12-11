/**
 * Signed webhooks. The receiver can prove a delivery came from us, was not changed, and is not a
 * replay of an old one: the signature covers the timestamp and the exact body bytes.
 *
 *   Rehearse-Signature: t=1733900000,v1=<hex hmac-sha256 of "t.body">
 *
 * Web Crypto only, so the same code signs on the server and verifies in a test or a browser.
 */
const enc = new TextEncoder();

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

/** A fresh random signing secret for one API key: 32 random bytes. */
export const newWebhookSecret = () => `whsec_${hex(crypto.getRandomValues(new Uint8Array(32)).buffer)}`;

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function sealer(serverSecret: string) {
  return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(`webhook-seal:${serverSecret}`)), "AES-GCM", false, ["encrypt", "decrypt"]);
}
/**
 * A stored secret is encrypted with a key made from the server secret, and tied to its own API key id, so a sealed
 * value copied onto another key's row will not open. The format is "v1.<iv>.<ciphertext>".
 */
export async function sealSecret(serverSecret: string, plain: string, keyId: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(keyId) }, await sealer(serverSecret), enc.encode(plain));
  return `v1.${b64(iv)}.${b64(new Uint8Array(ct))}`;
}
/** The plain secret, or null when the value is damaged, belongs to another key, or the server secret has changed. */
export async function openSecret(serverSecret: string, sealed: string, keyId: string): Promise<string | null> {
  const [v, iv, ct] = sealed.split(".");
  if (v !== "v1" || !iv || !ct) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(keyId) }, await sealer(serverSecret), unb64(ct));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** The older signing secret, derived from the server secret. Keys made before per-key secrets still use it until they are rotated. */
export const webhookSecret = async (serverSecret: string, keyId: string) => `whsec_${(await hmac(serverSecret, `webhook:${keyId}`)).slice(0, 40)}`;

export async function sign(secret: string, body: string, at: number = Math.floor(Date.now() / 1000)): Promise<string> {
  return `t=${at},v1=${await hmac(secret, `${at}.${body}`)}`;
}

/** Same-length comparison that does not stop at the first different character. */
function equal(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export type Verdict = { ok: true } | { ok: false; reason: "malformed" | "stale" | "mismatch" };

export async function verify(secret: string, header: string | null | undefined, body: string, now: number = Math.floor(Date.now() / 1000), toleranceSec = 300): Promise<Verdict> {
  // Several v1 values are allowed, so a secret can be rotated: a receiver accepts the event if any one of them matches.
  const pairs = (header ?? "").split(",").map((p) => p.trim()).map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)] as const);
  const t = Number(pairs.find(([k]) => k === "t")?.[1]);
  const sigs = pairs.filter(([k, v]) => k === "v1" && v).map(([, v]) => v);
  if (!Number.isInteger(t) || !sigs.length) return { ok: false, reason: "malformed" };
  if (Math.abs(now - t) > toleranceSec) return { ok: false, reason: "stale" };
  const want = await hmac(secret, `${t}.${body}`);
  return sigs.some((s) => equal(want, s)) ? { ok: true } : { ok: false, reason: "mismatch" };
}

/** Seconds to wait before attempt n (1 is the first try). Doubles, capped. */
export const backoffSec = (attempt: number) => (attempt <= 1 ? 0 : Math.min(60, 2 ** (attempt - 1)));

/** A stable id for one event, so a receiver that sees it twice can ignore the second. */
export const eventId = (type: string, sessionId: string) => `evt_${type.replace(/\W+/g, "_")}_${sessionId}`;
