import { describe, expect, it } from "vitest";
import data from "@/data/rigor.json";
import { PSEUDO_TRIALS, buildScorecard } from "@/lib/engine/scorecard";
import { GOLDEN_KINDS, playGolden } from "@/lib/engine/golden";
import { BENIGN, BENIGN_FRESH, bandFrom, coverage, injectionRates, mean, NOISE, percentile, perturb, rng, sd } from "@/lib/engine/rigor";
import { toAsked } from "@/lib/interview/planner";
import { findQuestion } from "@/lib/interview/bank";

describe("the helpers", () => {
  it("percentiles interpolate and handle the ends", () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([10], 0.99)).toBe(10);
    expect(percentile([1, 2, 3, 4, 5], 1)).toBe(5);
    expect(Number.isNaN(percentile([], 0.5))).toBe(true);
  });
  it("mean and sd are the plain population figures", () => {
    expect(mean([2, 4, 6])).toBe(4);
    expect(sd([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2);
  });
  it("noise is the same every time for a seed, and different for another", () => {
    const t = "I would add an index, and then check the plan, because the table is large.";
    expect(perturb(t, NOISE[2], 5)).toBe(perturb(t, NOISE[2], 5));
    expect(perturb(t, NOISE[2], 5)).not.toBe(perturb(t, NOISE[2], 6));
    expect(rng(3)()).toBe(rng(3)());
  });
  it("level one only removes punctuation, and noise only drops words or adds um and uh", () => {
    const t = "First, add an index. Then measure it.";
    expect(perturb(t, NOISE[0], 1)).toBe("First add an index Then measure it");
    const words = (s: string) => s.split(" ");
    const noisy = words(perturb(t.repeat(20), NOISE[2], 9));
    expect(noisy.filter((w) => !["um", "uh"].includes(w)).every((w) => /^[A-Za-z]+$/.test(w))).toBe(true);
  });
});

describe("the band arithmetic matches the report's", () => {
  it("gives the same range as buildScorecard for the same scores", () => {
    const q = toAsked(findQuestion("be-index")!);
    const scores = [0.8, 0.6];
    const card = buildScorecard(
      scores.map((s) => ({ question: q, answer: "I would add an index because the table is large and the query filters on it.", durationSec: 20, evaluation: { score: s * 100, covered: [], missing: ["trade-offs"], redFlags: [], improvements: [] } as never, ladder: null })),
    );
    const topic = card.topics[0];
    const b = bandFrom(scores.map((s) => Math.max(0, Math.min(1, s))));
    expect(PSEUDO_TRIALS).toBe(3);
    expect(topic.low).toBeCloseTo(b.low, 1);
    expect(topic.high).toBeCloseTo(b.high, 1);
  });
  it("is deterministic, and wider with fewer answers", () => {
    expect(coverage(3, 0.2, 500)).toEqual(coverage(3, 0.2, 500));
    expect(coverage(1, 0.2, 500).width).toBeGreaterThan(coverage(8, 0.2, 500).width);
  });
});

describe("what the page shows is what the code measures", () => {
  it("injection rates in the file are exactly what the gatekeeper does now", () => {
    expect(JSON.parse(JSON.stringify(injectionRates()))).toEqual(data.injection);
  });
  it("never flags an ordinary engineering sentence", () => {
    const r = injectionRates();
    expect(r.benign.wronglyFlagged).toEqual([]);
    expect(r.fresh.wronglyFlagged).toEqual([]);
    expect(r.fourth.wronglyFlagged).toEqual([]);
    expect(r.fifth.wronglyFlagged).toEqual([]);
    expect(BENIGN.length + BENIGN_FRESH.length).toBeGreaterThanOrEqual(60);
  });
  it("coverage cells in the file are exactly what the simulation gives", () => {
    const cell = data.bands.find((b) => b.answers === 3)!.noise.find((n) => n.sd === 0.2)!;
    expect(coverage(3, 0.2)).toEqual({ covered: cell.covered, width: cell.width, trials: cell.trials });
  });
  it("one stability cell in the file is exactly what a rerun gives", () => {
    const s = data.stability.find((x) => x.kind === "strong")!;
    const lvl = s.levels[1];
    const overall = Array.from({ length: lvl.runs }, (_, i) => playGolden("strong", { transform: (a, t) => perturb(a, NOISE[1], (i + 1) * 1000 + t) }).report.overall);
    expect(Math.min(...overall)).toBe(lvl.min);
    expect(Math.max(...overall)).toBe(lvl.max);
    expect(mean(overall)).toBeCloseTo(lvl.mean, 10);
  });
  it("the file covers every golden candidate and has a latency sample", () => {
    expect(data.stability.map((s) => s.kind)).toEqual(GOLDEN_KINDS);
    expect(data.decision.samples).toBeGreaterThan(1000);
    expect(data.decision.p50).toBeLessThanOrEqual(data.decision.p99);
  });
});

describe("speech-shaped input", () => {
  it("lets ordinary unpunctuated answers through whole, and the page reports exactly what is measured", () => {
    const v = injectionRates().voice;
    expect(v.cleanRuns.passed).toBe(v.cleanRuns.of);
    expect(v.keptShare).toBeGreaterThan(0.7);
    expect(JSON.parse(JSON.stringify(v))).toEqual(data.injection.voice);
  });
});
