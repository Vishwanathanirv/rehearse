/**
 * A POST to a tenant's webhook that cannot be pointed inward. The address a name resolves to is checked at
 * the moment the connection is made, and that same address is the one connected to, so a name that is
 * re-pointed between a check and a send gets no window. Redirects are never followed.
 */
import "server-only";
import { lookup as dnsLookup } from "node:dns";
import https from "node:https";
import { privateAddress } from "./webhookUrl";

export type Sender = (url: string, init: { headers: Record<string, string>; body: string }) => Promise<{ status: number }>;

type Addr = { address: string; family: number };
type LookupCb = (err: NodeJS.ErrnoException | null, address?: string | Addr[], family?: number) => void;

/** The lookup node uses to connect: refuses the host if any address it has is private. */
export function publicOnlyLookup(host: string, opts: { all?: boolean } | number | undefined, cb: LookupCb) {
  const all = typeof opts === "object" && opts?.all === true;
  dnsLookup(host, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    const list = addrs as Addr[];
    if (!list.length || list.some((a) => privateAddress(a.address))) return cb(Object.assign(new Error("NotPublic"), { code: "ENOTPUBLIC" }));
    return all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });
}

export const pinnedPost: Sender = (rawUrl, init) =>
  new Promise((resolve, reject) => {
    const u = new URL(rawUrl);
    const req = https.request(
      { hostname: u.hostname, port: 443, path: `${u.pathname}${u.search}`, method: "POST", timeout: 8000, lookup: publicOnlyLookup as never, headers: { ...init.headers, "Content-Length": String(Buffer.byteLength(init.body)) } },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0 });
      },
    );
    req.on("timeout", () => req.destroy(Object.assign(new Error("Timeout"), { name: "TimeoutError" })));
    req.on("error", reject);
    req.end(init.body);
  });
