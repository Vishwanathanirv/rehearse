import { describe, expect, it } from "vitest";
import { climb, counterfactual, findClaim, nextQuestion, nextRung, outcome, rungCleared, startLadder } from "@/lib/engine/ladder";

const BARE = "I would add an index on user id.";

describe("the claim", () => {
  it("finds a bare architectural claim and the sentence that makes it", () => {
    const c = findClaim("We had slow queries. I would add an index on user id. Then it works.");
    expect(c?.category).toBe("index");
    expect(c?.text).toBe("I would add an index on user id.");
  });
  it("ignores an answer with no claim", () => {
    expect(findClaim("I enjoy working with my team and I like clear goals.")).toBeNull();
    expect(startLadder("I enjoy working with my team and I like clear goals.")).toBeNull();
  });
  it("ignores empty and tiny answers", () => {
    expect(findClaim("")).toBeNull();
    expect(findClaim("index")).toBeNull();
  });
});

describe("the ladder, on the example from the homepage", () => {
  it("opens with the cost of the index", () => {
    const l = startLadder(BARE)!;
    expect(l.category).toBe("index");
    expect(l.cleared).toEqual([false, false, false]);
    expect(nextRung(l)).toBe(1);
    expect(nextQuestion(l)).toBe("What does that index cost you on write-heavy traffic?");
  });
  it("moves to the failure mode once the cost is named, then to the number", () => {
    let l = startLadder(BARE)!;
    l = climb(l, "It slows down inserts and updates, and it takes extra storage.");
    expect(l.cleared).toEqual([true, false, false]);
    expect(nextQuestion(l)).toBe("When would Postgres ignore that index completely?");
    l = climb(l, "If the column has low cardinality, or the query wraps it in a function.");
    expect(l.cleared).toEqual([true, true, false]);
    expect(nextQuestion(l)).toBe("What p95 latency drop would you expect on 50 million rows?");
    l = climb(l, "p95 would drop from about 800 ms to 20 ms.");
    expect(l.cleared).toEqual([true, true, true]);
    expect(nextQuestion(l)).toBeNull();
    expect(outcome(l)).toEqual({ depth: 3, tightens: true, bluffed: false });
  });
  it("credits rungs the first answer already clears, so nobody is asked what they just said", () => {
    const l = startLadder("I would add an index on user id, but it slows every write and costs storage.")!;
    expect(l.cleared).toEqual([true, false, false]);
    expect(nextRung(l)).toBe(2);
  });
  it("stops at the first rung that is not cleared, and calls it a bluff below rung 2", () => {
    let l = startLadder(BARE)!;
    l = climb(l, "It would just make it faster, I think.");
    expect(l.failedAt).toBe(1);
    expect(nextQuestion(l)).toBeNull();
    expect(outcome(l)).toEqual({ depth: 0, tightens: false, bluffed: true });
    expect(climb(l, "It slows writes.")).toBe(l);
  });
  it("a failure at rung 3 is not a bluff, and still tightens", () => {
    let l = startLadder(BARE)!;
    l = climb(l, "It costs write speed and storage.");
    l = climb(l, "It is skipped when the column has low cardinality.");
    l = climb(l, "A lot faster, probably.");
    expect(l.failedAt).toBe(3);
    expect(outcome(l)).toEqual({ depth: 2, tightens: true, bluffed: false });
  });
  it("a hint stops the band from tightening, however deep the candidate got", () => {
    let l = startLadder(BARE)!;
    l = climb(l, "It costs write speed.", { hinted: true });
    l = climb(l, "It is ignored on low cardinality columns.");
    expect(outcome(l)).toEqual({ depth: 2, tightens: false, bluffed: false });
  });
  it("a figure with no reason behind it does not skip the ladder", () => {
    const l = startLadder("I would add an index and it will be 20 ms.")!;
    expect(l.cleared).toEqual([false, false, false]);
  });
  it("a long reasoned answer that already shows the cost needs no ladder", () => {
    const long = "I would add an index on user id because the query filters on it, which means the planner can seek instead of scanning the whole table. " + "It does cost something on writes, since every insert has to update the tree, and ".repeat(2) + "so I would first check how write-heavy the table is, look at how the query is actually written, and keep the index narrow so it stays small and cheap to maintain over time.";
    expect(startLadder(long)).toBeNull();
  });
  it("is deterministic", () => {
    expect(startLadder(BARE)).toEqual(startLadder(BARE));
  });
});

describe("other claims", () => {
  it("asks the cache question about stale data", () => {
    const l = startLadder("I would put Redis in front of it.")!;
    expect(l.category).toBe("cache");
    expect(nextQuestion(l)).toBe("What are you giving up by serving from a cache instead of the source?");
  });
  it("asks the queue question about a crashing consumer at rung 2", () => {
    const l = climbTo2("queue", "We could use Kafka.", "It adds latency and another system to run.");
    expect(nextQuestion(l)).toBe("What happens to a message when the consumer crashes halfway through?");
  });
  it("falls back to the general ladder for a named tool", () => {
    const l = startLadder("We used Docker for that.")!;
    expect(l.category).toBe("tool");
    expect(nextQuestion(l)).toBe("Why that over the alternatives?");
  });
});

describe("the detectors", () => {
  it("only clear a rung with words that belong to it", () => {
    expect(rungCleared("index", 1, "It slows writes")).toBe(true);
    expect(rungCleared("index", 1, "It is fast")).toBe(false);
    expect(rungCleared("index", 2, "It is skipped on low cardinality")).toBe(true);
    expect(rungCleared("index", 3, "about 20 ms")).toBe(true);
    expect(rungCleared("index", 3, "much faster")).toBe(false);
  });
});

describe("the counterfactual", () => {
  it("offers what a senior says at the first rung that was missed", () => {
    let l = startLadder(BARE)!;
    l = climb(l, "It costs write speed.");
    l = climb(l, "Not sure.");
    const c = counterfactual(l);
    expect(c).toHaveLength(1);
    expect(c[0].rung).toBe(2);
    expect(c[0].asked).toBe("When would Postgres ignore that index completely?");
    expect(c[0].senior).toMatch(/low selectivity/);
  });
  it("has nothing to add when every rung was cleared", () => {
    let l = startLadder(BARE)!;
    l = climb(l, "It costs write speed.");
    l = climb(l, "Ignored on low cardinality.");
    l = climb(l, "from 800 ms to 20 ms");
    expect(counterfactual(l)).toEqual([]);
  });
});

function climbTo2(_c: string, claim: string, rung1: string) {
  return climb(startLadder(claim)!, rung1);
}
