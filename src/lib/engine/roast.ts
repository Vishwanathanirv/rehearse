import { rungQuestion, seniorAnswer, type Category, type Rung } from "./ladder";

export type Result = { category: Category; claim: string | null; cleared: [boolean, boolean, boolean]; missed: Rung | null; depth: number };

/** What the card says, kept as plain lines so the copy button and the picture agree. */
export function cardLines(prompt: string, r: Result): string[] {
  const lines = ["How a staff engineer answers this", "", prompt, ""];
  lines.push(r.claim ? `You proposed: ${r.claim}` : "You did not name a concrete change.");
  lines.push(`Rungs cleared: ${r.depth} of 3`, "");
  for (const n of [1, 2, 3] as Rung[]) lines.push(`${n}. ${rungQuestion(r.category, n)}`, `   ${seniorAnswer(r.category, n)}`);
  return lines;
}
