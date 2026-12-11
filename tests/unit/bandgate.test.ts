import { describe, expect, it } from "vitest";
import { interval, statusOf } from "@/lib/engine/band";
import { estimateMastery, UNSUPPORTED_CAP, type Evidence } from "@/lib/interview/mastery";
import { TECHNICAL } from "@/lib/interview/bank";

const qid = TECHNICAL.backend[0].id;
const NOW = Date.UTC(2026, 11, 1);
const answers = (n: number, score: number, extra: Partial<Evidence> = {}): Evidence[] => Array.from({ length: n }, () => ({ questionId: qid, score, at: NOW, ...extra }));

describe("the band", () => {
  it("matches the textbook Beta mean and is tighter with more evidence", () => {
    const small = interval(2, 2);
    const large = interval(20, 20);
    expect(small.mean).toBe(0.5);
    expect(large.high - large.low).toBeLessThan(small.high - small.low);
  });
  it("calls a topic strong only when even the low end clears the line", () => {
    expect(statusOf(0.63, 0.9)).toBe("strong");
    expect(statusOf(0.5, 0.9)).toBe("developing");
    expect(statusOf(0.1, 0.5)).toBe("weak");
  });
});

describe("the ladder gate", () => {
  it("lets a topic become strong when the claims were supported", () => {
    const m = estimateMastery(answers(5, 92, { ladder: { tightens: true } }), NOW)[0];
    expect(m.status).toBe("strong");
  });
  it("keeps the same answers from tightening the band when the claims were not supported", () => {
    const supported = estimateMastery(answers(5, 92, { ladder: { tightens: true } }), NOW)[0];
    const bluffed = estimateMastery(answers(5, 92, { ladder: { tightens: false } }), NOW)[0];
    expect(bluffed.low).toBeLessThan(supported.low);
    expect(bluffed.status).not.toBe("strong");
    expect(bluffed.mean).toBeLessThan(UNSUPPORTED_CAP + 0.1);
  });
  it("changes nothing for answers that never made a claim", () => {
    expect(estimateMastery(answers(5, 80), NOW)).toEqual(estimateMastery(answers(5, 80, { ladder: undefined }), NOW));
  });
  it("cannot be argued past: more bluffed answers do not lift the lower bound above the cap", () => {
    const m = estimateMastery(answers(40, 100, { ladder: { tightens: false } }), NOW)[0];
    expect(m.low).toBeLessThan(UNSUPPORTED_CAP);
  });
});
