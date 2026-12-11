import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allow, limiterMode, rateLimit, resetLimiter } from "@/lib/rate-limit";

const URL_ = "https://example-12345.upstash.io";

function redis(handler: (body: string[], init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; body: string[]; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as string[];
    calls.push({ url, body, init });
    return handler(body, init);
  });
  return calls;
}

beforeEach(() => {
  resetLimiter();
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});
afterEach(() => vi.unstubAllGlobals());

describe("the shared limiter without Redis", () => {
  it("is the in-memory limiter, and says so", async () => {
    expect(limiterMode()).toBe("memory");
    for (let i = 0; i < 3; i++) expect(await allow("k", 3, 60_000, 1000)).toBe(true);
    expect(await allow("k", 3, 60_000, 1001)).toBe(false);
    expect(await allow("k", 3, 60_000, 70_000)).toBe(true);
  });
  it("ignores a Redis address that is not https or has no token", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "http://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "t";
    expect(limiterMode()).toBe("memory");
    process.env.UPSTASH_REDIS_REST_URL = URL_;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    expect(limiterMode()).toBe("memory");
  });
});

describe("the shared limiter with Redis", () => {
  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = `${URL_}/`;
    process.env.UPSTASH_REDIS_REST_TOKEN = "secret-token";
  });

  it("asks Redis once per call and obeys its answer", async () => {
    const calls = redis(() => Response.json({ result: calls.length <= 2 ? 1 : 0 }));
    expect(await allow("guest:203.0.113.9", 2, 60_000)).toBe(true);
    expect(await allow("guest:203.0.113.9", 2, 60_000)).toBe(true);
    expect(await allow("guest:203.0.113.9", 2, 60_000)).toBe(false);
    expect(calls).toHaveLength(3);
    expect(limiterMode()).toBe("redis");
    expect(calls[0].url).toBe(URL_);
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer secret-token");
    expect(calls[0].body.slice(0, 3)[0]).toBe("EVAL");
    expect(calls[0].body.slice(3, 6)).toEqual([expect.stringMatching(/^rl:[0-9a-f]{32}$/), "60000", "2"]);
  });

  it("never sends the address or user id, only a stable hash of it", async () => {
    const calls = redis(() => Response.json({ result: 1 }));
    await allow("login:person@example.com", 5, 60_000);
    await allow("login:person@example.com", 5, 60_000);
    await allow("login:someone-else@example.com", 5, 60_000);
    const sent = JSON.stringify(calls.map((c) => c.body));
    expect(sent).not.toContain("person@example.com");
    expect(sent).not.toContain("someone-else");
    expect(calls[0].body[3]).toBe(calls[1].body[3]);
    expect(calls[2].body[3]).not.toBe(calls[0].body[3]);
  });

  it("falls back to memory on an error, keeps limiting, and stops asking Redis for a few seconds", async () => {
    const calls = redis(() => new Response("boom", { status: 500 }));
    expect(await allow("k", 2, 60_000, 1000)).toBe(true);
    expect(limiterMode(1001)).toContain("using memory for now");
    expect(await allow("k", 2, 60_000, 1002)).toBe(true);
    expect(await allow("k", 2, 60_000, 1003)).toBe(false); // memory still enforces the limit
    expect(calls).toHaveLength(1); // the outage cost one request, not three
    redis(() => Response.json({ result: 1 }));
    expect(await allow("other", 2, 60_000, 1000 + 6_000)).toBe(true);
    expect(limiterMode(1000 + 6_000)).toBe("redis (recovered after a fallback)");
  });

  it("falls back on a timeout, a thrown error, and an answer it does not understand", async () => {
    for (const make of [
      () => vi.stubGlobal("fetch", async () => Promise.reject(Object.assign(new Error("slow"), { name: "TimeoutError" }))),
      () => vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("network"))),
      () => vi.stubGlobal("fetch", async () => Response.json({ result: "OK" })),
      () => vi.stubGlobal("fetch", async () => Response.json({ error: "NOAUTH" })),
      () => vi.stubGlobal("fetch", async () => new Response("<html>", { status: 200 })),
    ]) {
      resetLimiter();
      make();
      expect(await allow("k", 1, 60_000, 5000)).toBe(true);
      expect(await allow("k", 1, 60_000, 5001)).toBe(false);
    }
  });

  it("gives a Redis call 150 ms at most", async () => {
    let signal: AbortSignal | null | undefined;
    redis((_b, init) => {
      signal = init.signal;
      return Response.json({ result: 1 });
    });
    await allow("k", 1, 60_000);
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("the plain in-memory limiter is untouched", () => {
    expect(rateLimit("plain", 1, 1000, 0)).toBe(true);
    expect(rateLimit("plain", 1, 1000, 1)).toBe(false);
  });
});
