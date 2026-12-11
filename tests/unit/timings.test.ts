import { describe, expect, it } from "vitest";
import { MIN_TURNS, percentile, summarise } from "@/lib/engine/timings";

describe("percentile", () => {
  it("is nearest-rank: the p-th value of the sorted list, never an invented in-between", () => {
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile(hundred, 95)).toBe(95);
    expect(percentile(hundred, 100)).toBe(100);
    expect(percentile([5, 1, 9, 3], 50)).toBe(3); // sorted 1 3 5 9, rank ceil(0.5*4)=2
    expect(percentile([5, 1, 9, 3], 95)).toBe(9);
  });
  it("handles one value, an empty list, and does not change its input", () => {
    expect(percentile([700], 50)).toBe(700);
    expect(percentile([700], 95)).toBe(700);
    expect(percentile([], 50)).toBeNull();
    const xs = [3, 1, 2];
    percentile(xs, 50);
    expect(xs).toEqual([3, 1, 2]);
  });
});

describe("summarise", () => {
  it("keeps the two voices apart and the two timings apart, and skips what was not reported", () => {
    const out = summarise([
      { ackMs: 400, nextMs: 2000, voice: "natural" },
      { ackMs: 600, nextMs: null, voice: "natural" },
      { ackMs: null, nextMs: 3000, voice: "browser" },
    ]);
    const natural = out.find((o) => o.voice === "natural")!;
    const browser = out.find((o) => o.voice === "browser")!;
    expect(natural.ack).toEqual({ n: 2, p50: 400, p95: 600 });
    expect(natural.next).toEqual({ n: 1, p50: 2000, p95: 2000 });
    expect(browser.ack).toBeNull();
    expect(browser.next).toEqual({ n: 1, p50: 3000, p95: 3000 });
  });
  it("returns nothing for a voice with no rows", () => {
    expect(summarise([]).every((o) => o.ack === null && o.next === null)).toBe(true);
    expect(MIN_TURNS).toBeGreaterThanOrEqual(20);
  });
});
