import { describe, expect, it } from "vitest";
import { cardLines } from "../../src/lib/engine/roast";
import { startLadder, climb, outcome } from "../../src/lib/engine/ladder";

describe("the sixty-second answer", () => {
  it("probes a bare claim once, and a reply with a cost climbs the first rung", () => {
    const l = startLadder("I would add an index on user id.")!;
    expect(l.category).toBe("index");
    expect(l.cleared).toEqual([false, false, false]);
    const up = climb(l, "It slows writes and takes extra disk space, so I only index what hot queries filter on.");
    expect(up.cleared[0]).toBe(true);
    expect(outcome(up).depth).toBe(1);
  });
  it("a reply that cannot say the cost ends the ladder there", () => {
    const l = startLadder("I would add an index on user id.")!;
    const down = climb(l, "It makes it faster.");
    expect(down.failedAt).toBe(1);
    expect(outcome(down).bluffed).toBe(true);
  });
  it("the card text carries the prompt, the claim, the count and all three staff lines", () => {
    const lines = cardLines("Why is it slow?", { category: "index", claim: "I would add an index on user id.", cleared: [true, false, false], missed: 2, depth: 1 });
    const text = lines.join("\n");
    expect(text).toContain("How a staff engineer answers this");
    expect(text).toContain("Why is it slow?");
    expect(text).toContain("You proposed: I would add an index on user id.");
    expect(text).toContain("Rungs cleared: 1 of 3");
    expect(text).toContain("1. What does that index cost you on write-heavy traffic?");
    expect(text).toContain("3. What p95 latency drop would you expect on 50 million rows?");
    expect(text).not.toMatch(/https?:/);
  });
  it("says so when no concrete change was named", () => {
    const text = cardLines("Why is it slow?", { category: "index", claim: null, cleared: [false, false, false], missed: 1, depth: 0 }).join("\n");
    expect(text).toContain("You did not name a concrete change.");
  });
});
