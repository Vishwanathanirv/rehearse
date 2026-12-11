import { describe, type Provenance } from "@/lib/engine/provenance";
import { TASKS } from "@/lib/engine/tasks";
import type { ScratchPayload } from "@/lib/validation";

const title = (id: string) => TASKS.find((t) => t.id === id)?.title ?? id;

/** What the candidate chose to keep from the scratchpad. Numbers and questions only: the code is not stored. */
export function Scratch({ notes }: { notes: ScratchPayload[] }) {
  const code = notes.filter((n) => n.code).map((n) => n.code!);
  if (!code.length) return null;
  return (
    <section aria-label="Scratchpad" className="mt-10">
      <h2 className="border-b-[1.5px] border-pen/70 pb-2 font-display text-xl font-semibold">Scratchpad</h2>
      <p className="mt-3 text-sm text-muted">What you saved from the scratchpad. Your code is not kept, only these measurements.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {code.map((c, i) => (
          <div key={`c${i}`} className="card p-5 text-sm leading-relaxed">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">
                {title(c.task)}
                <span className="ml-2 text-xs font-normal text-muted">{c.language === "python" ? "Python" : "JavaScript"}</span>
              </span>
              <span className={`font-mono tabular-nums ${c.passed === c.total ? "text-good" : "text-warn"}`}>
                {c.passed} of {c.total} tests
              </span>
            </div>
            {c.growth && (
              <p className="mt-2 text-muted">
                {c.growth.tooFast ? "Too fast to measure at these sizes." : `Grew like ${c.growth.label}${c.growth.slope !== null ? `, slope ${c.growth.slope.toFixed(1)}` : ""}.`}{" "}
                {!c.growth.tooFast && (c.growth.slower ? `A good answer here is ${c.growth.good}.` : `That matches a good answer, ${c.growth.good}.`)}
                {c.growth.stoppedAt ? ` Stopped at ${c.growth.stoppedAt.toLocaleString()} items: one call took over 1.5 s.` : ""}
              </p>
            )}
            {describe(c.provenance as Provenance) && <p className="mt-2 text-xs text-faint">{describe(c.provenance as Provenance)} This describes the editor only, not where text came from. Results come from the candidate&apos;s own browser and are self-reported.</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
