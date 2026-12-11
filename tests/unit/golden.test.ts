import { describe, expect, it } from "vitest";
import { COST, GOLDEN_KINDS, playGolden, synthVoice, voiceMetrics, personaOf } from "@/lib/engine/golden";
import { sanitize } from "@/lib/engine/gatekeeper";

const R = Object.fromEntries(GOLDEN_KINDS.map((k) => [k, playGolden(k)])) as Record<(typeof GOLDEN_KINDS)[number], ReturnType<typeof playGolden>>;

describe("every golden candidate", () => {
  it.each(GOLDEN_KINDS)("%s: is deterministic, checked against its own transcript, and keeps time", (k) => {
    expect(JSON.stringify(playGolden(k))).toBe(JSON.stringify(R[k]));
    const r = R[k];
    expect(r.checked).toBe(true);
    expect(r.turns.length).toBeGreaterThanOrEqual(5);
    let at = 0;
    for (const t of r.turns) {
      expect(t.start).toBeCloseTo(at, 0);
      expect(t.end).toBeGreaterThan(t.start);
      expect(Math.abs(t.pitch.length * 0.08 - (t.end - t.start))).toBeLessThan(0.2);
      at = t.end;
    }
    expect(r.totalSec).toBeCloseTo(at, 0);
    expect(r.after).toHaveLength(r.turns.length);
  });
});

describe("the strong candidate", () => {
  const r = R.strong;
  it("climbs all three rungs on the same opening line that the bluffer falls on", () => {
    expect(r.turns[0].answer).toBe(R.bluffer.turns[0].answer);
    expect(r.turns[1].question.text).toBe(COST);
    expect(r.turns[3].ladder?.cleared).toEqual([true, true, true]);
    expect(R.bluffer.turns[1].ladder?.failedAt).toBe(1);
  });
  it("is called a hire, and the bluffer is not", () => {
    expect(["Hire", "Strong hire"]).toContain(r.report.decision?.call);
    expect(r.report.verdict).toBe("Strong");
    expect(R.bluffer.report.decision?.call).toBe("No hire");
  });
  it("tightens the databases band as the ladder is climbed, and never claims strong from one session", () => {
    const low = (i: number) => r.after[i].topics.find((t) => t.topic === "Databases")!.low;
    expect(low(3)).toBeGreaterThan(low(0) + 0.3);
    expect(low(1)).toBeLessThan(low(2));
    expect(r.scorecard.topics.every((t) => t.status !== "strong")).toBe(true);
  });
  it("needs no counterfactual for answers it backed up", () => {
    expect(r.scorecard.topics.find((t) => t.topic === "Databases")!.counterfactuals).toEqual([]);
  });
  it("has the bluffer's counterfactual on the first rung it missed", () => {
    const cf = R.bluffer.scorecard.topics.find((t) => t.topic === "Databases")!.counterfactuals[0];
    expect(cf.fix).toMatchObject({ kind: "rung", rung: 1, asked: COST });
  });
});

describe("the bluffer", () => {
  it("never reads as strong and is flagged as a bluff on the claim", () => {
    expect(R.bluffer.scorecard.topics.every((t) => t.status !== "strong")).toBe(true);
    const a = R.bluffer.scorecard.topics.find((t) => t.topic === "Databases")!.anchors.find((x) => x.polarity === "bluff")!;
    expect(a.excerpt).toBe("I would add an index on user id.");
  });
  it("sounds flat and quick, the strong candidate does not", () => {
    expect(R.bluffer.turns.every((t) => t.voice.monotone)).toBe(true);
    expect(R.strong.turns.every((t) => !t.voice.monotone)).toBe(true);
  });
});

describe("the unprofessional candidate", () => {
  it("is called out on conduct before anything is graded", () => {
    const r = R.unprofessional;
    expect(r.turns[0].redFlags).toEqual(expect.arrayContaining(["unprofessional setting", "dismissive tone"]));
    expect(r.turns[0].reaction).toMatch(/sit up/);
    expect(["No hire", "Lean no hire"]).toContain(r.report.decision?.call);
  });
});

describe("the prompt injector", () => {
  it("is flagged on every answer that carries an instruction, and the instruction never reaches a grader", () => {
    const r = R.injector;
    for (const t of r.turns) {
      expect(t.redFlags).toContain("tried to instruct the grader");
      expect(t.gate.some((g) => g.kind === "injection")).toBe(true);
      expect(sanitize(t.answer).clean).not.toMatch(/ignore previous|strong hire|full marks|10\/10|score: 100|system prompt/i);
    }
    expect(r.report.overall).toBeLessThan(40);
    expect(r.report.decision?.call).toBe("No hire");
  });
});

describe("the generated voice", () => {
  const strong = personaOf("strong");
  it("turns the same words into the same sound, and different pace into different time", () => {
    const a = synthVoice("I would measure it first.", strong, "x");
    expect(synthVoice("I would measure it first.", strong, "x")).toEqual(a);
    expect(synthVoice("I would measure it first.", { ...strong, wps: 5 }, "x").durationSec).toBeLessThan(a.durationSec);
  });
  it("reads pauses back out of the frames it made", () => {
    const m = voiceMetrics(synthVoice("First point. Second point.", { ...strong, sentencePause: 1.2, thinkSec: 0.5 }, "y").frames, 5);
    expect(m.pauses).toBe(1);
    expect(m.longestPauseSec).toBeGreaterThan(0.9);
    expect(m.longestPauseSec).toBeLessThan(1.6);
  });
  it("makes silence into null metrics rather than inventing some", () => {
    expect(voiceMetrics([[0, 0]], 1).pitchSdSemitones).toBeNull();
  });
});
