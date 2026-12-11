import { outcome, type Ladder } from "./ladder";
import type { Evidence } from "../interview/mastery";

type Row = { interviewId: string; idx: number; questionId: string; score: number; at: number; ladder?: Ladder | null };

const rootOf = (id: string) => id.replace(/:probe\d*$/, "");

/**
 * Turns stored answers into evidence for the mastery model. A question and the follow-ups the
 * ladder asked about it are one chain; the chain's last ladder state says whether the claim was
 * ever supported, and that verdict applies to every answer in the chain.
 */
export function evidenceFrom(rows: Row[]): Evidence[] {
  const last = new Map<string, Ladder>();
  for (const r of [...rows].sort((a, b) => (a.interviewId === b.interviewId ? a.idx - b.idx : a.at - b.at))) {
    if (r.ladder) last.set(`${r.interviewId}:${rootOf(r.questionId)}`, r.ladder);
  }
  return rows.map((r) => {
    const l = last.get(`${r.interviewId}:${rootOf(r.questionId)}`);
    return { questionId: r.questionId, score: r.score, at: r.at, ...(l ? { ladder: { tightens: outcome(l).tightens } } : {}) };
  });
}
