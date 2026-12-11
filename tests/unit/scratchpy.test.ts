import { beforeAll, describe, expect, it } from "vitest";
import { loadPyodide } from "pyodide";
import { fitGrowth } from "@/lib/engine/bigO";
import { install, profilePy, runTestsPy, type Py } from "@/lib/engine/scratchPy";
import { TASKS, taskById } from "@/lib/engine/tasks";

/** The same harness the browser runs, on the real Pyodide from node_modules. */
let py: Py;
beforeAll(async () => {
  py = (await loadPyodide()) as unknown as Py;
  install(py);
}, 120_000);

const FIRST = {
  linear: "def first_duplicate(nums):\n    seen = set()\n    for x in nums:\n        if x in seen:\n            return x\n        seen.add(x)\n    return -1\n",
  quadratic: "def first_duplicate(nums):\n    for i in range(len(nums)):\n        for j in range(i):\n            if nums[j] == nums[i]:\n                return nums[i]\n    return -1\n",
  wrong: "def first_duplicate(nums):\n    return -1\n",
};

const REFS: Record<string, string> = {
  "first-duplicate": FIRST.linear,
  "two-sum": "def two_sum(nums, target):\n    seen = {}\n    for j, x in enumerate(nums):\n        if target - x in seen:\n            return (seen[target - x], j)\n        seen[x] = j\n    return None\n",
  "merge-intervals": "def merge_intervals(intervals):\n    out = []\n    for s, e in sorted(intervals):\n        if out and s <= out[-1][1]:\n            out[-1][1] = max(out[-1][1], e)\n        else:\n            out.append([s, e])\n    return out\n",
};

describe("the hidden tests, in Python", () => {
  const t = taskById("first-duplicate")!;
  it("pass a correct answer and name the case a wrong one misses", () => {
    const ok = runTestsPy(py, FIRST.linear, t);
    expect(ok.ok && ok.passed).toBe(t.tests.length);
    const bad = runTestsPy(py, FIRST.wrong, t);
    expect(bad.ok && bad.passed).toBeLessThan(t.tests.length);
    expect(bad.ok && bad.tests.filter((x) => !x.pass).map((x) => x.name)).toContain("repeat at the end");
  });
  it("have a reference answer passing every task, tuples and sets included", () => {
    for (const k of TASKS) {
      const r = runTestsPy(py, REFS[k.id], k);
      expect(r.ok && r.passed, k.id).toBe(k.tests.length);
    }
  });
  it("report a missing function, a syntax error and a thrown error without crashing", () => {
    expect(runTestsPy(py, "x = 1\n", t)).toEqual({ ok: false, error: "Define a function named first_duplicate." });
    const syn = runTestsPy(py, "def first_duplicate(:\n", t);
    expect(syn.ok).toBe(false);
    expect(!syn.ok && syn.error).toMatch(/^SyntaxError: .*\(line 1\)$/);
    const boom = runTestsPy(py, "def first_duplicate(n):\n    raise ValueError('boom')\n", t);
    expect(boom.ok && boom.tests.every((x) => !x.pass && x.error === "ValueError: boom")).toBe(true);
  });
  it("catch a solution that changes its input", () => {
    const m = taskById("merge-intervals")!;
    const mutating = "def merge_intervals(iv):\n    iv.sort()\n    out = []\n    for x in iv:\n        if out and x[0] <= out[-1][1]:\n            out[-1][1] = max(out[-1][1], x[1])\n        else:\n            out.append(x)\n    return out\n";
    const r = runTestsPy(py, mutating, m);
    expect(r.ok && r.tests.find((x) => x.name === "the input is left alone")!.pass).toBe(false);
  });
  it("keep print output away from the page, and cannot reach the page's JavaScript", () => {
    const loud = runTestsPy(py, "print('hello' * 1000)\ndef first_duplicate(n):\n    return -1\n", t);
    expect(loud.ok).toBe(true);
    const reach = runTestsPy(py, "import js\ndef first_duplicate(n):\n    return -1\n", t);
    expect(reach.ok).toBe(false);
    expect(!reach.ok && reach.error).toMatch(/ImportError|ModuleNotFoundError/);
  });
  it("does not carry one run's function into the next", () => {
    runTestsPy(py, FIRST.linear, t);
    expect(runTestsPy(py, "x = 1\n", t)).toMatchObject({ ok: false });
  });
});

describe("empirical growth on real Python runs", () => {
  const t = taskById("first-duplicate")!;
  it("tells a set from a nested loop by how the time grows", () => {
    const lin = profilePy(py, FIRST.linear, t);
    const quad = profilePy(py, FIRST.quadratic, t);
    expect("error" in lin || "error" in quad).toBe(false);
    if ("error" in lin || "error" in quad) return;
    const fq = fitGrowth(quad.samples)!;
    expect(["n2", "n3"]).toContain(fq.best);
    expect(fq.slope!).toBeGreaterThan(1.6);
    const fl = fitGrowth(lin.samples);
    expect(fl === null || fl.tooFast || ["1", "log", "n", "nlog"].includes(fl.best)).toBe(true);
    expect(fl === null || fl.tooFast || fl.slope! < 1.5).toBe(true);
  }, 120_000);
  it("stops at the size where one call gets too slow, and says so", () => {
    const slow = "import time\ndef first_duplicate(nums):\n    time.sleep(0.05)\n    return -1\n";
    const p = profilePy(py, slow, t, 20);
    expect("error" in p).toBe(false);
    if ("error" in p) return;
    expect(p.stoppedAt).toBe(100);
    expect(p.samples).toHaveLength(1);
  }, 60_000);
  it("reports a load error, and a crash at one size, instead of timing nothing", () => {
    expect(profilePy(py, "def nope():\n    pass\n", t)).toEqual({ error: "Define a function named first_duplicate." });
    const crash = profilePy(py, "def first_duplicate(nums):\n    return nums[10**9]\n", t);
    expect("error" in crash).toBe(false);
    expect(!("error" in crash) && crash.wrong).toBe(true);
  }, 60_000);
});
