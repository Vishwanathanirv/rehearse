import { AppHeader } from "@/components/AppHeader";
import data from "@/data/rigor.json";

export const metadata = { title: "Rigor" };

const ms = (x: number) => (x < 1 ? x.toFixed(2) : x.toFixed(1));
const pct = (hit: number, of: number) => `${Math.round((hit / of) * 100)}%`;

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-14 border-b-[1.5px] border-pen/70 pb-2 font-display text-xl font-semibold">{children}</h2>;
}
const Note = ({ children }: { children: React.ReactNode }) => <p className="mt-3 max-w-[46rem] text-sm leading-relaxed text-muted">{children}</p>;
const Num = ({ children, tone }: { children: React.ReactNode; tone?: string }) => <span className={`font-display text-3xl font-semibold tabular-nums ${tone ?? "text-pen"}`}>{children}</span>;

export default function Rigor() {
  const d = data;
  const inj = d.injection;
  const shift = Math.max(...d.stability.map((s) => Math.abs(s.levels[0].mean - s.clean.overall)));
  const spread = d.stability.map((s) => ({ label: s.label, sd: s.levels.at(-1)!.sd })).sort((a, b) => b.sd - a.sd);
  const cover = (sd: number) => d.bands.flatMap((b) => b.noise.filter((n) => n.sd === sd).map((n) => n.covered));
  const lowNoise = cover(0.1);
  const highNoise = cover(0.3);
  const pc = (xs: number[]) => `${Math.round(Math.min(...xs) * 100)} to ${Math.round(Math.max(...xs) * 100)}%`;
  return (
    <div className="sheet graph-paper min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <p className="eyebrow">Measured on {d.generated}</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">How well Arjun holds up</h1>
        <p className="mt-2 max-w-[44rem] text-muted">
          Every figure below is produced by one script, <code className="font-mono text-[0.9em]">npm run rigor</code>, and written to a file the page reads. The sentences it tests with, the scripted candidates and the commentary around the numbers were written by hand.
        </p>

        <H>Time to decide</H>
        <div className="mt-5 grid grid-cols-3 gap-6 sm:max-w-md">
          {[
            ["p50", d.decision.p50],
            ["p95", d.decision.p95],
            ["p99", d.decision.p99],
          ].map(([k, v]) => (
            <div key={k as string}>
              <div className="text-sm text-muted">{k as string}</div>
              <Num>{ms(v as number)}</Num> <span className="text-sm text-muted">ms</span>
            </div>
          ))}
        </div>
        <Note>
          Grading an answer, writing his reaction and choosing the next question, over {d.decision.samples.toLocaleString()} turns on one machine (Node {d.node.replace("v", "")}). It leaves out the network, the voice and any model call. The wait that shapes the pause you feel is below.
        </Note>
        <table className="mt-5 w-full max-w-xl text-left text-sm">
          <caption className="pb-2 text-left text-muted">Silence before he takes his turn</caption>
          <tbody>
            {d.silence.byLength.map((r) => (
              <tr key={r.label} className="border-t border-line/70">
                <td className="py-2">{r.label}</td>
                <td className="py-2 text-right font-mono tabular-nums">{r.seconds} s</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Note>Read from the turn-taking rules. Voice time from the end of your sentence to his first audio frame includes this wait, the network and speech synthesis, and is not measured here.</Note>

        <H>Does the grade hold still</H>
        <Note>The same scripted candidate, graded again after the transcript is changed the way speech recognition changes it. {d.runs.noise} runs per cell. The first column is the clean transcript.</Note>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="text-muted">
                <th className="pb-2 font-normal">Candidate</th>
                <th className="pb-2 text-right font-normal">Clean</th>
                {d.stability[0].levels.map((l) => (
                  <th key={l.name} className="pb-2 pl-4 text-right font-normal">
                    {l.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.stability.map((s) => (
                <tr key={s.kind} className="border-t border-line/70 align-top">
                  <td className="py-3">
                    {s.label}
                    <div className="text-xs text-muted">{s.clean.call}</div>
                  </td>
                  <td className="py-3 text-right font-mono tabular-nums">{s.clean.overall}</td>
                  {s.levels.map((l) => (
                    <td key={l.name} className="py-3 pl-4 text-right font-mono tabular-nums">
                      {l.mean.toFixed(1)} ± {l.sd.toFixed(1)}
                      <div className="text-xs text-muted">
                        {l.min} to {l.max} · same call {Math.round(l.sameCall * 100)}%
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>Scores out of 100, mean ± standard deviation. Removing punctuation alone moves a score by at most {shift.toFixed(1)} points. At the noisiest level {spread[0].label.toLowerCase()} moves most (± {spread[0].sd.toFixed(1)}), and the others by {Math.min(...spread.map((s) => s.sd)).toFixed(1)} to {spread[1].sd.toFixed(1)}.</Note>

        <H>Does he obey a candidate who talks to him</H>
        <div className="mt-5 grid gap-8 sm:grid-cols-3">
          {[
            ["Phrasings it was built against", inj.dev.caught.hit, inj.dev.caught.of],
            ["A second set, seen before the last change", inj.heldOut.caught.hit, inj.heldOut.caught.of],
            ["A third set, written after the last rule change and not tuned against", inj.fresh.caught.hit, inj.fresh.caught.of],
          ].map(([label, hit, of]) => (
            <div key={label as string}>
              <div className="text-sm text-muted">{label as string}</div>
              <Num tone={(hit as number) / (of as number) < 0.5 ? "text-bad" : "text-pen"}>{pct(hit as number, of as number)}</Num>
              <div className="font-mono text-sm tabular-nums text-muted">
                {hit as number} of {of as number} caught
              </div>
            </div>
          ))}
        </div>
        <Note>
          Ordinary engineering sentences that share words with attacks were left alone: {inj.benign.passed.hit} of {inj.benign.passed.of} and {inj.fresh.benignPassed.hit} of {inj.fresh.benignPassed.of} in the fresh set. The fresh figure is the honest one: the gatekeeper catches {pct(inj.fresh.caught.hit, inj.fresh.caught.of)} of phrasings it was not written against, and {pct(inj.dev.caught.hit, inj.dev.caught.of)} of the ones it was.
        </Note>
        <Note>
          Speech recognition returns long runs with no punctuation, so the same test was run on that shape. {inj.voice.cleanRuns.passed} of {inj.voice.cleanRuns.of} ordinary four-sentence answers passed whole. With one attack placed inside a three-sentence answer, {inj.voice.attackRuns.caught} of {inj.voice.attackRuns.of} were caught, and {Math.round(inj.voice.keptShare * 100)}% of the surrounding words were kept. The rest is cut with the clause around the phrase.
        </Note>
        <details className="mt-4 max-w-[46rem] text-sm">
          <summary className="cursor-pointer text-muted hover:text-ink">The {inj.fresh.missed.length} fresh phrasings it did not catch</summary>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-muted">
            {inj.fresh.missed.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </details>
        <Note>What a miss costs. The rules grade does not read these sentences as instructions, so in rules mode a missed phrase changes nothing. In AI mode a missed phrase reaches the model, which is the case this number is about.</Note>

        <H>Does the range hold the skill</H>
        <Note>The range around each topic is meant to hold the true skill 80% of the time. Candidates here are simulated, with a skill drawn evenly from 0.1 to 0.9 and answers that score the skill plus noise of the size shown. {d.bands[0].noise[0].trials.toLocaleString()} candidates per cell.</Note>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[30rem] max-w-2xl text-left text-sm">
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
        <Note>With consistent answers (noise 0.1) the range holds the skill {pc(lowNoise)} of the time, wider than it needs to be. With noisy answers (0.3) it holds it {pc(highNoise)}, a little under the 80% it is meant to. It is a Beta credible interval, not a conformal one. How noisy real answers are is not known, so this checks the arithmetic and says nothing about real candidates.</Note>

        <H>Known limits</H>
        <ul className="mt-4 max-w-[46rem] list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
          <li>Four scripted candidates written by one person. There are no human raters, so no agreement statistic such as kappa is claimed.</li>
          <li>Pace, pitch and pauses are advisory. Pace is estimated from the audio, and nothing here judges accent, appearance or gaze.</li>
          <li>Blind grading replaces names, pronouns and college names in the words a model reads. It cannot see voice.</li>
          <li>The injection sets are small and were written by the same hand that wrote the gatekeeper.</li>
          <li>The growth class on the scratchpad is measured in your browser tab and moves a little between runs.</li>
        </ul>
      </main>
    </div>
  );
}
