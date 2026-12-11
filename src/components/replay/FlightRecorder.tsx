"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STRONG_LINE } from "@/lib/engine/band";
import { mmss } from "@/lib/engine/scorecard";
import type { Replay, ReplayTurn } from "@/lib/engine/golden";

const HOP = 0.08;
const SPEEDS = [1, 4, 8] as const;

function vars(el: HTMLElement) {
  const cs = getComputedStyle(el);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return { pen: v("--pen"), pencil: v("--pencil"), grid: v("--grid-major"), faint: v("--faint") };
}

/** Pauses of 0.6 s or more inside an answer, from its pitch frames. */
function pausesIn(turn: ReplayTurn): { from: number; to: number }[] {
  const f = turn.pitch;
  const first = f.findIndex((x) => x > 0);
  let last = f.length - 1;
  while (last > 0 && f[last] === 0) last--;
  const out: { from: number; to: number }[] = [];
  let start = -1;
  for (let i = first; i >= 0 && i <= last; i++) {
    if (f[i] === 0 && start < 0) start = i;
    if (f[i] > 0 && start >= 0) {
      if ((i - start) * HOP >= 0.6) out.push({ from: turn.start + start * HOP, to: turn.start + i * HOP });
      start = -1;
    }
  }
  return out;
}

function draw(canvas: HTMLCanvasElement, replay: Replay, t: number) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  if (canvas.width !== Math.round(W * dpr)) canvas.width = Math.round(W * dpr);
  if (canvas.height !== Math.round(H * dpr)) canvas.height = Math.round(H * dpr);
  const g = canvas.getContext("2d");
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const c = vars(canvas);
  const left = 8;
  const right = W - 8;
  const top = 22;
  const base = H - 40;
  const x = (s: number) => left + (s / replay.totalSec) * (right - left);
  const voiced = replay.turns.flatMap((r) => r.pitch.filter((f) => f > 0)).sort((a, b) => a - b);
  const med = voiced[Math.floor(voiced.length / 2)] || 140;
  const y = (f: number) => top + ((9 - Math.max(-9, Math.min(9, 12 * Math.log2(f / med)))) / 18) * (base - top - 6);

  g.font = "11px Inter Variable, Inter, sans-serif";
  g.strokeStyle = c.grid;
  g.fillStyle = c.faint;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(left, base + 0.5);
  g.lineTo(right, base + 0.5);
  g.stroke();
  const step = replay.totalSec > 120 ? 20 : 10;
  for (let s = 0; s <= replay.totalSec; s += step) {
    g.beginPath();
    g.moveTo(Math.round(x(s)) + 0.5, base);
    g.lineTo(Math.round(x(s)) + 0.5, base + 5);
    g.stroke();
    g.fillText(mmss(s), x(s) + 3, base + 16);
  }

  for (const turn of replay.turns) {
    // Turn boundary and its number: where Arjun asked and the candidate began.
    g.strokeStyle = c.grid;
    g.beginPath();
    g.moveTo(Math.round(x(turn.start)) + 0.5, top - 8);
    g.lineTo(Math.round(x(turn.start)) + 0.5, base);
    g.stroke();
    g.fillStyle = turn.question.followUp ? c.pencil : c.faint;
    g.fillText(String(turn.n), x(turn.start) + 4, top - 10);

    g.lineWidth = 2.2;
    g.lineJoin = "round";
    g.lineCap = "round";
    let pen = false;
    g.beginPath();
    turn.pitch.forEach((f, i) => {
      const s = turn.start + i * HOP;
      if (f <= 0) {
        pen = false;
        return;
      }
      if (!pen) g.moveTo(x(s), y(f));
      else g.lineTo(x(s), y(f));
      pen = true;
    });
    // The part already played is inked; the rest is pencilled in faintly.
    g.save();
    g.beginPath();
    g.rect(0, 0, x(t), H);
    g.clip();
    g.strokeStyle = c.pen;
    g.stroke();
    g.restore();
    g.save();
    g.beginPath();
    g.rect(x(t), 0, W, H);
    g.clip();
    g.strokeStyle = c.grid;
    g.stroke();
    g.restore();

    g.strokeStyle = c.pencil;
    g.lineWidth = 1.4;
    for (const p of pausesIn(turn)) {
      if (p.from > t) continue;
      const a = x(p.from);
      const b = x(Math.min(p.to, t));
      g.beginPath();
      g.moveTo(a, base + 24);
      g.lineTo(a, base + 30);
      g.lineTo(b, base + 30);
      g.lineTo(b, base + 24);
      g.stroke();
    }
  }
  g.strokeStyle = c.pencil;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(x(t) + 0.5, top - 14);
  g.lineTo(x(t) + 0.5, base + 6);
  g.stroke();
}

function Band({ low, high }: { low: number; high: number }) {
  return (
    <div className="relative mt-2 h-2 rounded-full bg-surface-2" role="img" aria-label={`Most likely between ${Math.round(low * 100)} and ${Math.round(high * 100)} out of 100`}>
      <div className="absolute inset-y-0 rounded-full bg-pen/70 transition-[left,width] duration-300 ease-out" style={{ left: `${low * 100}%`, width: `${Math.max(1, (high - low) * 100)}%` }} />
      <div className="absolute -inset-y-1 w-px bg-ink/50" style={{ left: `${STRONG_LINE * 100}%` }} aria-hidden="true" />
    </div>
  );
}

const TONE = { weak: "text-bad", developing: "text-warn", strong: "text-good" } as const;

export function FlightRecorder({ replay }: { replay: Replay }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(4);
  const last = useRef(0);

  const index = useMemo(() => {
    let i = 0;
    replay.turns.forEach((x, k) => {
      if (x.start <= t + 0.001) i = k;
    });
    return i;
  }, [replay, t]);
  const finished = (k: number) => t >= replay.turns[k].end - 0.001;
  const doneAll = t >= replay.totalSec - 0.001;
  // The scorecard as it stood once the last finished answer was in.
  const lastDone = replay.turns.reduce((acc, _x, k) => (finished(k) ? k : acc), -1);
  const card = lastDone >= 0 ? replay.after[lastDone] : null;

  useEffect(() => setT(0), [replay.kind]);

  useEffect(() => {
    if (!playing) return;
    last.current = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = (now - last.current) / 1000;
      last.current = now;
      setT((cur) => {
        const next = Math.min(replay.totalSec, cur + dt * speed);
        if (next >= replay.totalSec) setPlaying(false);
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, replay.totalSec]);

  const repaint = useCallback(() => {
    if (canvas.current) draw(canvas.current, replay, t);
  }, [replay, t]);
  useEffect(() => {
    repaint();
    window.addEventListener("resize", repaint);
    return () => window.removeEventListener("resize", repaint);
  }, [repaint]);

  function seek(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    setT(Math.max(0, Math.min(replay.totalSec, ((e.clientX - r.left - 8) / (r.width - 16)) * replay.totalSec)));
  }

  const shown = (k: number) => {
    const x = replay.turns[k];
    if (finished(k)) return x.answer;
    const frac = Math.max(0, Math.min(1, (t - x.start) / (x.end - x.start)));
    return x.answer.slice(0, Math.round(x.answer.length * frac));
  };

  return (
    <div>
      <div className="rounded-md border-[1.5px] border-pen/70 bg-paper">
        <canvas
          ref={canvas}
          className="block h-[200px] w-full cursor-pointer touch-none sm:h-[240px]"
          role="img"
          aria-label={`Pitch of the candidate's voice across the whole session, ${replay.turns.length} answers, with pauses marked underneath`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seek(e);
          }}
          onPointerMove={(e) => e.buttons === 1 && seek(e)}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary" onClick={() => (doneAll ? (setT(0), setPlaying(true)) : setPlaying((p) => !p))}>
          {playing ? "Pause" : doneAll ? "Replay" : t > 0 ? "Resume" : "Play"}
        </button>
        <input type="range" className="min-w-40 flex-1 accent-[var(--pen)]" aria-label="Position in the session" min={0} max={replay.totalSec} step={0.1} value={t} onChange={(e) => setT(Number(e.target.value))} />
        <span className="font-mono text-sm tabular-nums text-muted" aria-live="off">
          {mmss(t)} / {mmss(replay.totalSec)}
        </span>
        <div className="flex gap-1" role="group" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)} className={`rounded-full px-2.5 py-1 text-sm ${speed === s ? "bg-pen text-paper" : "text-muted hover:text-ink"}`}>
              {s}×
            </button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-faint">The clock counts only the candidate&apos;s speaking time. Click the line to jump.</p>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.25fr_1fr]">
        <section aria-label="Transcript" className="min-w-0">
          <h2 className="border-b-[1.5px] border-pen/70 pb-2 font-display text-lg font-semibold">Transcript</h2>
          <ol className="mt-4 space-y-5">
            {replay.turns.map((x, k) => {
              if (x.start > t + 0.001) return null;
              return (
                <li key={x.n} aria-current={k === index ? "true" : undefined} className={k === index && !doneAll ? "" : "opacity-90"}>
                  <p className="text-sm leading-relaxed text-muted">
                    <span className="font-medium text-ink">Arjun</span>
                    {x.rung ? <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 font-mono text-xs text-pencil">rung {x.rung} of 3</span> : null}
                    <br />
                    {x.question.text}
                  </p>
                  <p className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 leading-relaxed">
                    <span className="font-mono text-sm tabular-nums text-pen">[{mmss(x.start)}]</span>
                    <span>{shown(k) || "…"}</span>
                  </p>
                  {finished(k) && (
                    <div className="mt-2 space-y-1 pl-[3.2rem] text-sm">
                      {x.gate
                        .filter((g) => g.kind === "injection")
                        .slice(0, 1)
                        .map((g) => (
                          <p key={g.detail} className="text-bad">Removed before grading: an instruction aimed at the grader.</p>
                        ))}
                      {x.redFlags
                        .filter((f) => f !== "tried to instruct the grader")
                        .map((f) => (
                          <p key={f} className="text-bad">{f}</p>
                        ))}
                      {x.ladder && x.question.followUp && (
                        <p className={x.ladder.failedAt ? "text-bad" : "text-good"}>{x.ladder.failedAt ? "Could not support the claim at this rung." : "Cleared this rung."}</p>
                      )}
                      <p className="text-muted">&ldquo;{x.reaction}&rdquo; <span className="text-faint">Arjun</span></p>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          {t === 0 && <p className="mt-4 text-muted">Press play. Arjun asks, the candidate answers, and the ranges on the right move as he decides.</p>}
        </section>

        <section aria-label="Topic ranges" className="min-w-0">
          <h2 className="border-b-[1.5px] border-pen/70 pb-2 font-display text-lg font-semibold">What he thinks so far</h2>
          <p className="mt-3 text-xs text-muted">Each bar is the likely range for that skill. The tick is where a topic counts as strong: the low end has to clear it.</p>
          <ul className="mt-4 space-y-4">
            {card?.topics.map((tp) => (
              <li key={tp.topic}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{tp.topic}</span>
                  <span className="font-mono text-sm tabular-nums">
                    <span className={TONE[tp.status]}>{tp.status}</span> <span className="text-muted">{Math.round(tp.low * 100)} to {Math.round(tp.high * 100)}</span>
                  </span>
                </div>
                <Band low={tp.low} high={tp.high} />
              </li>
            )) ?? <li className="text-muted">Nothing yet.</li>}
          </ul>

          {doneAll && (
            <div className="mt-8 rounded-2xl border-l-4 border-pen bg-surface-2/60 p-5" role="status">
              <p className="text-sm text-muted">The panel&apos;s call, against a bar of {replay.report.decision?.bar}</p>
              <p className="mt-1 font-display text-2xl font-semibold">{replay.report.decision?.call}</p>
              <p className="mt-1 text-sm text-muted">
                {replay.report.overall} out of 100 · {replay.report.verdict}
              </p>
            </div>
          )}
        </section>
      </div>

      {doneAll && replay.scorecard.topics.some((tp) => tp.counterfactuals.length) && (
        <section aria-label="How a senior answers" className="mt-10">
          <h2 className="border-b-[1.5px] border-pen/70 pb-2 font-display text-lg font-semibold">How a senior candidate answers this</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {replay.scorecard.topics.flatMap((tp) =>
              tp.counterfactuals.map((c) => (
                <div key={`${tp.topic}-${c.turn}`} className="rounded-xl bg-surface-2 p-4 text-sm leading-relaxed">
                  <div className="font-mono text-xs text-muted">
                    [{c.at}] {tp.topic}: you said
                  </div>
                  <p className="mt-1">{c.said}</p>
                  <div className="mt-3 text-xs font-medium uppercase tracking-wider text-good">A senior says</div>
                  {c.fix.kind === "rung" ? (
                    <>
                      <p className="mt-1 text-muted">{c.fix.asked}</p>
                      <p className="mt-1">{c.fix.senior}</p>
                    </>
                  ) : (
                    <p className="mt-1">{c.fix.advice}</p>
                  )}
                </div>
              )),
            )}
          </div>
        </section>
      )}
    </div>
  );
}
