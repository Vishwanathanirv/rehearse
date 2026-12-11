/**
 * Turnaround figures for /rigor: nearest-rank percentiles over what browsers reported. No smoothing and no outlier
 * trimming, because the slow turns are the ones worth seeing.
 */
export type Row = { ackMs: number | null; nextMs: number | null; voice: string };
export type Cell = { n: number; p50: number; p95: number } | null;

/** Nearest-rank percentile of a list. Null for an empty list. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1];
}

const cell = (values: number[]): Cell => (values.length ? { n: values.length, p50: percentile(values, 50)!, p95: percentile(values, 95)! } : null);

/** One line per voice kind, plus all of them together. */
export function summarise(rows: Row[]) {
  const kinds = ["natural", "browser"] as const;
  const out = kinds.map((voice) => {
    const mine = rows.filter((r) => r.voice === voice);
    return { voice, ack: cell(mine.flatMap((r) => (r.ackMs === null ? [] : [r.ackMs]))), next: cell(mine.flatMap((r) => (r.nextMs === null ? [] : [r.nextMs]))) };
  });
  return out;
}

/** Below this many turns a percentile says very little, and the page says so instead of showing it as a result. */
export const MIN_TURNS = 20;
