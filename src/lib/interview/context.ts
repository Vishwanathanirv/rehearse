import { TECHNICAL } from "./bank";
import type { Role } from "./types";

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#.\s]/g, " ").split(/\s+/).filter((w) => w.length > 2);

/**
 * Topics worth asking about, taken from a resume and a job description. A topic scores a point for
 * each of its own words, and each concept word, that appears in the text. Nothing is kept: the
 * text is read here and only the topic names leave.
 */
export function targetsFrom(role: Role, resume: string, jd: string, limit = 5): string[] {
  const text = new Set(words(`${resume}\n${jd}`));
  if (!text.size) return [];
  const jdWords = new Set(words(jd));
  const score = new Map<string, number>();
  for (const q of TECHNICAL[role]) {
    const own = new Set([...words(q.topic), ...q.concepts.flatMap((c) => c.flatMap((x) => words(x)))]);
    let s = 0;
    for (const w of own) if (text.has(w)) s += jdWords.has(w) ? 2 : 1; // the job's own words count double
    if (s) score.set(q.topic, Math.max(score.get(q.topic) ?? 0, s));
  }
  return [...score].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([t]) => t);
}
