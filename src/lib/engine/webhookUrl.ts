/**
 * Where a webhook may be sent. A tenant gives us a URL and our server calls it, so it must not be
 * a way to reach our own network. This is a check on the address as written; it cannot see what a
 * name resolves to at call time, so delivery also refuses redirects and sets a short timeout.
 */
export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string };

const BLOCKED_SUFFIX = [".local", ".internal", ".localhost", ".lan", ".home", ".corp", ".intranet"];

function privateV4(h: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** True for any address that is not on the public internet, in either IP family. */
export function privateAddress(ip: string): boolean {
  const a = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a);
  if (mapped) return privateV4(mapped[1]);
  if (a.includes(":")) return a === "::" || a === "::1" || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || /^ff/.test(a) || a.startsWith("64:ff9b") || a.startsWith("2001:db8");
  return privateV4(a);
}

/** Resolves a host and refuses it if any address it points to is not public. Run right before each send. */
export async function resolvesPublic(host: string, lookup: (h: string) => Promise<string[]>): Promise<boolean> {
  try {
    const ips = await lookup(host);
    return ips.length > 0 && !ips.some(privateAddress);
  } catch {
    return false;
  }
}

export function checkWebhookUrl(raw: string): UrlCheck {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: "Not a valid URL." };
  }
  if (u.protocol !== "https:") return { ok: false, reason: "Webhook URLs must use https." };
  if (u.username || u.password) return { ok: false, reason: "Remove the username and password from the URL." };
  if (u.port && u.port !== "443") return { ok: false, reason: "Use the standard https port." };
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") && !h.startsWith("[")) return { ok: false, reason: "Use a public host name." };
  if (h === "localhost" || BLOCKED_SUFFIX.some((s) => h.endsWith(s))) return { ok: false, reason: "That host is not public." };
  if (h.startsWith("[")) return { ok: false, reason: "IPv6 addresses are not accepted. Use a host name." };
  if (/^[\d.]+$/.test(h) && (privateV4(h) || !/^(\d{1,3}\.){3}\d{1,3}$/.test(h))) return { ok: false, reason: "That address is not public." };
  if (/^\d+$/.test(h) || /^0x/i.test(h)) return { ok: false, reason: "That address is not public." };
  return { ok: true, url: u.toString() };
}
