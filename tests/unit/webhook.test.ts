import { describe, expect, it } from "vitest";
import { hashKey, keyFrom, newKey, KEY_PREFIX } from "@/lib/engine/apikey";
import { backoffSec, eventId, sign, verify, webhookSecret } from "@/lib/engine/webhook";
import { checkWebhookUrl } from "@/lib/engine/webhookUrl";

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
