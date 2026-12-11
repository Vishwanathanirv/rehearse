import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { verify } from "@/lib/engine/webhook";

const queued: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void queued.push(fn) }));

process.env.PGLITE_DIR = "memory";
delete process.env.GEMINI_API_KEY;
process.env.AUTH_SECRET = "test-secret-test-secret-test-secret-123";

type V1 = typeof import("@/lib/api/v1");
let v1: V1;
let ownerA: string;
let ownerB: string;
let keyA: Awaited<ReturnType<V1["createKey"]>>;
let keyB: Awaited<ReturnType<V1["createKey"]>>;

const req = (key: string | null, extra: Record<string, string> = {}) => new Request("https://rehearse.test/v1/sessions", { headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...extra } });

beforeAll(async () => {
  const { getDb, schema } = await import("@/lib/db");
  const db = await getDb();
  const [a] = await db.insert(schema.users).values({ email: "a@example.test", name: "A" }).returning();
  const [b] = await db.insert(schema.users).values({ email: "b@example.test", name: "B" }).returning();
  ownerA = a.id;
  ownerB = b.id;
  v1 = await import("@/lib/api/v1");
  keyA = await v1.createKey(ownerA, "ci");
  keyB = await v1.createKey(ownerB, "other");
}, 60_000);

const base = { role: "backend" as const, level: "mid" as const, focus: "technical" as const, totalQuestions: 6, strictness: "standard" as const };

const publicDns = async () => ["93.184.216.34"];

describe("keys", () => {
  it("accepts a good key and says nothing useful about a bad one", async () => {
    expect((await v1.authenticate(req(keyA.key))).userId).toBe(ownerA);
    for (const bad of [null, "rk_live_" + "a".repeat(32), "nonsense"]) {
      await expect(v1.authenticate(req(bad))).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    }
  });
  it("stores only a hash", async () => {
    const { getDb, schema } = await import("@/lib/db");
    const rows = await (await getDb()).select().from(schema.apiKeys);
    expect(JSON.stringify(rows)).not.toContain(keyA.key);
  });
  it("stops working the moment it is revoked, and only its owner can revoke it", async () => {
    const k = await v1.createKey(ownerA, "temp");
    await expect(v1.revokeKey(ownerB, k.id)).rejects.toThrow();
    await v1.authenticate(req(k.key));
    await v1.revokeKey(ownerA, k.id);
    await expect(v1.authenticate(req(k.key))).rejects.toMatchObject({ status: 401 });
  });
  it("gives each key its own webhook secret", () => {
    expect(keyA.webhookSecret).not.toBe(keyB.webhookSecret);
    expect(keyA.webhookSecret).toMatch(/^whsec_[0-9a-f]{64}$/);
  });
  it("keeps the secret encrypted at rest, and not derivable from the key id", async () => {
    const { getDb, schema } = await import("@/lib/db");
    const rows = await (await getDb()).select().from(schema.apiKeys);
    expect(JSON.stringify(rows)).not.toContain(keyA.webhookSecret);
    const { webhookSecret } = await import("@/lib/engine/webhook");
    expect(keyA.webhookSecret).not.toBe(await webhookSecret(process.env.AUTH_SECRET ?? "", keyA.id));
    expect((await v1.listKeys(ownerA)).find((k) => k.id === keyA.id)).toMatchObject({ webhookSecret: keyA.webhookSecret, older: false, unreadable: false });
  });
  it("keeps signing for a key made before per-key secrets, then moves it onto its own secret when rotated", async () => {
    const { getDb, schema } = await import("@/lib/db");
    const { webhookSecret } = await import("@/lib/engine/webhook");
    const { authSecret } = await import("@/lib/auth/token");
    const { eq } = await import("drizzle-orm");
    const old = await v1.createKey(ownerA, "legacy");
    await (await getDb()).update(schema.apiKeys).set({ webhookSecretEnc: null }).where(eq(schema.apiKeys.id, old.id));
    const legacy = await webhookSecret(authSecret(), old.id);
    let row = (await v1.listKeys(ownerA)).find((k) => k.id === old.id)!;
    expect(row).toMatchObject({ webhookSecret: legacy, older: true });
    await expect(v1.rotateKey(ownerB, old.id)).rejects.toThrow();
    const moved = await v1.rotateKey(ownerA, old.id);
    expect(moved.webhookSecret).toMatch(/^whsec_[0-9a-f]{64}$/);
    expect(moved.webhookSecret).not.toBe(legacy);
    row = (await v1.listKeys(ownerA)).find((k) => k.id === old.id)!;
    expect(row).toMatchObject({ webhookSecret: moved.webhookSecret, older: false });
    await v1.revokeKey(ownerA, old.id);
    await expect(v1.rotateKey(ownerA, old.id)).rejects.toThrow();
  });
});

describe("sessions", () => {
  it("creates one with a candidate link and no leaked internals", async () => {
    const { replay, session } = await v1.createSession(await v1.authenticate(req(keyA.key)), { ...base }, null, "https://rehearse.test");
    expect(replay).toBe(false);
    expect(session.status).toBe("active");
    expect(session.candidateUrl).toMatch(/^https:\/\/rehearse\.test\/embed\/[0-9a-f-]{36}\?t=ey/);
    expect(session.currentQuestion).toBeTruthy();
    expect(JSON.stringify(session)).not.toMatch(/candidateId|userId|hash/);
  }, 30_000);

  it("returns the same session for the same Idempotency-Key, and a new one for another", async () => {
    const k = await v1.authenticate(req(keyA.key));
    const one = await v1.createSession(k, { ...base }, "order-1", "https://rehearse.test");
    const two = await v1.createSession(k, { ...base }, "order-1", "https://rehearse.test");
    const three = await v1.createSession(k, { ...base }, "order-2", "https://rehearse.test");
    expect(two.replay).toBe(true);
    expect(two.session.id).toBe(one.session.id);
    expect(three.session.id).not.toBe(one.session.id);
    await expect(v1.createSession(k, { ...base }, "x".repeat(65), "https://rehearse.test")).rejects.toMatchObject({ status: 400 });
    // The same key with a different request is a mistake, so it is refused rather than answered with the old session.
    await expect(v1.createSession(k, { ...base, role: base.role === "backend" ? "frontend" : "backend" }, "order-1", "https://rehearse.test")).rejects.toMatchObject({ status: 422, code: "idempotency_mismatch" });
    const again = await v1.createSession(k, { ...base }, "order-1", "https://rehearse.test");
    expect(again.session.id).toBe(one.session.id);
  }, 60_000);

  it("sends a completed session's webhook once even when two finishes arrive together", async () => {
    const k = await v1.authenticate(req(keyA.key));
    const { session } = await v1.createSession(k, { ...base, totalQuestions: 3, webhookUrl: "https://hooks.example.com/race" }, null, "https://rehearse.test");
    await v1.answerTurn(k, session.id, { answer: "I would measure first.", durationSec: 5 });
    await v1.finish(k, session.id);
    const { getDb, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    const [iv] = await (await getDb()).select().from(schema.interviews).where(eq(schema.interviews.id, session.id));
    let sent = 0;
    const slow = vi.fn(async () => {
      sent++;
      await new Promise((r) => setTimeout(r, 40));
      return { status: 200 };
    });
    await Promise.all([v1.deliver(session.id, iv.report!, slow, undefined, publicDns), v1.deliver(session.id, iv.report!, slow, undefined, publicDns), v1.deliver(session.id, iv.report!, slow, undefined, publicDns)]);
    expect(sent).toBe(1);
  }, 60_000);

  it("keeps one tenant's sessions out of another's hands", async () => {
    const a = await v1.authenticate(req(keyA.key));
    const b = await v1.authenticate(req(keyB.key));
    const { session } = await v1.createSession(a, { ...base }, null, "https://rehearse.test");
    for (const call of [() => v1.getSession(b, session.id, "https://x"), () => v1.answerTurn(b, session.id, { answer: "hi", durationSec: 1 }), () => v1.finish(b, session.id), () => v1.reportFor(b, session.id)]) {
      await expect(call()).rejects.toMatchObject({ status: 404 });
    }
    await expect(v1.getSession(a, "not-a-uuid", "https://x")).rejects.toMatchObject({ status: 404 });
  }, 60_000);

  it("refuses a webhook URL that points inside", async () => {
    const k = await v1.authenticate(req(keyA.key));
    await expect(v1.createSession(k, { ...base, webhookUrl: "https://169.254.169.254/latest" }, null, "https://rehearse.test")).rejects.toMatchObject({ status: 400, code: "invalid_webhook_url" });
    await expect(v1.createSession(k, { ...base, webhookUrl: "http://example.com/hook" }, null, "https://rehearse.test")).rejects.toMatchObject({ status: 400 });
  });

  it("chooses topics from a resume and a job description, and keeps neither", async () => {
    const k = await v1.authenticate(req(keyA.key));
    const { session } = await v1.createSession(k, { ...base, resumeText: "Built idempotent payment APIs and tuned Postgres indexes.", jdText: "We need someone strong on caching and database indexing." }, null, "https://rehearse.test");
    expect(session.topics.length).toBeGreaterThan(0);
    const { getDb, schema } = await import("@/lib/db");
    expect(JSON.stringify(await (await getDb()).select().from(schema.apiSessions))).not.toContain("idempotent payment");
  }, 30_000);
});

describe("the whole loop through the API", () => {
  it("climbs the ladder, completes, reports with quotes, and delivers a verifiable webhook once", async () => {
    queued.length = 0;
    const k = await v1.authenticate(req(keyA.key));
    const { session } = await v1.createSession(k, { ...base, totalQuestions: 5, webhookUrl: "https://hooks.example.com/rehearse" }, null, "https://rehearse.test");
    const say: Record<string, string> = {
      "What does that index cost you on write-heavy traffic?": "It slows inserts and updates and takes extra storage.",
      "When would Postgres ignore that index completely?": "When the column has low cardinality or the query wraps it in a function.",
      "What p95 latency drop would you expect on 50 million rows?": "I would expect p95 to fall from about 800 ms to 20 ms.",
    };
    let out = await v1.answerTurn(k, session.id, { answer: "I would add an index on user id.", durationSec: 6 });
    const asked: string[] = [];
    for (let i = 0; i < 8 && out.status === "active"; i++) {
      asked.push(out.next!.text);
      out = await v1.answerTurn(k, session.id, { answer: say[out.next!.text] ?? "I would measure it first and then decide.", durationSec: 20 });
    }
    expect(asked.slice(0, 3)).toEqual(Object.keys(say));
    expect(out.status).toBe("completed");
    expect(queued).toHaveLength(1);

    const report = await v1.reportFor(k, session.id);
    expect(report.scorecard?.topics.length).toBeGreaterThan(0);
    expect(report.transcript[0].answer).toBe("I would add an index on user id.");
    const quote = report.scorecard!.topics[0].anchors[0];
    expect(report.transcript.some((t) => t.answer.includes(quote.excerpt))).toBe(true);

    const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
    const send = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init!.headers as Record<string, string>, body: String(init!.body) });
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;
    const { getDb, schema } = await import("@/lib/db");
    const full = await v1.reportFor(k, session.id);
    void full;
    const { eq } = await import("drizzle-orm");
    const [iv] = await (await getDb()).select().from(schema.interviews).where(eq(schema.interviews.id, session.id));
    await v1.deliver(session.id, iv.report!, send, undefined, publicDns);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://hooks.example.com/rehearse");
    expect(await verify(keyA.webhookSecret, calls[0].headers["Rehearse-Signature"], calls[0].body)).toEqual({ ok: true });
    expect(await verify(keyB.webhookSecret, calls[0].headers["Rehearse-Signature"], calls[0].body)).toEqual({ ok: false, reason: "mismatch" });
    const event = JSON.parse(calls[0].body);
    expect(event).toMatchObject({ type: "session.completed", data: { sessionId: session.id } });
    expect(JSON.stringify(event)).not.toContain("I would add an index");
    expect(calls[0].headers["Rehearse-Event-Id"]).toBe(event.id);

    await v1.deliver(session.id, iv.report!, send, undefined, publicDns);
    expect(calls).toHaveLength(1);
    expect((await v1.getSession(k, session.id, "https://x")).webhook).toMatchObject({ delivered: true, attempts: 1 });
  }, 90_000);

  it("retries a failing receiver, gives up on a refusal, and logs every attempt", async () => {
    {
      const k = await v1.authenticate(req(keyA.key));
      const { session } = await v1.createSession(k, { ...base, totalQuestions: 3, webhookUrl: "https://hooks.example.com/flaky" }, null, "https://rehearse.test");
      await v1.answerTurn(k, session.id, { answer: "I would measure first.", durationSec: 5 });
      await v1.finish(k, session.id);
      const { getDb, schema } = await import("@/lib/db");
      const { eq } = await import("drizzle-orm");
      const db = await getDb();
      const [iv] = await db.select().from(schema.interviews).where(eq(schema.interviews.id, session.id));
      let n = 0;
      const flaky = vi.fn(async () => new Response("no", { status: ++n < 3 ? 503 : 200 })) as unknown as typeof fetch;
      const waits: number[] = [];
      await v1.deliver(session.id, iv.report!, flaky, async (ms) => void waits.push(ms), publicDns);
      expect(waits).toEqual([2000, 4000]);
      const [row] = await db.select().from(schema.apiSessions).where(eq(schema.apiSessions.interviewId, session.id));
      expect(row.delivery?.attempts.map((a) => a.status)).toEqual([503, 503, 200]);
      expect(row.delivery?.deliveredAt).toBeTruthy();

      const { session: s2 } = await v1.createSession(k, { ...base, totalQuestions: 3, webhookUrl: "https://hooks.example.com/gone" }, null, "https://rehearse.test");
      await v1.answerTurn(k, s2.id, { answer: "I would measure first.", durationSec: 5 });
      await v1.finish(k, s2.id);
      const [iv2] = await db.select().from(schema.interviews).where(eq(schema.interviews.id, s2.id));
      const gone = vi.fn(async () => new Response("", { status: 404 })) as unknown as typeof fetch;
      await v1.deliver(s2.id, iv2.report!, gone, undefined, publicDns);
      expect(gone).toHaveBeenCalledTimes(1);

      // A name that points inside the network at delivery time is never called, whatever it looked like when it was registered.
      const { session: s3 } = await v1.createSession(k, { ...base, totalQuestions: 3, webhookUrl: "https://rebound.example.com/hook" }, null, "https://rehearse.test");
      await v1.answerTurn(k, s3.id, { answer: "I would measure first.", durationSec: 5 });
      await v1.finish(k, s3.id);
      const [iv3] = await db.select().from(schema.interviews).where(eq(schema.interviews.id, s3.id));
      const never = vi.fn(async () => new Response("", { status: 200 })) as unknown as typeof fetch;
      await v1.deliver(s3.id, iv3.report!, never, undefined, async () => ["93.184.216.34", "169.254.169.254"]);
      expect(never).not.toHaveBeenCalled();
      const [row3] = await db.select().from(schema.apiSessions).where(eq(schema.apiSessions.interviewId, s3.id));
      expect(row3.delivery?.attempts.map((a) => a.error)).toEqual(["NotPublic"]);
    }
  }, 90_000);

  it("makes bar_raiser harder than standard on the same answers", async () => {
    const k = await v1.authenticate(req(keyA.key));
    const bars: number[] = [];
    for (const strictness of ["standard", "bar_raiser"] as const) {
      const { session } = await v1.createSession(k, { ...base, strictness, totalQuestions: 3 }, null, "https://rehearse.test");
      await v1.answerTurn(k, session.id, { answer: "I would measure first and then decide.", durationSec: 8 });
      await v1.finish(k, session.id);
      bars.push((await v1.reportFor(k, session.id)).decision!.bar);
    }
    expect(bars[1] - bars[0]).toBe(8);
  }, 90_000);

  it("reports a session that is not finished as not ready", async () => {
    const k = await v1.authenticate(req(keyA.key));
    const { session } = await v1.createSession(k, { ...base }, null, "https://rehearse.test");
    await expect(v1.reportFor(k, session.id)).rejects.toMatchObject({ status: 409, code: "not_ready" });
    await expect(v1.finish(k, session.id)).rejects.toMatchObject({ status: 409 });
  }, 30_000);
});

describe("the written spec", () => {
  const routes = (dir: string, out: string[] = []): string[] => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) routes(p, out);
      else if (f === "route.ts") out.push(p);
    }
    return out;
  };
  it("lists every public route, and nothing that does not exist", async () => {
    const { OPENAPI } = await import("@/lib/api/openapi");
    const root = join(process.cwd(), "src", "app");
    const real = routes(join(root, "v1"))
      .map((p) => "/" + p.slice(root.length + 1).replace(/\\/g, "/").replace(/\/route\.ts$/, "").replace(/\[(\w+)\]/g, "{$1}"))
      .filter((p) => p !== "/v1/openapi.json")
      .sort();
    expect(Object.keys(OPENAPI.paths).sort()).toEqual(real);
  });
});
