import { STRONG_LINE } from "@/lib/engine/band";
import type { Scorecard, TopicScore } from "@/lib/engine/scorecard";

const TONE = { weak: "text-bad", developing: "text-warn", strong: "text-good" } as const;
const MARK = { positive: "text-good", negative: "text-warn", bluff: "text-bad" } as const;

/** The 80% band on a 0 to 100 track, with the line a topic has to clear to count as strong. */
function Band({ low, high }: { low: number; high: number }) {
  return (
    <div className="relative mt-2 h-2 rounded-full bg-surface-2" role="img" aria-label={`Between ${Math.round(low * 100)} and ${Math.round(high * 100)} out of 100, most likely`}>
      <div className="absolute inset-y-0 rounded-full bg-pen/70" style={{ left: `${low * 100}%`, width: `${Math.max(1, (high - low) * 100)}%` }} />
      <div className="absolute -inset-y-1 w-px bg-ink/50" style={{ left: `${STRONG_LINE * 100}%` }} aria-hidden="true" />
    </div>
  );
}

function Topic({ t }: { t: TopicScore }) {
  return (
    <details className="card group" open={t.status !== "strong"}>
      <summary className="cursor-pointer list-none p-5">
        <div className="flex items-baseline justify-between gap-4">
          <span className="font-medium">{t.topic}</span>
          <span className="font-mono text-sm tabular-nums">
            <span className={TONE[t.status]}>{t.status}</span>
            <span className="ml-3 text-muted">
              {Math.round(t.low * 100)} to {Math.round(t.high * 100)}
            </span>
          </span>
        </div>
        <Band low={t.low} high={t.high} />
      </summary>
      <div className="border-t border-line px-5 pb-5 pt-4">
        <ul className="space-y-3">
          {t.anchors.map((a, i) => (
            <li key={i} className="grid grid-cols-[auto_1fr] gap-x-3 text-sm leading-relaxed">
              <span className={`font-mono tabular-nums ${MARK[a.polarity]}`}>[{a.mmss}]</span>
              <span>
                <q className="text-ink">{a.excerpt}</q>
                <span className="mt-0.5 block text-xs text-muted">{a.note}</span>
              </span>
            </li>
          ))}
        </ul>
        {t.counterfactuals.map((c, i) => (
          <div key={i} className="mt-5 rounded-xl bg-surface-2 p-4 text-sm leading-relaxed">
            <div className="font-mono text-xs text-muted">[{c.at}] You said</div>
            <p className="mt-1">{c.said}</p>
            <div className="mt-3 text-xs font-medium uppercase tracking-wider text-good">How a senior candidate answers this</div>
            {c.fix.kind === "rung" ? (
              <>
                <p className="mt-1 text-muted">{c.fix.asked}</p>
                <p className="mt-1">{c.fix.senior}</p>
              </>
            ) : (
              <p className="mt-1">{c.fix.advice}</p>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}

export function Evidence({ card }: { card: Scorecard }) {
  if (!card.topics.length) return null;
  return (
    <section aria-labelledby="evidence" className="mt-10">
      <h2 id="evidence" className="border-b-[1.5px] border-pen/70 pb-2 font-display text-xl font-semibold tracking-tight">
        Evidence
      </h2>
      <p className="mt-3 text-sm text-muted">Each topic rests on your own words, stamped where they fall in your answering time. The bar is a range, not a point: the line marks where a topic counts as strong.</p>
      <div className="mt-4 space-y-3">
        {card.topics.map((t) => (
          <Topic key={t.topic} t={t} />
        ))}
      </div>
      {card.unscored.length > 0 && <p className="mt-3 text-xs text-faint">Not scored, nothing to quote: {card.unscored.map((u) => u.topic).join(", ")}.</p>}
    </section>
  );
}
