/**
 * Small sliding-window limiter. Per-instance memory is enough to blunt brute force
 * and runaway clients; put a shared store (e.g. Redis) behind the same interface to scale out.
 */
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 10_000) {
    for (const [k, v] of buckets) if (!v.some((t) => now - t < windowMs)) buckets.delete(k);
  }
  return true;
}

export function clientKey(req: Request, scope: string): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  return `${scope}:${ip}`;
}

/* ---- shared limiter ---- */

/**
 * The limiter the routes use. With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, counts live in Redis
 * (Upstash's HTTP interface, so a serverless function holds no connection), and every server instance sees the same
 * count. Without them, or when Redis is slow or down, it falls back to the in-memory limiter above, so a Redis outage
 * never stops an interview and never blocks anyone.
 *
 * What goes to Redis: a hash of the key, never the address or user id itself.
 */
const TIMEOUT_MS = 150;
const PAUSE_AFTER_FAILURE_MS = 5_000;

/** Sliding window in one atomic step, timed by Redis's own clock so instances with different clocks agree. */
const SCRIPT = `
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
local window = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now - window)
if redis.call('ZCARD', KEYS[1]) >= limit then return 0 end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], window)
return 1`;

const state = { downUntil: 0, lastFallbackAt: 0, lastError: "" };

const config = () => {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return url && token && url.startsWith("https://") ? { url, token } : null;
};

async function digest(key: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(buf)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** True when the request may go ahead. Never throws. */
export async function allow(key: string, limit: number, windowMs: number, now = Date.now()): Promise<boolean> {
  const cfg = config();
  if (!cfg || now < state.downUntil) return rateLimit(key, limit, windowMs, now);
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["EVAL", SCRIPT, "1", `rl:${await digest(key)}`, String(windowMs), String(limit), crypto.randomUUID()]),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const out = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null;
    if (!res.ok || !out || out.error || (out.result !== 0 && out.result !== 1)) throw new Error(out?.error ?? `status ${res.status}`);
    return out.result === 1;
  } catch (e) {
    // Pause for a few seconds so an outage costs one slow request, not one per call.
    state.downUntil = now + PAUSE_AFTER_FAILURE_MS;
    state.lastFallbackAt = now;
    state.lastError = (e as Error).name === "TimeoutError" ? "timeout" : "error";
    return rateLimit(key, limit, windowMs, now);
  }
}

/** For /api/health: which limiter is in charge right now, and whether Redis recently failed. */
export function limiterMode(now = Date.now()): string {
  if (!config()) return "memory";
  if (now < state.downUntil) return `redis, using memory for now (${state.lastError})`;
  return state.lastFallbackAt ? "redis (recovered after a fallback)" : "redis";
}

/** For tests. */
export function resetLimiter() {
  state.downUntil = 0;
  state.lastFallbackAt = 0;
  state.lastError = "";
  buckets.clear();
}
