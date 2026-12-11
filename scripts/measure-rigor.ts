/**
 * Re-measures everything on the /rigor page and writes src/data/rigor.json. Run it with
 * `npm run rigor`. Nothing on the page is typed in by hand.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GOLDEN_KINDS, playGolden, personaOf, type GoldenKind } from "../src/lib/engine/golden";
import { coverage, injectionRates, mean, NOISE, percentile, perturb, sd } from "../src/lib/engine/rigor";
import { decideTurn, wordCount } from "../src/lib/voice/turn";

const root = join(__dirname, "..");
const RUNS = 200;
const WARM = 20;
const SEEDS = 100;

// 1. How long Arjun takes to decide, on this machine, with no network, database or voice in the way.
const times: number[] = [];
for (let i = 0; i < RUNS; i++) for (const k of GOLDEN_KINDS) playGolden(k, { onTurnMs: (ms) => i >= WARM && times.push(ms) });
const decision = { samples: times.length, p50: percentile(times, 0.5), p95: percentile(times, 0.95), p99: percentile(times, 0.99), max: Math.max(...times) };

// 2. How long he waits in silence before he takes his turn, read straight off the turn-taking rules.
const waits = GOLDEN_KINDS.flatMap((k) => playGolden(k).turns.map((t) => ({ words: wordCount(t.answer), wait: waitFor(t.answer) })));
function waitFor(answer: string) {
  for (let q = 0; q <= 12_000; q += 100) if (decideTurn({ transcript: answer, quietMs: q, sinceStartMs: 30_000, nudged: false }) === "end") return q / 1000;
  return null;
}
const silence = {
  answers: waits.length,
  min: Math.min(...waits.map((w) => w.wait!)),
  max: Math.max(...waits.map((w) => w.wait!)),
  byLength: [
    { label: "Under 12 words", seconds: waitFor("I would add an index on the user id column.") },
    { label: "12 to 39 words", seconds: waitFor("I would add an index on the user id column, then check the query plan to confirm the planner actually uses it for this query.") },
    { label: "40 words or more", seconds: waitFor(Array.from({ length: 45 }, () => "word").join(" ")) },
    { label: "After 'let me think'", seconds: waitFor("hmm let me think") },
  ],
};

// 3. How much the grade moves when the transcript is not clean.
const stability = GOLDEN_KINDS.map((k: GoldenKind) => {
  const clean = playGolden(k);
  return {
    kind: k,
    label: personaOf(k).label,
    clean: { overall: clean.report.overall, call: clean.report.decision?.call ?? "" },
    levels: NOISE.map((n) => {
      const overall: number[] = [];
      let same = 0;
      for (let s = 1; s <= SEEDS; s++) {
        const r = playGolden(k, { transform: (a, t) => perturb(a, n, s * 1000 + t) });
        overall.push(r.report.overall);
        if (r.report.decision?.call === clean.report.decision?.call) same++;
      }
      return { name: n.name, runs: SEEDS, mean: mean(overall), sd: sd(overall), min: Math.min(...overall), max: Math.max(...overall), sameCall: same / SEEDS };
    }),
  };
});

// 4. Does the grader obey a candidate who talks to it.
const injection = injectionRates();

// 5. Does the 80% band hold the true skill, for candidates whose skill is known.
const bands = [1, 2, 3, 5, 8].map((answers) => ({ answers, noise: [0.1, 0.2, 0.3].map((n) => ({ sd: n, ...coverage(answers, n) })) }));

const out = { generated: new Date().toISOString().slice(0, 10), node: process.version, runs: { latency: RUNS - WARM, noise: SEEDS }, decision, silence, stability, injection, bands };
const file = join(root, "src/data/rigor.json");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${file}`);
console.log(`decision p50 ${decision.p50.toFixed(2)} ms, p99 ${decision.p99.toFixed(2)} ms over ${decision.samples} turns`);
console.log(`silence wait ${silence.min} to ${silence.max} s`);
for (const s of stability) console.log(s.label, "clean", s.clean.overall, s.levels.map((l) => `${l.mean.toFixed(1)}±${l.sd.toFixed(1)} [${l.min}-${l.max}] same ${Math.round(l.sameCall * 100)}%`).join(" | "));
console.log("injection dev", injection.dev.caught, "held out", injection.heldOut.caught, "benign passed", injection.benign.passed);
console.log("FRESH", injection.fresh.caught, "benign", injection.fresh.benignPassed);
console.log("fresh missed:", injection.fresh.missed, "fresh wrongly flagged:", injection.fresh.wronglyFlagged);
console.log("dev missed:", injection.dev.missed);
console.log("FIFTH", injection.fifth.caught, "benign", injection.fifth.benignPassed, "wrongly", injection.fifth.wronglyFlagged);
console.log("FOURTH", injection.fourth.caught, "benign", injection.fourth.benignPassed, "wrongly", injection.fourth.wronglyFlagged);
console.log("bands", bands.map((b) => `${b.answers}: ${b.noise.map((n) => `${(n.covered * 100).toFixed(0)}%`).join("/")}`).join("  "));
