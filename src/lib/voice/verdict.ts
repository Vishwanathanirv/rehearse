import type { VoiceMetrics } from "./prosody";

/** Standard deviation of pitch in Hz across the voiced frames, or null when there is too little to say. */
export function pitchSpreadHz(trace: { f0: number | null; speech: boolean }[]): number | null {
  const f = trace.filter((x) => x.speech && x.f0).map((x) => x.f0!);
  if (f.length < 10) return null;
  const mean = f.reduce((a, b) => a + b, 0) / f.length;
  return Math.round(Math.sqrt(f.reduce((a, b) => a + (b - mean) ** 2, 0) / f.length));
}

export type Heard = {
  metrics: VoiceMetrics;
  spreadHz: number | null;
  /** Words a minute, and whether the words were counted (speech recognition) or only estimated from syllables. */
  wpm: number | null;
  counted: boolean;
  fillers: { count: number; words: number } | null;
};

const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** One sentence from the numbers, with nothing in it the numbers do not say. */
export function acousticVerdict(h: Heard): string | null {
  const m = h.metrics;
  const parts: string[] = [];
  if (h.wpm !== null) {
    const kind = h.wpm < 110 ? "slow" : h.wpm > 170 ? "fast" : "steady";
    parts.push(`${kind} pace, about ${h.wpm} words a minute${h.counted ? "" : " (estimated)"}`);
  }
  if (m.pitchSdSemitones !== null) {
    const hz = h.spreadHz !== null ? ` (±${h.spreadHz} Hz)` : "";
    parts.push(m.monotone ? `flat pitch${hz}` : m.pitchSdSemitones > 4 ? `very lively pitch${hz}` : `varied pitch${hz}`);
  }
  if (!parts.length) return null;
  parts.push(m.pauses === 0 ? "no pauses over 0.6 s" : `${m.pauses} ${m.pauses === 1 ? "pause" : "pauses"} over 0.6 s, the longest ${m.longestPauseSec} s`);
  if (h.fillers) parts.push(h.fillers.count === 0 ? "no filler words" : `${h.fillers.count} filler ${h.fillers.count === 1 ? "word" : "words"} in ${h.fillers.words}`);
  const s = list(parts);
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}
