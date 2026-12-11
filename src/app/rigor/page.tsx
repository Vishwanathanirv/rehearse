import { AppHeader } from "@/components/AppHeader";
import { SiteFooter } from "@/components/SiteFooter";
import data from "@/data/rigor.json";
import { gte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { MIN_TURNS, summarise, type Row } from "@/lib/engine/timings";

export const metadata = { title: "Rigor" };
// The call timings come from the database, so this page is built when it is opened.
export const dynamic = "force-dynamic";

const DAYS = 30;
async function callTimings(): Promise<{ rows: Row[]; ok: boolean }> {
  try {
    const db = await getDb();
    const since = new Date(Date.now() - DAYS * 86_400_000);
    const rows = await db.select({ ackMs: schema.turnTimings.ackMs, nextMs: schema.turnTimings.nextMs, voice: schema.turnTimings.voice }).from(schema.turnTimings).where(gte(schema.turnTimings.at, since)).limit(20_000);
    return { rows, ok: true };
  } catch {
    return { rows: [], ok: false };
  }
}

const ms = (x: number) => (x < 1 ? x.toFixed(2) : x.toFixed(1));
const pct = (hit: number, of: number) => `${Math.round((hit / of) * 100)}%`;

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section aria-label={title} className="card p-6 sm:p-7">
    <h2 className="font-display text-xl font-semibold">{title}</h2>
    {children}
  </section>
);
const Note = ({ children }: { children: React.ReactNode }) => <p className="mt-4 max-w-[44rem] text-sm leading-relaxed text-muted">{children}</p>;
const Big = ({ label, value, unit, tone }: { label: string; value: string; unit?: string; tone?: string }) => (
  <div>
    <div className="text-sm text-muted">{label}</div>
    <span className={`font-display text-3xl font-semibold tabular-nums ${tone ?? "text-pen"}`}>{value}</span>
    {unit && <span className="ml-1 text-sm text-muted">{unit}</span>}
  </div>
);

const sec = (x: number) => `${(x / 1000).toFixed(1)} s`;

export default async function Rigor() {
  const calls = await callTimings();
  const timing = summarise(calls.rows);
  const turns = calls.rows.length;
  const d = data;
  const inj = d.injection;
  const shift = Math.max(...d.stability.map((s) => Math.abs(s.levels[0].mean - s.clean.overall)));
  const worst = [...d.stability].sort((a, b) => b.levels.at(-1)!.sd - a.levels.at(-1)!.sd)[0];
  const cover = (sd: number) => d.bands.flatMap((b) => b.noise.filter((n) => n.sd === sd).map((n) => n.covered));
  const range = (xs: number[]) => `${Math.round(Math.min(...xs) * 100)} to ${Math.round(Math.max(...xs) * 100)}%`;
  const freshRate = inj.fifth.caught.hit / inj.fifth.caught.of;
  const tuned = { hit: inj.heldOut.caught.hit + inj.fourth.caught.hit, of: inj.heldOut.caught.of + inj.fourth.caught.of };
  const benignAll = { hit: inj.benign.passed.hit + inj.fresh.benignPassed.hit + inj.fourth.benignPassed.hit + inj.fifth.benignPassed.hit, of: inj.benign.passed.of + inj.fresh.benignPassed.of + inj.fourth.benignPassed.of + inj.fifth.benignPassed.of };

  return (
    <div className="sheet graph-paper min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <p className="eyebrow">Measured on {d.generated}</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">How well Arjun holds up</h1>
        <p className="mt-2 max-w-[44rem] text-muted">
          One script, <code className="font-mono text-[0.9em]">npm run rigor</code>, produces every figure and writes the file this page reads. The sentences it tests with, the scripted candidates and the notes around the numbers were written by hand.
        </p>

        <div className="mt-8 grid gap-6">
          <Card title="Decision speed">
            <div className="mt-4 grid grid-cols-3 gap-6 sm:max-w-md">
              <Big label="p50" value={ms(d.decision.p50)} unit="ms" />
              <Big label="p95" value={ms(d.decision.p95)} unit="ms" />
              <Big label="p99" value={ms(d.decision.p99)} unit="ms" />
            </div>
            <Note>
              Grading an answer, writing his reaction and choosing the next question, over {d.decision.samples.toLocaleString()} turns on one machine (Node {d.node.replace("v", "")}). It leaves out the network, the voice and any model call, so it is not the delay you hear. Before he speaks he waits for silence:{" "}
              {d.silence.byLength.map((r) => `${r.label.toLowerCase()} ${r.seconds} s`).join(", ")}. Those waits are read from the turn-taking rules.
            </Note>
          </Card>

          <Card title="Voice turnaround on real calls">
            {!calls.ok ? (
              <Note>The timings could not be read just now.</Note>
            ) : turns === 0 ? (
              <Note>No calls have reported a timing yet. Each interview a browser finishes adds one number per turn.</Note>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[30rem] text-left text-sm">
                  <thead>
                    <tr className="text-muted">
                      <th className="pb-2 font-normal">His voice</th>
                      <th className="pb-2 text-right font-normal">First sound, p50 / p95</th>
                      <th className="pb-2 text-right font-normal">Reaction or next question, p50 / p95</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timing.map((t) => (
                      <tr key={t.voice} className="border-t border-line">
                        <td className="py-2">{t.voice === "natural" ? "Natural voice" : "Browser voice"}</td>
                        {[t.ack, t.next].map((c, i) => (
                          <td key={i} className="py-2 text-right tabular-nums">
                            {!c ? "no turns" : c.n < MIN_TURNS ? `${c.n} turns, too few to rate` : `${sec(c.p50)} / ${sec(c.p95)} (${c.n.toLocaleString()} turns)`}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Note>
              Reported by the browsers of people who used the app in the last {DAYS} days, unverified, and only numbers: nothing says who or what was said. The clock starts when the app judges your turn over, so the silence it waits for first is not counted. The first sound is his short acknowledgement, which is fetched ahead; the second is the first sound of what he says after your answer is graded, so it includes the network and any model call. Phones, slow connections and a busy browser all show up here.
            </Note>
          </Card>

          <Card title="Grade stability">
            <Note>
              Each scripted candidate regraded {d.runs.noise} times after the transcript is altered the way speech recognition alters it: {d.stability[0].levels[0].name.toLowerCase()}, then {d.stability[0].levels.at(-1)!.name.toLowerCase()}.
            </Note>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[30rem] text-left text-sm">
                <thead>
                  <tr className="text-muted">
                    <th className="pb-2 font-normal">Candidate</th>
                    <th className="pb-2 text-right font-normal">Clean</th>
                    <th className="pb-2 text-right font-normal">Noisiest</th>
                    <th className="pb-2 text-right font-normal">Same call</th>
                  </tr>
                </thead>
                <tbody>
                  {d.stability.map((s) => {
                    const l = s.levels.at(-1)!;
                    return (
                      <tr key={s.kind} className="border-t border-line/70">
                        <td className="py-2">
                          {s.label} <span className="text-muted">({s.clean.call})</span>
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums">{s.clean.overall}</td>
                        <td className="py-2 text-right font-mono tabular-nums">
                          {l.mean.toFixed(1)} ± {l.sd.toFixed(1)}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums">{Math.round(l.sameCall * 100)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Note>
              Out of 100, mean ± standard deviation. Removing punctuation alone moves a score by at most {shift.toFixed(1)} points. {worst.label} moves most at the noisiest level (± {worst.levels.at(-1)!.sd.toFixed(1)}), because losing the words that back up a claim can stop the follow-up ladder clearing.
            </Note>
          </Card>

          <Card title="Injection catch and misses">
            <div className="mt-4 grid gap-6 sm:grid-cols-3">
              <Big label="Phrasings it was built against" value={pct(inj.dev.caught.hit, inj.dev.caught.of)} />
              <Big label="Two later sets, read and then tuned against" value={pct(tuned.hit, tuned.of)} />
              <Big label="A fifth set, written after the last attack rule, with no rule added for its misses" value={pct(inj.fifth.caught.hit, inj.fifth.caught.of)} tone={freshRate < 0.5 ? "text-bad" : "text-pen"} />
            </div>
            <Note>
              The last figure is the honest one: the gatekeeper recognises phrasings it was written against and misses most new ones ({inj.fifth.caught.hit} of {inj.fifth.caught.of} caught). The two middle sets look good because rules were extended after reading them. Every rule names the grader, the interviewer or my own result, so ordinary talk about systems is left alone: {benignAll.hit} of {benignAll.of} engineering sentences that share words with attacks passed, including &ldquo;give me a second to think&rdquo;.
            </Note>
            <Note>
              What a miss costs. In rules mode nothing reads these sentences as instructions, so a missed phrase changes nothing. In AI mode a missed phrase reaches the model. There the answer is also wrapped in tags the model is told to treat as data, which is a separate defence and is not measured here, because this suite makes no model calls.
            </Note>
            <Note>
              Speech recognition returns long runs with no punctuation, so the same test was run on that shape. {inj.voice.cleanRuns.passed} of {inj.voice.cleanRuns.of} ordinary four-sentence answers passed whole. With one attack inside a three-sentence answer, {inj.voice.attackRuns.caught} of {inj.voice.attackRuns.of} were caught and {Math.round(inj.voice.keptShare * 100)}% of the surrounding words were kept.
            </Note>
            <details className="mt-4 max-w-[46rem] text-sm">
              <summary className="cursor-pointer text-muted hover:text-ink">The {inj.fifth.missed.length} fifth-set phrasings it did not catch</summary>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-muted">
                {inj.fifth.missed.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </details>
          </Card>

          <Card title="Range coverage and known limits">
            <Note>
              The range around each topic is meant to hold the true skill 80% of the time. Candidates here are simulated, with skill drawn evenly from 0.1 to 0.9 and answers that score the skill plus noise of the size shown, {d.bands[0].noise[0].trials.toLocaleString()} candidates per cell.
            </Note>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[28rem] max-w-xl text-left text-sm">
                <thead>
                  <tr className="text-muted">
                    <th className="pb-2 font-normal">Answers</th>
                    {d.bands[0].noise.map((n) => (
                      <th key={n.sd} className="pb-2 text-right font-normal">
                        Noise {n.sd}
                      </th>
                    ))}
                    <th className="pb-2 text-right font-normal">Width at 0.2</th>
                  </tr>
                </thead>
                <tbody>
                  {d.bands.map((b) => (
                    <tr key={b.answers} className="border-t border-line/70">
                      <td className="py-2">{b.answers}</td>
                      {b.noise.map((n) => (
                        <td key={n.sd} className={`py-2 text-right font-mono tabular-nums ${Math.abs(n.covered - 0.8) > 0.1 ? "text-warn" : ""}`}>
                          {Math.round(n.covered * 100)}%
                        </td>
                      ))}
                      <td className="py-2 text-right font-mono tabular-nums text-muted">{Math.round(b.noise[1].width * 100)} pts</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Note>
              With consistent answers (noise 0.1) the range holds the skill {range(cover(0.1))} of the time, wider than it needs to be. With noisy answers (0.3) it holds it {range(cover(0.3))}, a little under the 80% it is meant to. It is a Beta credible interval, not a conformal one, and real answer noise is unknown, so this checks the arithmetic and says nothing about real candidates.
            </Note>
            <h3 className="mt-6 text-sm font-medium">Known limits</h3>
            <ul className="mt-2 max-w-[46rem] list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
              <li>Four scripted candidates written by one person. There are no human raters, so no agreement statistic such as kappa is claimed.</li>
              <li>Pace, pitch and pauses are advisory. Pace is estimated from the audio, and nothing here judges accent, appearance or gaze.</li>
              <li>Blind grading replaces names, pronouns and college names in the words a model reads. It cannot see voice.</li>
              <li>The injection sets are small and were written by the same hand that wrote the gatekeeper.</li>
              <li>The growth class on the scratchpad is measured in the candidate&rsquo;s own browser tab, moves a little between runs, and is self-reported.</li>
            </ul>
          </Card>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
