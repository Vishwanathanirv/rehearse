/**
 * The 80% band around a skill estimate. Each topic is a Beta posterior over "probability of a
 * strong answer"; a normal approximation is plenty for the band, and one shared implementation
 * keeps the practice log and the report from ever disagreeing.
 */
export const Z80 = 1.2816;

export function interval(a: number, b: number, z = Z80) {
  const mean = a / (a + b);
  const sd = Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1)));
  return { mean, low: Math.max(0, mean - z * sd), high: Math.min(1, mean + z * sd) };
}

/** Strong only when even the pessimistic end is good; weak when even the optimistic end is poor. */
export const STRONG_LINE = 0.62;
export const WEAK_LINE = 0.58;
export type Status = "weak" | "developing" | "strong";
export const statusOf = (low: number, high: number): Status => (high < WEAK_LINE ? "weak" : low > STRONG_LINE ? "strong" : "developing");
