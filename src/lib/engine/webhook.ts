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

/** The signing secret for one API key, derived from the server secret so nothing extra is stored. */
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
