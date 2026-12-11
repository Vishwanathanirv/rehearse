import { beforeAll, describe, expect, it, vi } from "vitest";
import { ScratchInput } from "@/lib/validation";

vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn }));
process.env.PGLITE_DIR = "memory";
delete process.env.GEMINI_API_KEY;

type Svc = typeof import("@/lib/interview/service");
let svc: Svc;
let a: string;
let b: string;
let iv: string;

const prov = { typed: 120, pasted: 0, pastes: 0, blocks: 0, largestPaste: 0, pastedShare: 0, blurs: 0, blurredSec: 0, longestBurst: 60, sessionSec: 90 };
const code = { task: "first-duplicate" as const, language: "javascript" as const, passed: 7, total: 7, growth: { label: "O(n)", tooFast: false, slope: 1.02, good: "O(n)", slower: false, stoppedAt: null, samples: [{ n: 100, ms: 0.01 }, { n: 1000, ms: 0.1 }] }, provenance: prov };

beforeAll(async () => {
  const { getDb, schema } = await import("@/lib/db");
  const db = await getDb();
  const [u1] = await db.insert(schema.users).values({ email: "a@example.test", name: "A", isGuest: 1 }).returning();
  const [u2] = await db.insert(schema.users).values({ email: "b@example.test", name: "B", isGuest: 1 }).returning();
  a = u1.id;
  b = u2.id;
  svc = await import("@/lib/interview/service");
  iv = (await svc.createInterview(a, { role: "backend", level: "mid", focus: "technical", totalQuestions: 4 })).id;
}, 60_000);

describe("saving from the scratchpad", () => {
  it("keeps the numbers in order and hands them back to the owner only", async () => {
    await svc.saveScratch(a, iv, { code });
    await svc.saveScratch(a, iv, { code: { ...code, passed: 3 } });
    const got = await svc.scratchOf(a, iv);
    expect(got).toHaveLength(2);
    expect(got[0].code?.passed).toBe(7);
    expect(got[1].code?.passed).toBe(3);
    await expect(svc.scratchOf(b, iv)).rejects.toThrow();
    await expect(svc.saveScratch(b, iv, { code })).rejects.toThrow();
  });
});

describe("what the scratchpad may save", () => {
  it("accepts a normal save", () => expect(ScratchInput.safeParse({ code }).success).toBe(true));
  it("has no place for the code itself, and drops anything extra", () => {
    const r = ScratchInput.safeParse({ code: { ...code, source: "function firstDuplicate(){}" } });
    expect(r.success).toBe(true);
    expect(JSON.stringify(r.success && r.data)).not.toMatch(/source|function firstDuplicate/);
  });
  it.each([
    ["an unknown task", { code: { ...code, task: "rm-rf" } }],
    ["more passed than a sane suite", { code: { ...code, passed: 9999 } }],
    ["a share over 100%", { code: { ...code, provenance: { ...prov, pastedShare: 3 } } }],
    ["thousands of samples", { code: { ...code, growth: { ...code.growth, samples: Array.from({ length: 500 }, (_, n) => ({ n: n + 1, ms: 1 })) } } }],
    ["a novel in the source field", { code: { ...code, task: "x".repeat(5000) } }],
    ["NaN", { code: { ...code, growth: { ...code.growth, slope: NaN } } }],
  ])("refuses %s", (_n, body) => expect(ScratchInput.safeParse(body).success).toBe(false));
});

describe("the language of a save", () => {
  const { language: _kept, ...without } = code; // eslint-disable-line @typescript-eslint/no-unused-vars
  it("is JavaScript when an older page does not send one, and Python when it says so", () => {
    expect(ScratchInput.parse({ code: without }).code?.language).toBe("javascript");
    expect(ScratchInput.parse({ code: { ...code, language: "python" } }).code?.language).toBe("python");
  });
  it("refuses a language that is not offered", () => {
    expect(ScratchInput.safeParse({ code: { ...code, language: "ruby" } }).success).toBe(false);
  });
});
