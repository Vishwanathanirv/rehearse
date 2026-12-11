import { describe, expect, it } from "vitest";
import { describe as say, summarise, type EditEvent } from "@/lib/engine/provenance";
import { review, type Graph, type Kind } from "@/lib/engine/topology";
import { TASKS, taskById } from "@/lib/engine/tasks";
import { profile, runTests } from "@/lib/engine/scratch";
import { fitGrowth } from "@/lib/engine/bigO";

const G = (kinds: Record<string, Kind>, edges: [string, string][]): Graph => ({
  nodes: Object.entries(kinds).map(([id, kind], i) => ({ id, kind, x: i * 10, y: 0 })),
  edges: edges.map(([from, to]) => ({ from, to })),
});

describe("topology review", () => {
  it("asks the one-database question on a bare client, app, database chain", () => {
    const f = review(G({ c: "client", a: "app", d: "db" }, [["c", "a"], ["a", "d"]]));
    expect(f.map((x) => x.node).sort()).toEqual(["a", "d"]);
    expect(f.find((x) => x.node === "d")!.ask).toBe("You have one database and no replica or failover. What happens when it goes down?");
    expect(f.find((x) => x.node === "a")!.ask).toMatch(/only one/);
  });
  it("accepts two app servers behind a balancer, and then asks about the balancer", () => {
    const f = review(G({ c: "client", l: "lb", a1: "app", a2: "app", d: "db", r: "replica" }, [["c", "l"], ["l", "a1"], ["l", "a2"], ["a1", "d"], ["a2", "d"], ["d", "r"]]));
    expect(f.map((x) => x.node)).toEqual(["l"]);
  });
  it("calls out two boxes drawn in parallel that share a single path", () => {
    const f = review(G({ c: "client", a1: "app", a2: "app", x: "cache", d: "db", r: "replica" }, [["c", "a1"], ["c", "a2"], ["a1", "x"], ["a2", "x"], ["x", "d"], ["d", "r"]]));
    expect(f.map((n) => n.node)).toEqual(["x"]);
  });
  it("is quiet about a replicated database with redundant servers and a balancer pair", () => {
    const f = review(G({ c: "client", l1: "lb", l2: "lb", a1: "app", a2: "app", d: "db", r: "replica" }, [["c", "l1"], ["c", "l2"], ["l1", "a1"], ["l2", "a2"], ["a1", "d"], ["a2", "d"], ["d", "r"]]));
    expect(f).toEqual([]);
  });
  it("asks for what is missing, and flags a queue nobody reads and a replica nobody feeds", () => {
    expect(review(G({ a: "app" }, []))[0].ask).toMatch(/client/);
    expect(review(G({ c: "client", a: "app" }, [["c", "a"]]))[0].ask).toMatch(/database/);
    const f = review(G({ c: "client", a: "app", d: "db", r: "replica", q: "queue" }, [["c", "a"], ["a", "d"], ["a", "q"]]));
    expect(f.some((x) => x.node === "q" && /consumes/.test(x.ask))).toBe(true);
    expect(f.some((x) => x.node === "r" && /not fed/.test(x.ask))).toBe(true);
    expect(review({ nodes: [], edges: [] })).toEqual([]);
  });
});

describe("how the code got in", () => {
  const ev = (...e: EditEvent[]) => summarise(e);
  it("counts typed and pasted characters and flags a big block", () => {
    const p = ev({ t: 0, kind: "type", chars: 40 }, { t: 1000, kind: "paste", chars: 120 }, { t: 2000, kind: "paste", chars: 10 });
    expect(p).toMatchObject({ typed: 40, pasted: 130, pastes: 2, blocks: 1, largestPaste: 120 });
    expect(p.pastedShare).toBe(0.76);
    expect(say(p)).toBe("1 block of 80+ characters pasted (largest 120), 76% of the code.");
  });
  it("adds up time away from the tab and measures the longest typing burst", () => {
    const p = ev({ t: 0, kind: "type", chars: 5 }, { t: 1000, kind: "type", chars: 5 }, { t: 5000, kind: "type", chars: 3 }, { t: 6000, kind: "blur" }, { t: 21000, kind: "focus" });
    expect(p.longestBurst).toBe(10);
    expect(p.blurs).toBe(1);
    expect(p.blurredSec).toBe(15);
    expect(say(p)).toBe("Typed by hand, no pastes, left the tab 1 time for 15 s.");
  });
  it("says nothing when nothing was entered", () => expect(say(summarise([]))).toBeNull());
});

const FIRST = {
  linear: "function firstDuplicate(nums){ const s=new Set(); for(const x of nums){ if(s.has(x)) return x; s.add(x);} return -1; }",
  quadratic: "function firstDuplicate(nums){ for(let i=0;i<nums.length;i++){ for(let j=0;j<i;j++){ if(nums[j]===nums[i]) return nums[i]; } } return -1; }",
  wrong: "function firstDuplicate(nums){ return -1; }",
};

describe("the hidden tests", () => {
  const t = taskById("first-duplicate")!;
  it("pass a correct answer and name the case a wrong one misses", () => {
    const ok = runTests(FIRST.linear, t);
    expect(ok.ok && ok.passed).toBe(t.tests.length);
    const bad = runTests(FIRST.wrong, t);
    expect(bad.ok && bad.passed).toBeLessThan(t.tests.length);
    expect(bad.ok && bad.tests.filter((x) => !x.pass).map((x) => x.name)).toContain("repeat at the end");
  });
  it("report a missing function, a syntax error and a thrown error without crashing", () => {
    expect(runTests("const x = 1;", t)).toEqual({ ok: false, error: "Define a function named firstDuplicate." });
    const syn = runTests("function firstDuplicate( {", t);
    expect(syn.ok).toBe(false);
    const boom = runTests("function firstDuplicate(n){ throw new Error('boom'); }", t);
    expect(boom.ok && boom.tests.every((x) => !x.pass && x.error === "boom")).toBe(true);
  });
  it("have a reference answer passing every task", () => {
    const refs: Record<string, string> = {
      "first-duplicate": FIRST.linear,
      "two-sum": "function twoSum(a,t){ const m=new Map(); for(let j=0;j<a.length;j++){ if(m.has(t-a[j])) return [m.get(t-a[j]), j]; m.set(a[j], j);} return null; }",
      "merge-intervals": "function mergeIntervals(iv){ const s=iv.map(x=>[...x]).sort((a,b)=>a[0]-b[0]); const o=[]; for(const x of s){ const l=o.at(-1); if(l && x[0]<=l[1]) l[1]=Math.max(l[1],x[1]); else o.push(x);} return o; }",
    };
    for (const k of TASKS) {
      const r = runTests(refs[k.id], k);
      expect(r.ok && r.passed, k.id).toBe(k.tests.length);
    }
  });
  it("catch a solution that changes its input", () => {
    const m = taskById("merge-intervals")!;
    const r = runTests("function mergeIntervals(iv){ iv.sort((a,b)=>a[0]-b[0]); const o=[]; for(const x of iv){ const l=o.at(-1); if(l&&x[0]<=l[1]) l[1]=Math.max(l[1],x[1]); else o.push(x);} return o; }", m);
    expect(r.ok && r.tests.find((x) => x.name === "the input is left alone")!.pass).toBe(false);
  });
});

describe("empirical growth on real runs", () => {
  const t = taskById("first-duplicate")!;
  // A deterministic clock: each call costs what its work would, so the test does not depend on this machine.
  it("tells a set from a nested loop by how the time grows", () => {
    const lin = profile(FIRST.linear, t);
    const quad = profile(FIRST.quadratic, t);
    expect("error" in lin || "error" in quad).toBe(false);
    if ("error" in lin || "error" in quad) return;
    expect(lin.samples.length).toBe(4);
    const fq = fitGrowth(quad.samples)!;
    expect(["n2", "n3"]).toContain(fq.best);
    expect(fq.slope!).toBeGreaterThan(1.6);
    const fl = fitGrowth(lin.samples);
    expect(fl === null || fl.tooFast || ["1", "log", "n", "nlog"].includes(fl.best)).toBe(true);
    expect(fl === null || fl.tooFast || fl.slope! < 1.5).toBe(true);
  }, 60_000);
  it("stops at the size where one call gets too slow and says so", () => {
    let calls = 0;
    const clock = () => (calls++ % 2 === 0 ? 0 : 5000);
    const p = profile(FIRST.linear, t, clock, 1500);
    expect("error" in p).toBe(false);
    if ("error" in p) return;
    expect(p.stoppedAt).toBe(100);
    expect(p.samples).toHaveLength(1);
  });
  it("reports a load error instead of timing nothing", () => {
    expect(profile("function nope(){}", t)).toEqual({ error: "Define a function named firstDuplicate." });
  });
});

describe("a clock that ticks every tenth of a millisecond", () => {
  it("still reads a quick call accurately, because one call alone is not trusted", () => {
    const real = () => performance.now();
    const coarse = () => Math.floor(real() * 10) / 10; // what a browser tab that is not cross-origin isolated gives
    const task = taskById("first-duplicate")!;
    const code = "function firstDuplicate(nums){ const seen = new Set(); for (const x of nums) { if (seen.has(x)) return x; seen.add(x); } return -1; }";
    for (let i = 0; i < 6; i++) {
      const p = profile(code, task, coarse) as { samples: { n: number; ms: number }[] };
      const at1000 = p.samples.find((s) => s.n === 1000)!.ms;
      expect(at1000, `run ${i}`).toBeGreaterThan(0.005);
      expect(fitGrowth(p.samples)?.best, `run ${i}`).not.toBe("n2");
    }
  });
});
