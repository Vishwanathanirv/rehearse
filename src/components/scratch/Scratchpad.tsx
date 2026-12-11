"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CLASSES, fitGrowth, type Fit, type Sample } from "@/lib/engine/bigO";
import { describe as sayProvenance, summarise, type EditEvent } from "@/lib/engine/provenance";
import type { Profile, Ran } from "@/lib/engine/scratch";
import { TASKS, taskById } from "@/lib/engine/tasks";
import type { ScratchPayload } from "@/lib/validation";

type Reply = { id: number; kind: "test" | "profile"; result?: Ran | Profile | { error: string }; error?: string };
type Outcome = Reply | { timeout: true } | { failed: string };
type Language = "javascript" | "python";

/**
 * One runner at a time. A run that overstays is cut off by terminating the worker, which no loop survives.
 * The Python runner is only created when Python is chosen, and its first start downloads Pyodide (about 13 MB, from
 * this site), so a run waits for it to be ready and the wait does not count against the run's time limit.
 */
function useRunner(language: Language) {
  const worker = useRef<Worker | null>(null);
  const ready = useRef<Promise<boolean>>(Promise.resolve(true));
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const pending = useRef(new Map<number, (m: Outcome) => void>());
  const spawn = useCallback(() => {
    worker.current?.terminate();
    const py = language === "python";
    const w = py ? new Worker("/scratch-py-worker.js", { type: "module" }) : new Worker("/scratch-worker.js");
    let settle: (ok: boolean) => void = () => {};
    if (py) {
      ready.current = new Promise<boolean>((resolve) => {
        settle = resolve;
        setTimeout(() => resolve(false), 90_000);
      });
    } else ready.current = Promise.resolve(true);
    w.onmessage = (e: MessageEvent<Reply & { ready?: boolean }>) => {
      if (e.data.kind === ("warm" as Reply["kind"])) {
        settle(Boolean(e.data.ready));
        return;
      }
      pending.current.get(e.data.id)?.(e.data);
      pending.current.delete(e.data.id);
    };
    w.onerror = () => {
      settle(false);
      for (const done of pending.current.values()) done({ failed: "The runner could not start in this browser." });
      pending.current.clear();
    };
    worker.current = w;
    if (py) {
      w.postMessage({ id: 0, kind: "warm" });
      void ready.current.then(() => setLoading(false));
    }
  }, [language]);
  useEffect(() => {
    try {
      spawn();
    } catch {
      /* reported when a run is asked for */
    }
    setLoading(language === "python");
    const p = pending.current;
    return () => {
      worker.current?.terminate();
      p.clear();
    };
  }, [spawn, language]);
  const run = useCallback(
    async (kind: "test" | "profile", code: string, task: string, limitMs: number): Promise<Outcome> => {
      if (!worker.current) return { failed: "The runner could not start in this browser." };
      if (!(await ready.current)) return { failed: language === "python" ? "Python could not load. Check your connection and try again." : "The runner could not start in this browser." };
      return new Promise<Outcome>((resolve) => {
        if (!worker.current) return resolve({ failed: "The runner could not start in this browser." });
        const id = ++seq.current;
        const timer = setTimeout(() => {
          pending.current.delete(id);
          spawn();
          resolve({ timeout: true });
        }, limitMs);
        pending.current.set(id, (m) => {
          clearTimeout(timer);
          resolve(m);
        });
        worker.current.postMessage({ id, kind, code, task });
      });
    },
    [spawn, language],
  );
  return { run, loading };
}

const fmt = (ms: number) => (ms < 0.01 ? "<0.01 ms" : ms < 10 ? `${ms.toFixed(2)} ms` : ms < 1000 ? `${ms.toFixed(0)} ms` : `${(ms / 1000).toFixed(1)} s`);

type TestState = { ran: true; passed: number; total: number; failing: string[]; errors: string[] } | { ran: true; fatal: string } | null;
type Growth = { fit: Fit | null; samples: Sample[]; stoppedAt: number | null } | { message: string } | null;

function CodeTab({ events, onSnapshot }: { events: React.MutableRefObject<EditEvent[]>; onSnapshot: (c: ScratchPayload["code"]) => void }) {
  const [language, setLanguage] = useState<Language>("javascript");
  const { run, loading } = useRunner(language);
  const [taskId, setTaskId] = useState(TASKS[0].id);
  const task = taskById(taskId)!;
  const key = `${language}:${taskId}`;
  const starter = language === "python" ? task.starterPy : task.starter;
  const indent = language === "python" ? "    " : "  ";
  const [code, setCode] = useState<Record<string, string>>(() => Object.fromEntries(TASKS.flatMap((t) => [[`javascript:${t.id}`, t.starter], [`python:${t.id}`, t.starterPy]])));
  const [tests, setTests] = useState<TestState>(null);
  const [growth, setGrowth] = useState<Growth>(null);
  const [busy, setBusy] = useState<"test" | "profile" | null>(null);
  const pasted = useRef(false);
  const [tick, setTick] = useState(0);
  const source = code[key];
  const prov = useMemo(() => summarise(events.current), [tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const note = (e: EditEvent) => {
    events.current.push(e);
    setTick((t) => t + 1);
  };

  async function runTests(): Promise<boolean> {
    setBusy("test");
    setGrowth(null);
    const r = await run("test", source, taskId, 5000);
    setBusy(null);
    if ("timeout" in r) return setTests({ ran: true, fatal: "Stopped after 5 seconds: it did not finish. Look for a loop that never ends." }), false;
    if ("failed" in r) return setTests({ ran: true, fatal: r.failed }), false;
    const res = r.result as Ran | { error: string };
    if ("error" in res || !res.ok) return setTests({ ran: true, fatal: "error" in res ? res.error : (res as { error: string }).error }), false;
    const failing = res.tests.filter((t) => !t.pass);
    setTests({ ran: true, passed: res.passed, total: res.tests.length, failing: failing.map((t) => t.name), errors: failing.filter((t) => t.error).map((t) => t.error!) });
    return failing.length === 0;
  }

  async function measure() {
    if (!(await runTests())) return setGrowth({ message: "Growth is measured only for a solution that passes every test." });
    setBusy("profile");
    const r = await run("profile", source, taskId, 30_000);
    setBusy(null);
    if ("timeout" in r) return setGrowth({ message: "Stopped after 30 seconds. At some size it is far too slow." });
    if ("failed" in r) return setGrowth({ message: r.failed });
    const p = r.result as Profile | { error: string };
    if ("error" in p) return setGrowth({ message: p.error });
    setGrowth({ fit: fitGrowth(p.samples), samples: p.samples, stoppedAt: p.stoppedAt });
  }

  const goodIdx = CLASSES.findIndex((c) => c.id === task.target);
  const g = growth && "samples" in growth ? growth : null;
  const slower = g?.fit && !g.fit.tooFast ? CLASSES.findIndex((c) => c.id === g.fit!.best) > goodIdx : false;
  const goodLabel = CLASSES[goodIdx].label;

  // What "Save to my report" would keep: measurements only. The code itself never leaves the editor.
  useEffect(() => {
    if (!tests || "fatal" in tests) return onSnapshot(null);
    onSnapshot({
      task: taskId as NonNullable<ScratchPayload["code"]>["task"],
      language,
      passed: tests.passed,
      total: tests.total,
      growth: g?.fit ? { label: g.fit.label, tooFast: g.fit.tooFast, slope: g.fit.slope === null ? null : +g.fit.slope.toFixed(2), good: goodLabel, slower, stoppedAt: g.stoppedAt, samples: g.samples.map((s) => ({ n: s.n, ms: +s.ms.toFixed(3) })) } : null,
      provenance: prov,
    });
  }, [tests, g, taskId, language, goodLabel, slower, prov, onSnapshot]);

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Language" className="flex items-center gap-2">
        {(["javascript", "python"] as const).map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={language === l}
            onClick={() => (setLanguage(l), setTests(null), setGrowth(null))}
            className={`rounded-full border px-3 py-1 text-sm ${language === l ? "border-accent bg-accent/15 text-white" : "border-white/20 text-white/60 hover:text-white"}`}
          >
            {l === "javascript" ? "JavaScript" : "Python"}
          </button>
        ))}
        {language === "python" && loading && <span role="status" className="text-xs text-white/50">Loading Python, about 13 MB, once…</span>}
      </div>
      <div>
        <label className="text-xs uppercase tracking-wider text-white/50" htmlFor="sp-task">
          Problem
        </label>
        <select id="sp-task" value={taskId} onChange={(e) => (setTaskId(e.target.value), setTests(null), setGrowth(null))} className="mt-1 w-full rounded-lg border border-white/15 bg-[#0f1115] px-3 py-2 text-sm">
          {TASKS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
        <p className="mt-2 text-sm leading-relaxed text-white/70">{task.prompt}</p>
      </div>

      <textarea
        aria-label="Your code"
        spellCheck={false}
        value={source}
        rows={12}
        className="block w-full resize-y rounded-lg border border-white/15 bg-[#0b0d11] p-3 font-mono text-[0.82rem] leading-relaxed text-white/90 outline-none focus:border-accent"
        onPaste={(e) => {
          pasted.current = true;
          note({ t: Date.now(), kind: "paste", chars: e.clipboardData.getData("text").length });
        }}
        onDrop={(e) => {
          pasted.current = true;
          note({ t: Date.now(), kind: "paste", chars: e.dataTransfer.getData("text").length });
        }}
        onKeyDown={(e) => {
          if (e.key === "Tab" && !e.shiftKey) {
            e.preventDefault();
            const el = e.currentTarget;
            const a = el.selectionStart;
            const next = `${source.slice(0, a)}${indent}${source.slice(el.selectionEnd)}`;
            setCode({ ...code, [key]: next });
            note({ t: Date.now(), kind: "type", chars: indent.length });
            requestAnimationFrame(() => el.setSelectionRange(a + indent.length, a + indent.length));
          }
        }}
        onChange={(e) => {
          const grew = e.target.value.length - source.length;
          if (pasted.current) pasted.current = false;
          else if (grew > 0) note({ t: Date.now(), kind: "type", chars: grew });
          setCode({ ...code, [key]: e.target.value });
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-accent" onClick={() => void runTests()} disabled={busy !== null || loading}>
          {busy === "test" ? "Running…" : "Run tests"}
        </button>
        <button type="button" className="rounded-full border border-white/25 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-40" onClick={() => void measure()} disabled={busy !== null || loading}>
          {busy === "profile" ? "Measuring…" : "Measure growth"}
        </button>
        <button type="button" className="ml-auto text-sm text-white/50 hover:text-white" onClick={() => (setCode({ ...code, [key]: starter }), setTests(null), setGrowth(null))}>
          Reset
        </button>
      </div>

      {tests && (
        <div role="status" className="rounded-lg bg-white/5 p-3 text-sm">
          {"fatal" in tests ? (
            <p className="text-[#ff8f86]">{tests.fatal}</p>
          ) : (
            <>
              <p className={tests.passed === tests.total ? "text-[#7fe0a0]" : "text-[#ffc872]"}>
                {tests.passed} of {tests.total} hidden tests pass
              </p>
              {tests.failing.length > 0 && <p className="mt-1 text-white/70">Fails: {tests.failing.join("; ")}.</p>}
              {tests.errors[0] && <p className="mt-1 font-mono text-xs text-white/50">{tests.errors[0]}</p>}
            </>
          )}
        </div>
      )}

      {growth && (
        <div className="rounded-lg bg-white/5 p-3 text-sm" role="status">
          {"message" in growth ? (
            <p className="text-white/70">{growth.message}</p>
          ) : (
            <>
              <table className="w-full text-left tabular-nums">
                <thead>
                  <tr className="text-xs uppercase tracking-wider text-white/40">
                    <th className="font-normal">Items</th>
                    <th className="text-right font-normal">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {growth.samples.map((s) => (
                    <tr key={s.n}>
                      <td>{s.n.toLocaleString()}</td>
                      <td className="text-right">{fmt(s.ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3">
                {growth.fit === null
                  ? "Not enough to tell."
                  : growth.fit.tooFast
                    ? "Too fast to measure at these sizes, so no growth was visible."
                    : `Grows like ${growth.fit.label}${growth.fit.slope !== null ? ` (slope ${growth.fit.slope.toFixed(1)})` : ""}.`}{" "}
                {slower ? <span className="text-[#ffc872]">A good answer here is {goodLabel}.</span> : growth.fit && !growth.fit.tooFast ? <span className="text-[#7fe0a0]">That matches a good answer, {goodLabel}.</span> : null}
              </p>
              {growth.stoppedAt && <p className="mt-1 text-white/60">Stopped at {growth.stoppedAt.toLocaleString()} items: one call took over 1.5 s.</p>}
              <p className="mt-2 text-xs text-white/40">Measured here, in this tab, on this machine. Times move a little between runs.</p>
            </>
          )}
        </div>
      )}

      {sayProvenance(prov) && (
        <p className="text-xs leading-relaxed text-white/50">
          <span className="text-white/70">How it got in:</span> {sayProvenance(prov)} This describes the editor only. It is a prompt for a question, not a verdict.
        </p>
      )}
    </div>
  );
}

export function Scratchpad({ id, onClose }: { id: string; onClose: () => void }) {
  const events = useRef<EditEvent[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const code = useRef<ScratchPayload["code"]>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const setCode = useCallback((c: ScratchPayload["code"]) => void (code.current = c), []);

  async function save() {
    if (!code.current) return setSaved("Run the tests first.");
    setSaved("Saving…");
    try {
      const res = await fetch(`/api/interviews/${id}/scratchpad`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: code.current }) });
      setSaved(res.ok ? "Saved. It will appear on your report." : ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not save.");
    } catch {
      setSaved("Could not save. Check your connection.");
    }
  }

  useEffect(() => {
    box.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const away = () => events.current.push({ t: Date.now(), kind: "blur" });
    const back = () => events.current.push({ t: Date.now(), kind: "focus" });
    window.addEventListener("keydown", esc);
    window.addEventListener("blur", away);
    window.addEventListener("focus", back);
    return () => {
      window.removeEventListener("keydown", esc);
      window.removeEventListener("blur", away);
      window.removeEventListener("focus", back);
    };
  }, [onClose]);

  return (
    <div ref={box} tabIndex={-1} role="dialog" aria-label="Scratchpad" className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[36rem] flex-col border-l border-white/10 bg-[#14171d] text-white/90 shadow-2xl outline-none">
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <h2 className="font-display text-lg font-semibold">Scratchpad</h2>
        <button type="button" onClick={onClose} className="ml-auto text-sm text-white/60 hover:text-white" aria-label="Close the scratchpad">
          Close
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <CodeTab events={events} onSnapshot={setCode} />
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-white/10 px-4 py-3">
        <button type="button" className="rounded-full border border-white/25 px-4 py-1.5 text-sm hover:bg-white/10" onClick={() => void save()}>
          Save to my report
        </button>
        <span className="text-xs text-white/50" role="status">
          {saved ?? "Saves the measurements. Your code stays here and is not sent."}
        </span>
      </div>
    </div>
  );
}
