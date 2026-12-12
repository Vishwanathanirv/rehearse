"use client";

import { useEffect, useRef, useState } from "react";
import { cardLines, type Result } from "@/lib/engine/roast";
import { climb, findClaim, nextQuestion, outcome, rungCleared, rungQuestion, seniorAnswer, startLadder, type Category, type Ladder, type Rung } from "@/lib/engine/ladder";

/**
 * Sixty seconds, no sign-up. One design prompt, one answer, one follow-up from the same three-rung
 * ladder an interview uses, then what a staff engineer would have said. Everything is the
 * deterministic engine in lib/engine/ladder: nothing is sent anywhere and no model is involved.
 */
const PROMPTS: { ask: string; category: Category }[] = [
  { ask: "A page that reads 50 million rows takes 4 seconds to load. What do you change first?", category: "index" },
  { ask: "Your feed is read thousands of times a second and the database is struggling. What do you do?", category: "cache" },
  { ask: "A signup spike makes your email provider time out, and signups start failing. What do you do?", category: "queue" },
];

const ANSWER_SEC = 60;
const PROBE_SEC = 45;

type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};
function recognitionCtor(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

type Phase = "idle" | "answer" | "probe" | "result";

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > width && line) {
      out.push(line);
      line = w;
    } else line = t;
  }
  if (line) out.push(line);
  return out;
}

function drawCard(prompt: string, r: Result): HTMLCanvasElement {
  const W = 1080;
  const H = 1350;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const x = c.getContext("2d")!;
  x.fillStyle = "#0f2337";
  x.fillRect(0, 0, W, H);
  x.strokeStyle = "#e4eefa";
  x.globalAlpha = 0.7;
  x.lineWidth = 3;
  x.strokeRect(36, 36, W - 72, H - 72);
  x.globalAlpha = 1;
  x.fillStyle = "#e4eefa";
  x.textBaseline = "top";
  let y = 84;
  x.font = "600 46px ui-sans-serif, system-ui, sans-serif";
  for (const l of wrap(x, "How a staff engineer answers this", W - 168)) {
    x.fillText(l, 84, y);
    y += 58;
  }
  y += 18;
  x.font = "400 30px ui-sans-serif, system-ui, sans-serif";
  x.fillStyle = "#a3a8ae";
  for (const l of wrap(x, prompt, W - 168)) {
    x.fillText(l, 84, y);
    y += 40;
  }
  y += 22;
  x.fillStyle = r.depth >= 2 ? "#7fbfa8" : "#ff8f73";
  x.font = "600 34px ui-sans-serif, system-ui, sans-serif";
  x.fillText(`Rungs cleared: ${r.depth} of 3`, 84, y);
  y += 62;
  for (const n of [1, 2, 3] as Rung[]) {
    x.fillStyle = "#e4eefa";
    x.font = "600 28px ui-sans-serif, system-ui, sans-serif";
    for (const l of wrap(x, `${n}. ${rungQuestion(r.category, n)}`, W - 168)) {
      x.fillText(l, 84, y);
      y += 36;
    }
    x.fillStyle = "#a3a8ae";
    x.font = "400 26px ui-sans-serif, system-ui, sans-serif";
    for (const l of wrap(x, seniorAnswer(r.category, n), W - 192).slice(0, 5)) {
      x.fillText(l, 108, y);
      y += 34;
    }
    y += 24;
  }
  x.fillStyle = "#757b83";
  x.font = "400 24px ui-sans-serif, system-ui, sans-serif";
  x.fillText("Rehearse", 84, H - 92);
  return c;
}

export function Roast() {
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [text, setText] = useState("");
  const [left, setLeft] = useState(ANSWER_SEC);
  const [ladder, setLadder] = useState<Ladder | null>(null);
  const [probe, setProbe] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [heard, setHeard] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const prompt = PROMPTS[i];
  const canSpeak = typeof window !== "undefined" && recognitionCtor() !== null;

  const stopMic = () => {
    try {
      rec.current?.stop();
    } catch {
      /* already stopped */
    }
    rec.current = null;
    setHeard(false);
  };

  useEffect(() => {
    if (phase !== "answer" && phase !== "probe") return;
    const id = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, [phase]);
  useEffect(() => () => stopMic(), []);

  const finish = (l: Ladder | null, answer: string) => {
    stopMic();
    const claim = findClaim(answer);
    const category = l?.category ?? claim?.category ?? prompt.category;
    // With no ladder there was nothing to ask: either no claim was made, or the answer already covered it. Read the rungs off the text in order.
    const cleared: [boolean, boolean, boolean] = l ? l.cleared : [false, false, false];
    if (!l && claim) for (let r = 0; r < 3; r++) cleared[r] = (r === 0 || cleared[r - 1]) && rungCleared(claim.category, (r + 1) as Rung, answer);
    const depth = l ? outcome(l).depth : cleared.filter(Boolean).length;
    const missed = cleared.findIndex((c) => !c);
    setResult({ category, claim: l?.claim ?? claim?.text ?? null, cleared, missed: missed < 0 ? null : ((missed + 1) as Rung), depth });
    setPhase("result");
  };

  const submitAnswer = () => {
    stopMic();
    const l = startLadder(text);
    const q = l ? nextQuestion(l) : null;
    if (l && q) {
      setLadder(l);
      setProbe(q);
      setText("");
      setLeft(PROBE_SEC);
      setPhase("probe");
    } else finish(null, text);
  };
  const submitProbe = () => finish(ladder ? climb(ladder, text) : null, text);

  // The clock ends the turn the same way the button does.
  useEffect(() => {
    if (left > 0) return;
    if (phase === "answer") submitAnswer();
    else if (phase === "probe") submitProbe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  const start = () => {
    setText("");
    setLadder(null);
    setProbe(null);
    setResult(null);
    setNote(null);
    setLeft(ANSWER_SEC);
    setPhase("answer");
  };

  const speak = () => {
    const C = recognitionCtor();
    if (!C) return;
    if (rec.current) return stopMic();
    const r = new C();
    r.continuous = true;
    r.interimResults = false;
    r.lang = "en-US";
    r.onresult = (e) => {
      let add = "";
      for (let k = e.resultIndex; k < e.results.length; k++) if (e.results[k].isFinal) add += `${e.results[k][0].transcript} `;
      if (add) setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}${add}`.trimStart());
    };
    r.onend = () => setHeard(false);
    r.onerror = () => setHeard(false);
    rec.current = r;
    setHeard(true);
    r.start();
  };

  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(cardLines(prompt.ask, result).join("\n"));
      setNote("Copied");
    } catch {
      setNote("Copy is blocked here");
    }
  };
  const save = () => {
    if (!result) return;
    drawCard(prompt.ask, result).toBlob((b) => {
      if (!b) return setNote("Could not make the picture");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = "staff-engineer-answer.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      setNote("Saved");
    }, "image/png");
  };

  return (
    <section aria-label="Sixty-second answer" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
      <div className="rounded-md border-[1.5px] border-pen/70 bg-paper p-5 sm:p-8">
        <p className="text-sm uppercase tracking-wide text-faint">Sixty seconds, no sign-up</p>
        <h2 className="mt-2 font-display text-[clamp(1.5rem,2.8vw,2.1rem)] font-semibold leading-[1.15] tracking-[-0.02em]">{prompt.ask}</h2>

        {phase === "idle" && (
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={start}>
              Answer it
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setI((i + 1) % PROMPTS.length)}>
              Another question
            </button>
          </div>
        )}

        {(phase === "answer" || phase === "probe") && (
          <div className="mt-6">
            {phase === "probe" && probe && (
              <p className="mb-3 text-lg" role="status" aria-label="Follow-up">
                <span className="text-faint">Arjun: </span>
                {probe}
              </p>
            )}
            <textarea
              className="h-36 w-full rounded-md border-[1.5px] border-pen/50 bg-transparent p-3 text-base outline-none focus:border-pen"
              aria-label={phase === "probe" ? "Your reply to the follow-up" : "Your answer"}
              placeholder={canSpeak ? "Type, or press Speak" : "Type your answer"}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoFocus
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-primary" disabled={text.trim().length < 3} onClick={phase === "probe" ? submitProbe : submitAnswer}>
                {phase === "probe" ? "Reply" : "Done"}
              </button>
              {canSpeak && (
                <button type="button" className="btn btn-ghost" aria-pressed={heard} onClick={speak}>
                  {heard ? "Stop" : "Speak"}
                </button>
              )}
              <span className="text-sm tabular-nums text-faint" role="timer" aria-label="Time left">
                {Math.max(0, left)} s
              </span>
            </div>
          </div>
        )}

        {phase === "result" && result && (
          <div className="mt-6" aria-label="Result">
            <p className="text-lg">
              {result.claim ? (
                <>
                  You proposed: <span className="text-pen">{result.claim}</span>
                </>
              ) : (
                "You did not name a concrete change, so there was nothing to follow up on. Say what you would do, then why."
              )}
            </p>
            <p className="mt-2 font-semibold" style={{ color: result.depth >= 2 ? "var(--accent)" : "var(--pencil)" }}>
              Rungs cleared: {result.depth} of 3
            </p>
            <h3 className="mt-6 font-display text-xl font-semibold">How a staff engineer answers this</h3>
            <ol className="mt-3 space-y-4">
              {([1, 2, 3] as Rung[]).map((n) => (
                <li key={n}>
                  <p className="text-sm text-faint">
                    {n}. {rungQuestion(result.category, n)} {result.cleared[n - 1] ? "You covered it." : result.missed === n ? "You missed it." : ""}
                  </p>
                  <p className="mt-1 leading-relaxed">{seniorAnswer(result.category, n)}</p>
                </li>
              ))}
            </ol>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-primary" onClick={save}>
                Save the card (PNG)
              </button>
              <button type="button" className="btn btn-ghost" onClick={copy}>
                Copy as text
              </button>
              <button type="button" className="btn btn-ghost" onClick={start}>
                Try again
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setI((i + 1) % PROMPTS.length);
                  setPhase("idle");
                }}
              >
                Another question
              </button>
              {note && (
                <span className="text-sm text-faint" role="status">
                  {note}
                </span>
              )}
            </div>
            <p className="mt-4 text-sm text-faint">Checked by fixed rules on this page. Nothing was sent anywhere.</p>
          </div>
        )}
      </div>
    </section>
  );
}
