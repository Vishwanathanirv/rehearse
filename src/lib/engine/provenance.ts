/**
 * How the code got into the editor: typed a few characters at a time, or pasted in a block.
 * It says what happened in the editor and nothing about where pasted text came from, so it is a
 * prompt for a question ("walk me through this"), never a verdict.
 */
export type EditEvent =
  | { t: number; kind: "type"; chars: number }
  | { t: number; kind: "paste"; chars: number }
  | { t: number; kind: "blur" }
  | { t: number; kind: "focus" };

export const PASTE_FLAG = 80;

export type Provenance = {
  typed: number;
  pasted: number;
  pastes: number;
  /** Pastes of PASTE_FLAG characters or more. */
  blocks: number;
  largestPaste: number;
  /** Share of everything that went in which was pasted, 0 to 1. */
  pastedShare: number;
  blurs: number;
  blurredSec: number;
  /** Longest stretch of typing with no gap over two seconds, in characters. */
  longestBurst: number;
  sessionSec: number;
};

export function summarise(events: EditEvent[]): Provenance {
  let typed = 0;
  let pasted = 0;
  let pastes = 0;
  let blocks = 0;
  let largest = 0;
  let blurs = 0;
  let blurredSec = 0;
  let blurAt: number | null = null;
  let burst = 0;
  let longest = 0;
  let lastType = -Infinity;
  for (const e of events) {
    if (e.kind === "type") {
      if (e.t - lastType > 2000) burst = 0;
      burst += e.chars;
      longest = Math.max(longest, burst);
      lastType = e.t;
      typed += e.chars;
    } else if (e.kind === "paste") {
      pasted += e.chars;
      pastes++;
      largest = Math.max(largest, e.chars);
      if (e.chars >= PASTE_FLAG) blocks++;
      burst = 0;
    } else if (e.kind === "blur") {
      blurs++;
      blurAt = e.t;
    } else if (e.kind === "focus" && blurAt !== null) {
      blurredSec += (e.t - blurAt) / 1000;
      blurAt = null;
    }
  }
  const total = typed + pasted;
  const first = events[0]?.t ?? 0;
  const last = events.at(-1)?.t ?? 0;
  return { typed, pasted, pastes, blocks, largestPaste: largest, pastedShare: total ? +(pasted / total).toFixed(2) : 0, blurs, blurredSec: +blurredSec.toFixed(1), longestBurst: longest, sessionSec: +((last - first) / 1000).toFixed(1) };
}

/** One plain sentence, or null when there is nothing to say. */
export function describe(p: Provenance): string | null {
  if (p.typed + p.pasted === 0) return null;
  const parts: string[] = [];
  parts.push(p.blocks ? `${p.blocks} ${p.blocks === 1 ? "block" : "blocks"} of ${PASTE_FLAG}+ characters pasted (largest ${p.largestPaste}), ${Math.round(p.pastedShare * 100)}% of the code` : `typed by hand, ${p.pastes ? `with ${p.pastes} short ${p.pastes === 1 ? "paste" : "pastes"}` : "no pastes"}`);
  if (p.blurs) parts.push(`left the tab ${p.blurs} ${p.blurs === 1 ? "time" : "times"} for ${p.blurredSec} s`);
  const s = parts.join(", ");
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}
