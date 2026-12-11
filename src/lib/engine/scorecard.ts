/**
 * The evidence-anchored scorecard. A score without a quote is not allowed to exist.
 *
 * Every topic carries anchors: verbatim sentences from what the candidate said, stamped [mm:ss].
 * `validateScorecard` re-checks each one against the transcript, so a fabricated or edited quote
 * is rejected rather than shown. The stamp is where the sentence falls in the candidate's
 * answering time (their answers laid end to end), worked out from the answer's duration and the
 * sentence's place in it. It is an estimate of the second, not a recording of it.
 */
import { conceptHit, normalize } from "../interview/analyzer";
import type { AnswerEvaluation, AskedQuestion, Concept } from "../interview/types";
import { interval, statusOf, type Status } from "./band";
import { counterfactual as ladderCounterfactual, nextRung, outcome, rungQuestion, type Ladder, type Rung } from "./ladder";

export type ScoredTurn = {
  question: Pick<AskedQuestion, "id" | "topic" | "kind" | "text" | "concepts">;
  answer: string;
  durationSec: number;
  evaluation: Pick<AnswerEvaluation, "score" | "covered" | "missing">;
  ladder?: Ladder | null;
};

export type Polarity = "positive" | "negative" | "bluff";
export type Anchor = { turn: number; at: number; mmss: string; excerpt: string; polarity: Polarity; note: string };

export type Counterfactual =
  | { kind: "rung"; rung: Rung; asked: string; senior: string }
  | { kind: "concepts"; add: string[]; advice: string };

export type TopicScore = {
  topic: string;
  kind: "technical" | "behavioral";
  /** 0 to 100, the mean of this topic's answers. */
  score: number;
  /** The 80% band, 0 to 1. */
  low: number;
  high: number;
  status: Status;
  answers: number;
  anchors: Anchor[];
  counterfactuals: { turn: number; at: string; said: string; fix: Counterfactual }[];
};

export type Scorecard = { topics: TopicScore[]; unscored: { topic: string; reason: string }[]; seconds: number };

export const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

const MAX_QUOTE = 180;
const WEAK_BELOW = 55;
export const PSEUDO_TRIALS = 3;
const UNSUPPORTED_CAP = 0.45;

type Span = { text: string; start: number };

const isFollowUp = (id: string) => /:probe\d*$/.test(id);
const rootOf = (id: string) => id.replace(/:probe\d*$/, "");

/** Sentences with their position in the original text, so a quote stays a verbatim substring. */
function sentences(text: string): Span[] {
  const out: Span[] = [];
  const re = /[^.?!\n]+[.?!]*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (t.length >= 4) out.push({ text: t.slice(0, MAX_QUOTE), start: m.index + lead });
  }
  return out;
}

const startOf = (turns: ScoredTurn[], i: number) => turns.slice(0, i).reduce((a, t) => a + Math.max(0, t.durationSec), 0);

function anchorFor(turns: ScoredTurn[], turn: number, s: Span, polarity: Polarity, note: string): Anchor {
  const t = turns[turn];
  const frac = t.answer.length ? s.start / t.answer.length : 0;
  const at = startOf(turns, turn) + Math.max(0, t.durationSec) * frac;
  const rounded = +at.toFixed(1);
  return { turn, at: rounded, mmss: mmss(rounded), excerpt: s.text, polarity, note };
}

const labelled = (concepts: readonly Concept[], label: string) => concepts.find((c) => c[0] === label);

export function buildScorecard(turns: ScoredTurn[]): Scorecard {
  // The last turn of each run of turns on one question: where that chain ended.
  const chainEnd = turns.map((t, i) => {
    let j = i;
    while (j + 1 < turns.length && rootOf(turns[j + 1].question.id) === rootOf(t.question.id) && isFollowUp(turns[j + 1].question.id)) j++;
    return j;
  });
  const byTopic = new Map<string, number[]>();
  turns.forEach((t, i) => byTopic.set(t.question.topic, [...(byTopic.get(t.question.topic) ?? []), i]));
  const topics: TopicScore[] = [];
  const unscored: Scorecard["unscored"] = [];
  for (const [topic, idx] of byTopic) {
    const anchors: Anchor[] = [];
    const counterfactuals: TopicScore["counterfactuals"] = [];
    let a = 1;
    let b = 1;
    for (const i of idx) {
      const t = turns[i];
      const sents = sentences(t.answer);
      const followUp = isFollowUp(t.question.id);
      // A claim and the follow-ups it earned are one chain; the chain's last ladder says how it ended.
      const fin = turns[chainEnd[i]].ladder ?? t.ladder ?? undefined;
      const out = outcome(fin);
      const raw = Math.max(0, Math.min(1, t.evaluation.score / 100));
      const p = fin && !out.tightens ? Math.min(raw, UNSUPPORTED_CAP) : raw;
      a += PSEUDO_TRIALS * p;
      b += PSEUDO_TRIALS * (1 - p);
      if (!sents.length) continue;
      const prior = followUp && i > 0 ? turns[i - 1].ladder : undefined;
      const rung = prior ? nextRung(prior) : null;
      if (rung && t.ladder) {
        // An answer to a rung: the evidence is whether it cleared it.
        const cleared = t.ladder.cleared[rung - 1];
        anchors.push(anchorFor(turns, i, sents[0], cleared ? "positive" : "negative", `${cleared ? "Cleared" : "Could not answer"} rung ${rung}: ${rungQuestion(t.ladder.category, rung)}`));
        continue;
      }
      for (const label of t.evaluation.covered.slice(0, 2)) {
        const c = labelled(t.question.concepts, label);
        const hit = c && sents.find((s) => conceptHit(normalize(s.text), c));
        if (hit) anchors.push(anchorFor(turns, i, hit, "positive", `Covers ${label}`));
      }
      if (fin && out.bluffed) {
        const claim = sents.find((s) => s.text.startsWith(fin.claim.slice(0, 20)) || fin.claim.startsWith(s.text.slice(0, 20))) ?? sents[0];
        anchors.push(anchorFor(turns, i, claim, "bluff", `Claimed it, then could not support it at rung ${fin.failedAt}`));
      } else if (t.evaluation.missing.length && !(fin && out.tightens)) {
        anchors.push(anchorFor(turns, i, sents[0], "negative", `Missing: ${t.evaluation.missing.slice(0, 3).join(", ")}`));
      }
      // Answers that were backed up under the ladder are not weak, however short the first line was.
      const weak = out.bluffed || (t.evaluation.score < WEAK_BELOW && !(fin && out.tightens));
      if (weak) {
        const said = sents[0].text;
        const cf = fin ? ladderCounterfactual(fin)[0] : undefined;
        const add = t.evaluation.missing.slice(0, 3);
        const fix: Counterfactual | null = cf
          ? { kind: "rung", rung: cf.rung, asked: cf.asked, senior: cf.senior }
          : add.length
            ? { kind: "concepts", add, advice: `A senior answer would also cover ${add.join(", ")}, say why it chose that approach over the alternative, and give one number.` }
            : null;
        if (fix) counterfactuals.push({ turn: i, at: mmss(startOf(turns, i)), said, fix });
      }
    }
    if (!anchors.length) {
      unscored.push({ topic, reason: "Nothing in the transcript to quote for this topic." });
      continue;
    }
    const { low, high } = interval(a, b);
    const score = Math.round(idx.reduce((s, i) => s + turns[i].evaluation.score, 0) / idx.length);
    topics.push({ topic, kind: turns[idx[0]].question.kind, score, low: +low.toFixed(3), high: +high.toFixed(3), status: statusOf(low, high), answers: idx.length, anchors, counterfactuals });
  }
  topics.sort((x, y) => x.score - y.score);
  return { topics, unscored, seconds: turns.reduce((s, t) => s + Math.max(0, t.durationSec), 0) };
}

export type Check = { ok: boolean; errors: string[] };

/**
 * Re-checks a scorecard against the transcript it claims to come from. Nothing is trusted:
 * each quote must be a verbatim part of the answer it names, stamped inside that answer's time.
 */
export function validateScorecard(card: Scorecard, turns: ScoredTurn[]): Check {
  const errors: string[] = [];
  for (const t of card.topics) {
    if (!t.anchors.length) errors.push(`${t.topic}: scored with no anchor`);
    if (!(t.low <= t.high) || t.low < 0 || t.high > 1) errors.push(`${t.topic}: band is not a valid interval`);
    if (t.score < 0 || t.score > 100) errors.push(`${t.topic}: score out of range`);
    for (const a of t.anchors) {
      const turn = turns[a.turn];
      if (!turn) {
        errors.push(`${t.topic}: anchor names turn ${a.turn}, which does not exist`);
        continue;
      }
      if (turns[a.turn].question.topic !== t.topic) errors.push(`${t.topic}: anchor at ${a.mmss} belongs to ${turn.question.topic}`);
      if (!a.excerpt || !turn.answer.includes(a.excerpt)) errors.push(`${t.topic}: the quote at ${a.mmss} is not in the transcript`);
      const from = startOf(turns, a.turn);
      if (a.at < from - 0.01 || a.at > from + Math.max(0, turn.durationSec) + 0.01) errors.push(`${t.topic}: ${a.mmss} falls outside the answer it quotes`);
      if (a.mmss !== mmss(a.at)) errors.push(`${t.topic}: stamp ${a.mmss} does not match ${a.at}s`);
    }
  }
  return { ok: errors.length === 0, errors };
}
