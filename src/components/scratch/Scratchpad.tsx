"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CLASSES, fitGrowth, type Fit, type Sample } from "@/lib/engine/bigO";
import { describe as sayProvenance, summarise, type EditEvent } from "@/lib/engine/provenance";
import type { Profile, Ran } from "@/lib/engine/scratch";
import { TASKS, taskById } from "@/lib/engine/tasks";
import { KINDS, review, type Graph, type Kind } from "@/lib/engine/topology";
import type { ScratchPayload } from "@/lib/validation";

type Reply = { id: number; kind: "test" | "profile"; result?: Ran | Profile | { error: string }; error?: string };
type Outcome = Reply | { timeout: true } | { failed: string };

/** One runner at a time. A run that overstays is cut off by terminating the worker, which no loop survives. */
function useRunner() {
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);
  const pending = useRef(new Map<number, (m: Outcome) => void>());
  const spawn = useCallback(() => {
    worker.current?.terminate();
    const w = new Worker("/scratch-worker.js");
    w.onmessage = (e: MessageEvent<Reply>) => {
      pending.current.get(e.data.id)?.(e.data);
      pending.current.delete(e.data.id);
    };
    w.onerror = () => {
      for (const done of pending.current.values()) done({ failed: "The runner could not start in this browser." });
      pending.current.clear();
    };
    worker.current = w;
  }, []);
  useEffect(() => {
    try {
      spawn();
    } catch {
      /* reported when a run is asked for */
    }
    const p = pending.current;
    return () => {
      worker.current?.terminate();
      p.clear();
    };
  }, [spawn]);
  return useCallback(
    (kind: "test" | "profile", code: string, task: string, limitMs: number) =>
      new Promise<Outcome>((resolve) => {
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
      }),
    [spawn],
  );
}

const fmt = (ms: number) => (ms < 0.01 ? "<0.01 ms" : ms < 10 ? `${ms.toFixed(2)} ms` : ms < 1000 ? `${ms.toFixed(0)} ms` : `${(ms / 1000).toFixed(1)} s`);

type TestState = { ran: true; passed: number; total: number; failing: string[]; errors: string[] } | { ran: true; fatal: string } | null;
type Growth = { fit: Fit | null; samples: Sample[]; stoppedAt: number | null } | { message: string } | null;

function CodeTab({ events, onSnapshot }: { events: React.MutableRefObject<EditEvent[]>; onSnapshot: (c: ScratchPayload["code"]) => void }) {
  const run = useRunner();
  const [taskId, setTaskId] = useState(TASKS[0].id);
  const task = taskById(taskId)!;
  const [code, setCode] = useState<Record<string, string>>(() => Object.fromEntries(TASKS.map((t) => [t.id, t.starter])));
  const [tests, setTests] = useState<TestState>(null);
  const [growth, setGrowth] = useState<Growth>(null);
  const [busy, setBusy] = useState<"test" | "profile" | null>(null);
  const pasted = useRef(false);
  const [tick, setTick] = useState(0);
  const source = code[taskId];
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
      passed: tests.passed,
      total: tests.total,
      growth: g?.fit ? { label: g.fit.label, tooFast: g.fit.tooFast, slope: g.fit.slope === null ? null : +g.fit.slope.toFixed(2), good: goodLabel, slower, stoppedAt: g.stoppedAt, samples: g.samples.map((s) => ({ n: s.n, ms: +s.ms.toFixed(3) })) } : null,
      provenance: prov,
    });
  }, [tests, g, taskId, goodLabel, slower, prov, onSnapshot]);

  return (
    <div className="space-y-4">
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
            const next = `${source.slice(0, a)}  ${source.slice(el.selectionEnd)}`;
            setCode({ ...code, [taskId]: next });
            note({ t: Date.now(), kind: "type", chars: 2 });
            requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2));
          }
        }}
        onChange={(e) => {
          const grew = e.target.value.length - source.length;
          if (pasted.current) pasted.current = false;
          else if (grew > 0) note({ t: Date.now(), kind: "type", chars: grew });
          setCode({ ...code, [taskId]: e.target.value });
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-accent" onClick={() => void runTests()} disabled={busy !== null}>
          {busy === "test" ? "Running…" : "Run tests"}
        </button>
        <button type="button" className="rounded-full border border-white/25 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-40" onClick={() => void measure()} disabled={busy !== null}>
          {busy === "profile" ? "Measuring…" : "Measure growth"}
        </button>
        <button type="button" className="ml-auto text-sm text-white/50 hover:text-white" onClick={() => (setCode({ ...code, [taskId]: task.starter }), setTests(null), setGrowth(null))}>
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

type N = { id: string; kind: Kind; x: number; y: number };
const W = 560;
const H = 340;
const NW = 104;
const NH = 38;

function Diagram({ onSnapshot }: { onSnapshot: (d: ScratchPayload["diagram"]) => void }) {
  const [nodes, setNodes] = useState<N[]>([]);
  const [edges, setEdges] = useState<{ from: string; to: string }[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [connect, setConnect] = useState(false);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const next = useRef(1);

  const names = useMemo(() => {
    const count: Record<string, number> = {};
    const total: Record<string, number> = {};
    for (const n of nodes) total[n.kind] = (total[n.kind] ?? 0) + 1;
    return Object.fromEntries(
      nodes.map((n) => {
        count[n.kind] = (count[n.kind] ?? 0) + 1;
        const base = KINDS.find((k) => k.kind === n.kind)!.label;
        return [n.id, total[n.kind] > 1 ? `${base} ${count[n.kind]}` : base];
      }),
    );
  }, [nodes]);
  const graph: Graph = { nodes, edges };
  const findings = useMemo(() => review({ nodes, edges }), [nodes, edges]);
  const flagged = new Set(findings.map((f) => f.node));
  useEffect(() => onSnapshot(nodes.length > 1 ? { boxes: nodes.length, arrows: edges.length, asked: findings.map((f) => f.ask) } : null), [nodes.length, edges.length, findings, onSnapshot]);

  const add = (kind: Kind) => {
    const i = nodes.length;
    const id = `n${next.current++}`;
    setNodes([...nodes, { id, kind, x: 20 + (i % 4) * 134, y: 20 + Math.floor(i / 4) * 70 }]);
    setSel(id);
  };
  const point = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const clamp = (v: number, hi: number) => Math.max(4, Math.min(hi, v));

  function pick(id: string) {
    if (connect && sel && sel !== id) {
      if (!edges.some((e) => e.from === sel && e.to === id)) setEdges([...edges, { from: sel, to: id }]);
      setSel(id);
      return;
    }
    setSel(id);
  }
  const remove = () => {
    if (!sel) return;
    setNodes(nodes.filter((n) => n.id !== sel));
    setEdges(edges.filter((e) => e.from !== sel && e.to !== sel));
    setSel(null);
  };
  const at = (id: string) => nodes.find((n) => n.id === id)!;
  const keyOf = (id: string) => `${id}`;
  void keyOf;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Add a box">
        {KINDS.map((k) => (
          <button key={k.kind} type="button" onClick={() => add(k.kind)} className="rounded-full border border-white/20 px-3 py-1 text-xs hover:bg-white/10">
            + {k.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" aria-pressed={connect} onClick={() => setConnect(!connect)} className={`rounded-full px-3 py-1 ${connect ? "bg-accent text-[#0f1115]" : "border border-white/25 hover:bg-white/10"}`}>
          {connect ? "Drawing arrows" : "Draw arrows"}
        </button>
        <button type="button" onClick={remove} disabled={!sel} className="rounded-full border border-white/25 px-3 py-1 hover:bg-white/10 disabled:opacity-40">
          Delete box
        </button>
        <button type="button" onClick={() => (setNodes([]), setEdges([]), setSel(null))} className="ml-auto text-white/50 hover:text-white">
          Clear
        </button>
      </div>
      <p className="text-xs text-white/50">{connect ? "Pick the box the arrow starts at, then the one it points to." : "Drag a box to move it. Arrows point the way a request travels."}</p>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Architecture sketch with ${nodes.length} boxes and ${edges.length} arrows`}
        className="block w-full touch-none rounded-lg border border-white/15 bg-[#0b0d11]"
        onPointerMove={(e) => {
          if (!drag.current) return;
          const p = point(e);
          const d = drag.current;
          setNodes((ns) => ns.map((n) => (n.id === d.id ? { ...n, x: clamp(p.x - d.dx, W - NW - 4), y: clamp(p.y - d.dy, H - NH - 4) } : n)));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => (drag.current = null)}
      >
        <defs>
          <marker id="sp-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="rgba(255,255,255,0.6)" />
          </marker>
        </defs>
        {edges.map((e, i) => {
          const a = at(e.from);
          const b = at(e.to);
          if (!a || !b) return null;
          const ax = a.x + NW / 2;
          const ay = a.y + NH / 2;
          const bx = b.x + NW / 2;
          const by = b.y + NH / 2;
          const k = Math.min(NW / 2 / (Math.abs(bx - ax) || 1), NH / 2 / (Math.abs(by - ay) || 1));
          return <line key={i} x1={ax + (bx - ax) * k} y1={ay + (by - ay) * k} x2={bx - (bx - ax) * k} y2={by - (by - ay) * k} stroke="rgba(255,255,255,0.55)" strokeWidth="1.5" markerEnd="url(#sp-arrow)" />;
        })}
        {nodes.map((n) => (
          <g
            key={n.id}
            transform={`translate(${n.x} ${n.y})`}
            className={connect ? "cursor-pointer" : "cursor-grab"}
            onPointerDown={(e) => {
              e.stopPropagation();
              pick(n.id);
              if (!connect) {
                const p = point(e);
                drag.current = { id: n.id, dx: p.x - n.x, dy: p.y - n.y };
                svg.current?.setPointerCapture(e.pointerId);
              }
            }}
          >
            <rect width={NW} height={NH} rx="8" fill={sel === n.id ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.07)"} stroke={flagged.has(n.id) ? "#ff8f86" : sel === n.id ? "#7fe0a0" : "rgba(255,255,255,0.3)"} strokeWidth={flagged.has(n.id) || sel === n.id ? 2 : 1} />
            <text x={NW / 2} y={NH / 2 + 4} textAnchor="middle" fontSize="12" fill="rgba(255,255,255,0.9)">
              {names[n.id]}
            </text>
          </g>
        ))}
        {!nodes.length && (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="13" fill="rgba(255,255,255,0.4)">
            Add a client, a server and a database to start.
          </text>
        )}
      </svg>
      <div aria-live="polite">
        {findings.length > 0 ? (
          <ul className="space-y-2">
            {findings.map((f, i) => (
              <li key={i} className="rounded-lg bg-white/5 p-3 text-sm leading-relaxed">
                <span className="text-xs uppercase tracking-wider text-[#ff8f86]">Arjun asks{f.node ? ` · ${names[f.node]}` : ""}</span>
                <br />
                {f.ask}
              </li>
            ))}
          </ul>
        ) : nodes.length > 1 ? (
          <p className="text-sm text-[#7fe0a0]">No single box takes the whole path down. That is one pass over the picture, not a review of the design.</p>
        ) : null}
      </div>
      <p className="text-xs text-white/40">{graph.nodes.length ? "Checked by following the arrows from each client to each database." : ""}</p>
    </div>
  );
}

export function Scratchpad({ id, onClose }: { id: string; onClose: () => void }) {
  const [tab, setTab] = useState<"code" | "diagram">("code");
  const events = useRef<EditEvent[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const code = useRef<ScratchPayload["code"]>(null);
  const diagram = useRef<ScratchPayload["diagram"]>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const setCode = useCallback((c: ScratchPayload["code"]) => void (code.current = c), []);
  const setDiagram = useCallback((d: ScratchPayload["diagram"]) => void (diagram.current = d), []);

  async function save() {
    if (!code.current && !diagram.current) return setSaved("Run the tests or sketch a diagram first.");
    setSaved("Saving…");
    try {
      const res = await fetch(`/api/interviews/${id}/scratchpad`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: code.current, diagram: diagram.current }) });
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
        <div className="ml-2 flex gap-1" role="tablist" aria-label="Scratchpad">
          {(["code", "diagram"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-full px-3 py-1 text-sm ${tab === t ? "bg-white/15" : "text-white/60 hover:text-white"}`}>
              {t === "code" ? "Code" : "Diagram"}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="ml-auto text-sm text-white/60 hover:text-white" aria-label="Close the scratchpad">
          Close
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div hidden={tab !== "code"}>
          <CodeTab events={events} onSnapshot={setCode} />
        </div>
        <div hidden={tab !== "diagram"}>
          <Diagram onSnapshot={setDiagram} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-white/10 px-4 py-3">
        <button type="button" className="rounded-full border border-white/25 px-4 py-1.5 text-sm hover:bg-white/10" onClick={() => void save()}>
          Save to my report
        </button>
        <span className="text-xs text-white/50" role="status">
          {saved ?? "Saves the measurements and the questions raised. Your code stays here and is not sent."}
        </span>
      </div>
    </div>
  );
}
