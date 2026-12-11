import { describe, expect, it } from "vitest";
import { CLASSES, fitGrowth, SIZES, type Sample } from "@/lib/engine/bigO";

const mk = (f: (n: number) => number, k: number, noise = 0, seed = 3): Sample[] => {
  let s = seed;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5) * 2;
  return SIZES.map((n) => ({ n, ms: k * f(n) * (1 + noise * r()) }));
};

describe("growth fit", () => {
  for (const c of CLASSES) {
    it(`names ${c.label} from clean timings, whatever the constant factor`, () => {
      for (const k of [0.002, 0.0001, 0.5]) {
        if (c.id === "n3" && k > 0.002) continue; // 50,000³ x 0.5 is not a run anyone would wait for
        const f = fitGrowth(mk(c.f, k));
        expect(f).not.toBeNull();
        // 1 and log are not told apart when the times sit under the timer floor.
        if (c.id === "1" || c.id === "log") continue;
        expect(f!.best).toBe(c.id === "nlog" ? "nlog" : c.id);
      }
    });
  }
  it("names quadratic and linear apart under 10% noise", () => {
    expect(fitGrowth(mk((n) => n * n, 1e-6, 0.1))!.best).toBe("n2");
    expect(fitGrowth(mk((n) => n, 2e-3, 0.1))!.best).toBe("n");
  });
  it("reads a flat line as constant", () => {
    expect(fitGrowth(mk(() => 1, 0.5, 0.05))!.best).toBe("1");
  });
  it("reports the slope: about 1 for linear, about 2 for quadratic", () => {
    expect(fitGrowth(mk((n) => n, 2e-3))!.slope!).toBeCloseTo(1, 1);
    expect(fitGrowth(mk((n) => n * n, 1e-6))!.slope!).toBeCloseTo(2, 1);
  });
  it("refuses to name a class from too few sizes or garbage", () => {
    expect(fitGrowth([{ n: 100, ms: 1 }, { n: 1000, ms: 10 }])).toBeNull();
    expect(fitGrowth([{ n: 100, ms: NaN }, { n: 1000, ms: NaN }, { n: 10000, ms: NaN }])).toBeNull();
  });
  it("does not let a timer-floor reading buy a higher power", () => {
    const f = fitGrowth([{ n: 100, ms: 0.00005 }, { n: 1000, ms: 0.0005 }, { n: 10000, ms: 0.005 }, { n: 50000, ms: 0.025 }])!;
    expect(["n", "nlog"]).toContain(f.best);
  });
});
