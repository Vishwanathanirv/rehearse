/**
 * One answer, evaluated. The live interview and the recorded replays both call this, so a replay
 * can never show something the interview would not do. Pure: no database, no model.
 */
import { scoreAnswer } from "../interview/analyzer";
import type { AnswerEvaluation, AskedQuestion } from "../interview/types";
import type { VideoMetrics } from "../video/analysis";
import type { VoiceMetrics } from "../voice/prosody";
import { gate, type Gated } from "./gatekeeper";
import { climb, counterfactual, nextQuestion, nextRung, outcome, startLadder, type Ladder } from "./ladder";

export type TurnEval = {
  /** The rules grade, with the gatekeeper's findings and the ladder's advice folded in. */
  rules: AnswerEvaluation;
  ladder?: Ladder;
  /** The next rung to ask, if the claim is still being climbed. */
  ladderText: string | null;
  /** What the gatekeeper did. `gate.clean` is the only text a model may read. */
  gate: Gated;
};

export function evaluateTurn(q: AskedQuestion, answer: string, durationSec: number, prior: Ladder | undefined, voice?: VoiceMetrics, video?: VideoMetrics): TurnEval {
  const g = gate(answer);
  const rules = scoreAnswer(q, answer, durationSec, voice, video);
  // A claim like "I would add an index" earns up to three follow-ups, each one rung deeper.
  const ladder = q.isFollowUp && prior && nextRung(prior) ? climb(prior, g.clean) : (startLadder(g.clean) ?? undefined);
  // A rung answer is short on purpose, so it is graded on the one thing asked: did it clear the rung.
  if (q.isFollowUp && prior && ladder && ladder !== prior) {
    const rung = nextRung(prior);
    if (rung) {
      const cleared = ladder.cleared[rung - 1];
      const score = cleared ? Math.max(rules.score, 70 + 8 * rung) : Math.min(rules.score, 38);
      rules.score = score;
      rules.breakdown = { ...rules.breakdown, content: score, depth: score };
      rules.missing = [];
      rules.covered = cleared ? [`rung ${rung}`] : [];
      rules.improvements = cleared ? [] : rules.improvements;
    }
  }
  if (g.injected) rules.redFlags = [...(rules.redFlags ?? []), "tried to instruct the grader"];
  if (ladder && outcome(ladder).bluffed) {
    const cf = counterfactual(ladder)[0];
    if (cf) rules.improvements = [...rules.improvements, `You named the technique but could not back it up. Be ready for: ${cf.asked}`];
  }
  return { rules, ladder, ladderText: ladder ? nextQuestion(ladder) : null, gate: g };
}
