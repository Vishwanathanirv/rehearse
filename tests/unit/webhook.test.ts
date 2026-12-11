import { describe, expect, it } from "vitest";
import { hashKey, keyFrom, newKey, KEY_PREFIX } from "@/lib/engine/apikey";
import { backoffSec, eventId, newWebhookSecret, openSecret, sealSecret, sign, verify, webhookSecret } from "@/lib/engine/webhook";
import { checkWebhookUrl, privateAddress, resolvesPublic } from "@/lib/engine/webhookUrl";

const BODY = JSON.stringify({ id: "evt_1", type: "session.completed", data: { overall: 71 } });

describe("signing", () => {
  it("matches an independent HMAC-SHA256 of 't.body'", async () => {
    const { createHmac } = await import("node:crypto");
    const header = await sign("whsec_test", BODY, 1733900000);
    const expected = createHmac("sha256", "whsec_test").update(`1733900000.${BODY}`).digest("hex");
    expect(header).toBe(`t=1733900000,v1=${expected}`);
  });
  it("verifies its own signature", async () => {
    const header = await sign("whsec_test", BODY, 1000);
    expect(await verify("whsec_test", header, BODY, 1010)).toEqual({ ok: true });
  });
  it("rejects a changed body, a wrong secret and a malformed header", async () => {
    const header = await sign("whsec_test", BODY, 1000);
    expect(await verify("whsec_test", header, BODY + " ", 1010)).toEqual({ ok: false, reason: "mismatch" });
    expect(await verify("whsec_other", header, BODY, 1010)).toEqual({ ok: false, reason: "mismatch" });
    expect(await verify("whsec_test", "garbage", BODY, 1010)).toEqual({ ok: false, reason: "malformed" });
    expect(await verify("whsec_test", null, BODY, 1010)).toEqual({ ok: false, reason: "malformed" });
  });
  it("rejects a replay outside the tolerance, either direction", async () => {
    const header = await sign("whsec_test", BODY, 1000);
    expect(await verify("whsec_test", header, BODY, 1000 + 301)).toEqual({ ok: false, reason: "stale" });
    expect(await verify("whsec_test", header, BODY, 1000 - 301)).toEqual({ ok: false, reason: "stale" });
    expect(await verify("whsec_test", header, BODY, 1000 + 299)).toEqual({ ok: true });
  });
  it("cannot be moved to a new timestamp", async () => {
    const header = await sign("whsec_test", BODY, 1000);
    const forged = header.replace("t=1000", "t=2000");
    expect(await verify("whsec_test", forged, BODY, 2000)).toEqual({ ok: false, reason: "mismatch" });
  });
  it("derives a stable secret per key and a different one for another key", async () => {
    const a = await webhookSecret("server-secret", "key-a");
    expect(a).toBe(await webhookSecret("server-secret", "key-a"));
    expect(a).not.toBe(await webhookSecret("server-secret", "key-b"));
    expect(a).not.toBe(await webhookSecret("other-server-secret", "key-a"));
    expect(a).toMatch(/^whsec_[0-9a-f]{40}$/);
  });
  it("backs off by doubling to a cap, and ids events stably", () => {
    expect([1, 2, 3, 4, 8].map(backoffSec)).toEqual([0, 2, 4, 8, 60]);
    expect(eventId("session.completed", "abc")).toBe("evt_session_completed_abc");
  });
});

describe("api keys", () => {
  it("makes distinct keys of the documented shape", () => {
    const a = newKey();
    const b = newKey();
    expect(a.key).toMatch(/^rk_live_[a-z2-7]{32}$/);
    expect(a.key).not.toBe(b.key);
    expect(a.prefix).toBe(a.key.slice(0, KEY_PREFIX.length + 4));
  });
  it("hashes to a fixed SHA-256 and never stores the key", async () => {
    const { createHash } = await import("node:crypto");
    expect(await hashKey("rk_live_x")).toBe(createHash("sha256").update("rk_live_x").digest("hex"));
  });
  it("reads a key only from a well-formed bearer header", () => {
    const { key } = newKey();
    expect(keyFrom(`Bearer ${key}`)).toBe(key);
    expect(keyFrom(`bearer ${key}`)).toBe(key);
    expect(keyFrom(key)).toBeNull();
    expect(keyFrom(`Bearer ${key}x`)).toBeNull();
    expect(keyFrom("Bearer rk_live_short")).toBeNull();
    expect(keyFrom(null)).toBeNull();
  });
});

describe("webhook urls", () => {
  it.each(["https://hooks.example.com/rehearse", "https://example.org/a/b?x=1"])("accepts %s", (u) => {
    expect(checkWebhookUrl(u).ok).toBe(true);
  });
  it.each([
    "http://example.com/hook",
    "https://localhost/hook",
    "https://127.0.0.1/hook",
    "https://10.0.0.5/hook",
    "https://192.168.1.10/hook",
    "https://172.16.0.1/hook",
    "https://169.254.169.254/latest/meta-data",
    "https://0.0.0.0/",
    "https://2130706433/",
    "https://0x7f000001/",
    "https://[::1]/hook",
    "https://db.internal/hook",
    "https://printer.local/hook",
    "https://intranet/hook",
    "https://user:pass@example.com/hook",
    "https://example.com:8443/hook",
    "ftp://example.com/hook",
    "not a url",
  ])("refuses %s", (u) => {
    expect(checkWebhookUrl(u).ok).toBe(false);
  });
  it("allows a public address that only looks close to a private range", () => {
    expect(checkWebhookUrl("https://172.32.0.1/hook").ok).toBe(true);
    expect(checkWebhookUrl("https://11.0.0.1/hook").ok).toBe(true);
  });
});

describe("addresses a name can point to", () => {
  it("calls inside the network private, in both address families and mapped forms", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.0.9", "172.20.0.1", "100.64.0.1", "::1", "fe80::1", "fd00::5", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "0.0.0.0"]) expect(privateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111"]) expect(privateAddress(ip), ip).toBe(false);
  });
  it("refuses a name when any one of its addresses is private, or when it does not resolve", async () => {
    expect(await resolvesPublic("a.example.com", async () => ["93.184.216.34"])).toBe(true);
    expect(await resolvesPublic("a.example.com", async () => ["93.184.216.34", "127.0.0.1"])).toBe(false);
    expect(await resolvesPublic("a.example.com", async () => [])).toBe(false);
    expect(await resolvesPublic("a.example.com", async () => { throw new Error("ENOTFOUND"); })).toBe(false);
    expect(await resolvesPublic("127.0.0.1.nip.io", async () => ["127.0.0.1"])).toBe(false);
  });
});

describe("signatures during a rotation", () => {
  it("accepts an event if any one of several v1 values matches, and refuses when none does", async () => {
    const body = '{"a":1}';
    const t = 1_700_000_000;
    const good = (await sign("whsec_new", body, t)).split("v1=")[1];
    expect(await verify("whsec_new", `t=${t},v1=deadbeef,v1=${good}`, body, t)).toEqual({ ok: true });
    expect(await verify("whsec_new", `t=${t},v1=${good},v1=deadbeef`, body, t)).toEqual({ ok: true });
    expect(await verify("whsec_new", `t=${t},v1=deadbeef,v1=cafe`, body, t)).toEqual({ ok: false, reason: "mismatch" });
    expect(await verify("whsec_new", `t=${t}`, body, t)).toEqual({ ok: false, reason: "malformed" });
  });
});

describe("the connection itself", () => {
  it("will not connect to a name that points inside the network, whatever it was checked as", async () => {
    const { pinnedPost } = await import("@/lib/engine/pinnedPost");
    await expect(pinnedPost("https://localhost/hook", { headers: {}, body: "{}" })).rejects.toMatchObject({ message: "NotPublic" });
  });
});

describe("per-key secrets", () => {
  it("are random, long and different every time", () => {
    const a = newWebhookSecret();
    expect(a).toMatch(/^whsec_[0-9a-f]{64}$/);
    expect(newWebhookSecret()).not.toBe(a);
  });
  it("seal and open, and the sealed text does not contain the secret", async () => {
    const s = newWebhookSecret();
    const sealed = await sealSecret("server-secret", s, "key-1");
    expect(sealed).toMatch(/^v1\.[\w-]+\.[\w-]+$/);
    expect(sealed).not.toContain(s.slice(6));
    expect(await openSecret("server-secret", sealed, "key-1")).toBe(s);
  });
  it("seal differently each time (a fresh random start each time)", async () => {
    const s = newWebhookSecret();
    expect(await sealSecret("server-secret", s, "key-1")).not.toBe(await sealSecret("server-secret", s, "key-1"));
  });
  it("do not open with another server secret, on another key, or when damaged", async () => {
    const sealed = await sealSecret("server-secret", newWebhookSecret(), "key-1");
    expect(await openSecret("other-server-secret", sealed, "key-1")).toBeNull();
    expect(await openSecret("server-secret", sealed, "key-2")).toBeNull();
    expect(await openSecret("server-secret", sealed.slice(0, -4) + "AAAA", "key-1")).toBeNull();
    expect(await openSecret("server-secret", "garbage", "key-1")).toBeNull();
    expect(await openSecret("server-secret", "", "key-1")).toBeNull();
  });
});
