/**
 * Growth class from measured run times.
 *
 * Time a solution at a few input sizes, then ask which growth curve explains the numbers best.
 * The fit is in log space, so a 3% error at 50,000 items counts the same as a 3% error at 100,
 * and a constant factor never matters, only the shape. It is a measurement of this code on this
 * machine in this browser tab, so it names a class only when one clearly beats the others.
 */
export type Sample = { n: number; ms: number };

export const CLASSES = [
  { id: "1", label: "O(1)", f: () => 1 },
  { id: "log", label: "O(log n)", f: (n: number) => Math.log2(n) },
  { id: "n", label: "O(n)", f: (n: number) => n },
  { id: "nlog", label: "O(n log n)", f: (n: number) => n * Math.log2(n) },
  { id: "n2", label: "O(n²)", f: (n: number) => n * n },
  { id: "n3", label: "O(n³)", f: (n: number) => n * n * n },
] as const;
export type ClassId = (typeof CLASSES)[number]["id"];

/** Per-call times under this are timer noise, not signal. Calls this quick are timed in batches. */
export const FLOOR_MS = 0.001;

export type Fit = {
  best: ClassId;
  label: string;
  /** Root-mean-square error of each class in log space; lower is a better fit. */
  errors: Record<ClassId, number>;
  /** True when the best class clearly beats the next simpler-or-equal alternatives. */
  confident: boolean;
  /** Slope of log time against log size across the larger sizes: about 1 for linear, 2 for quadratic. */
  slope: number | null;
  points: number;
  /** Every run finished under the timer floor, so no growth could be seen at these sizes. */
  tooFast: boolean;
};

/** Least-squares slope of log(ms) on log(n). */
function slopeOf(s: Sample[]): number | null {
  if (s.length < 2) return null;
  const xs = s.map((p) => Math.log(p.n));
  const ys = s.map((p) => Math.log(Math.max(p.ms, FLOOR_MS)));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const num = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return den === 0 ? null : num / den;
}

export function fitGrowth(samples: Sample[]): Fit | null {
  const s = samples.filter((p) => p.n > 1 && Number.isFinite(p.ms)).sort((a, b) => a.n - b.n);
  if (s.length < 3) return null;
  const ly = s.map((p) => Math.log(Math.max(p.ms, FLOOR_MS)));
  // A reading under the timer floor only says "at most this", so it can penalise a curve that
  // predicts more, but it cannot pull the constant factor either way.
  const seen = s.map((p) => p.ms >= FLOOR_MS);
  if (seen.filter(Boolean).length < 2) {
    // Nothing grew enough to read: at these sizes it is as good as constant, and the page says so.
    if (seen.some(Boolean) || s.every((p) => p.ms < FLOOR_MS))
      return { best: "1", label: "O(1)", errors: { "1": 0, log: 0, n: 0, nlog: 0, n2: 0, n3: 0 }, confident: false, slope: null, points: s.length, tooFast: true };
    return null;
  }
  const errors = {} as Record<ClassId, number>;
  for (const c of CLASSES) {
    const lf = s.map((p) => Math.log(c.f(p.n)));
    const idx = s.map((_, i) => i).filter((i) => seen[i]);
    // The best constant factor in log space is the mean gap, so the error is what is left over.
    const a = idx.reduce((acc, i) => acc + (ly[i] - lf[i]), 0) / idx.length;
    const sq = s.reduce((acc, _p, i) => acc + (seen[i] ? (ly[i] - lf[i] - a) ** 2 : Math.max(0, lf[i] + a - ly[i]) ** 2), 0);
    errors[c.id] = Math.sqrt(sq / s.length);
  }
  // Prefer the simplest class that is nearly as good as the best: noise should not buy a higher power.
  const ranked = [...CLASSES].sort((a, b) => errors[a.id] - errors[b.id]);
  const lowest = errors[ranked[0].id];
  const near = CLASSES.filter((c) => errors[c.id] <= lowest + 0.12);
  const best = near[0];
  const rival = CLASSES.filter((c) => c.id !== best.id && errors[c.id] <= errors[best.id] + 0.25 && CLASSES.indexOf(c) !== CLASSES.indexOf(best));
  // n and n log n are close for any practical range; call that out rather than pretend to tell them apart.
  const pair = (a: ClassId, b: ClassId) => (best.id === a && rival.some((r) => r.id === b)) || (best.id === b && rival.some((r) => r.id === a));
  const confident = rival.length === 0 || (rival.length === 1 && pair("n", "nlog") && false);
  const big = s.filter((p) => p.ms >= FLOOR_MS * 4);
  return { best: best.id, label: best.label, errors, confident, slope: slopeOf(big.length >= 3 ? big : s.slice(-3)), points: s.length, tooFast: false };
}

/** The sizes to try, smallest first. Stops early when a run is too slow to keep going. */
export const SIZES = [100, 1_000, 10_000, 50_000] as const;
