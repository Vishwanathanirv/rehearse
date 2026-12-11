import { describe, expect, it } from "vitest";
import { climb, startLadder } from "@/lib/engine/ladder";
import { buildScorecard, mmss, validateScorecard, type ScoredTurn } from "@/lib/engine/scorecard";

const INDEX_CONCEPTS = [["index", "indexes"], ["write cost", "write", "insert"], ["selectivity", "cardinality"]] as const;
const q = (topic: string, concepts: readonly (readonly string[])[] = INDEX_CONCEPTS) => ({ id: topic, topic, kind: "technical" as const, text: "How would you speed up a slow query?", concepts });

const strong: ScoredTurn = {
  question: q("Databases"),
  answer: "Indexes speed up reads on the filtered column. Every insert pays for it, so I keep them narrow. Low cardinality columns are poor candidates.",
  durationSec: 40,
  evaluation: { score: 88, covered: ["index", "write cost", "selectivity"], missing: [] },
};
const weak: ScoredTurn = {
  question: q("Caching", [["ttl", "expire"], ["invalidation"], ["stampede", "thundering"]]),
  answer: "I would use a cache. It makes things fast.",
  durationSec: 60,
  evaluation: { score: 30, covered: [], missing: ["ttl", "invalidation", "stampede"] },
};

describe("the stamp", () => {
  it("formats minutes and seconds", () => {
    expect(mmss(0)).toBe("00:00");
    expect(mmss(59.97)).toBe("00:59");
    expect(mmss(70)).toBe("01:10");
    expect(mmss(3725)).toBe("62:05");
  });
});

describe("anchors", () => {
  it("quote the candidate verbatim, stamped where they fall in the answering time", () => {
    const card = buildScorecard([strong, weak]);
    const db = card.topics.find((t) => t.topic === "Databases")!;
    const first = db.anchors.find((a) => a.note === "Covers index")!;
    expect(first.excerpt).toBe("Indexes speed up reads on the filtered column.");
    expect(first.at).toBe(0);
    expect(first.mmss).toBe("00:00");
    const second = db.anchors.find((a) => a.note === "Covers write cost")!;
    expect(strong.answer.includes(second.excerpt)).toBe(true);
    // "Every insert pays..." starts at character 47 of 135: 47/135 of 40 s is 13.9 s.
    expect(second.at).toBeCloseTo((strong.answer.indexOf("Every insert") / strong.answer.length) * 40, 1);
  });
  it("count the second turn from the end of the first", () => {
    const card = buildScorecard([strong, weak]);
    const cache = card.topics.find((t) => t.topic === "Caching")!;
    const neg = cache.anchors.find((a) => a.polarity === "negative")!;
    expect(neg.at).toBe(40);
    expect(neg.mmss).toBe("00:40");
    expect(neg.excerpt).toBe("I would use a cache.");
    expect(neg.note).toBe("Missing: ttl, invalidation, stampede");
  });
  it("leave a topic unscored when there is nothing to quote", () => {
    const mute: ScoredTurn = { ...weak, answer: "", question: q("Silence") };
    const card = buildScorecard([strong, mute]);
    expect(card.topics.map((t) => t.topic)).toEqual(["Databases"]);
    expect(card.unscored).toEqual([{ topic: "Silence", reason: "Nothing in the transcript to quote for this topic." }]);
  });
});

describe("validation", () => {
  const turns = [strong, weak];
  it("passes an honest scorecard", () => {
    expect(validateScorecard(buildScorecard(turns), turns)).toEqual({ ok: true, errors: [] });
  });
  it("rejects a quote that is not in the transcript", () => {
    const card = buildScorecard(turns);
    card.topics[0].anchors[0].excerpt = "I have ten years of Kubernetes experience.";
    const r = validateScorecard(card, turns);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/not in the transcript/);
  });
  it("rejects a score with no anchor", () => {
    const card = buildScorecard(turns);
    card.topics[0].anchors = [];
    expect(validateScorecard(card, turns).errors).toContain(`${card.topics[0].topic}: scored with no anchor`);
  });
  it("rejects a stamp outside the answer it quotes", () => {
    const card = buildScorecard(turns);
    const a = card.topics.find((t) => t.topic === "Databases")!.anchors[0];
    a.at = 500;
    a.mmss = mmss(500);
    expect(validateScorecard(card, turns).errors.some((e) => /outside the answer/.test(e))).toBe(true);
  });
  it("rejects an anchor that names a turn that does not exist, or the wrong topic", () => {
    const card = buildScorecard(turns);
    card.topics[0].anchors[0].turn = 9;
    expect(validateScorecard(card, turns).errors.some((e) => /does not exist/.test(e))).toBe(true);
    const card2 = buildScorecard(turns);
    card2.topics[0].anchors[0].turn = card2.topics[0].topic === "Caching" ? 0 : 1;
    expect(validateScorecard(card2, turns).errors.some((e) => /belongs to/.test(e))).toBe(true);
  });
  it("rejects a band that is not an interval, or a stamp that does not match its second", () => {
    const card = buildScorecard(turns);
    card.topics[0].low = 0.9;
    card.topics[0].high = 0.2;
    expect(validateScorecard(card, turns).errors.some((e) => /not a valid interval/.test(e))).toBe(true);
    const card2 = buildScorecard(turns);
    card2.topics[0].anchors[0].mmss = "09:99";
    expect(validateScorecard(card2, turns).errors.some((e) => /does not match/.test(e))).toBe(true);
  });
});

describe("the band and the ladder", () => {
  const bluff = (ladderOk: boolean): ScoredTurn => {
    let l = startLadder("I would add an index on user id.")!;
    l = climb(l, ladderOk ? "It costs write speed." : "It is faster, I think.");
    if (ladderOk) l = climb(l, "It is ignored on low cardinality columns.");
    return { question: q("Databases"), answer: "I would add an index on user id.", durationSec: 20, evaluation: { score: 90, covered: ["index"], missing: [] }, ladder: l };
  };
  const five = (ok: boolean) => Array.from({ length: 5 }, () => bluff(ok));
  it("does not let a bluffed topic read as strong, though every answer scored 90", () => {
    const honest = buildScorecard(five(true)).topics[0];
    const hollow = buildScorecard(five(false)).topics[0];
    expect(honest.status).toBe("strong");
    expect(hollow.status).not.toBe("strong");
    expect(hollow.low).toBeLessThan(honest.low);
  });
  it("anchors the bluff to the claim and says which rung failed", () => {
    const card = buildScorecard(five(false));
    const a = card.topics[0].anchors.find((x) => x.polarity === "bluff")!;
    expect(a.excerpt).toBe("I would add an index on user id.");
    expect(a.note).toBe("Claimed it, then could not support it at rung 1");
  });
  it("offers what a senior says at the rung that was missed", () => {
    const cf = buildScorecard([bluff(false)]).topics[0].counterfactuals[0];
    expect(cf.fix).toMatchObject({ kind: "rung", rung: 1, asked: "What does that index cost you on write-heavy traffic?" });
    expect((cf.fix as { senior: string }).senior).toMatch(/extra work on each insert/);
  });
  it("offers the missing concepts for a weak answer with no claim", () => {
    const cf = buildScorecard([weak]).topics[0].counterfactuals[0];
    expect(cf.fix).toMatchObject({ kind: "concepts", add: ["ttl", "invalidation", "stampede"] });
    expect(cf.at).toBe("00:00");
    expect(cf.said).toBe("I would use a cache.");
  });
  it("passes validation with ladders in it", () => {
    const t = five(false);
    expect(validateScorecard(buildScorecard(t), t).ok).toBe(true);
  });
});
