/**
 * Runs a candidate's Python against a task, on Pyodide (CPython compiled to WebAssembly). It mirrors scratch.ts
 * step for step: the same hidden tests, the same input sizes, the same batching, and the same growth fit. The tests
 * and their checks stay in JavaScript and read the result as JSON, so a task has one definition for both languages.
 *
 * This file takes a Pyodide instance instead of loading one, so the worker loads it from the site's own files in the
 * browser and the unit tests load it from node_modules, and the harness that is tested is the one that runs.
 */
import { SIZES, type Sample } from "./bigO";
import type { Profile, Ran, TestResult } from "./scratch";
import type { Task } from "./tasks";

/** The part of a Pyodide instance this file uses. */
export type Py = {
  runPython(code: string): unknown;
  globals: { get(name: string): ((...args: unknown[]) => unknown) | undefined };
};

/**
 * The timed part of a run happens in Python, not across the JavaScript bridge: converting an input costs time in
 * proportion to its size, which would make every solution look slower and hide the difference between classes.
 * Inputs for each repeat are made first and untimed, from the JSON text, which is quicker than copying objects.
 */
const HELPER = String.raw`
import json, time, math, sys, io, contextlib

_fn = None

def _err(e):
    if isinstance(e, SyntaxError):
        return f"SyntaxError: {e.msg} (line {e.lineno})"
    return f"{type(e).__name__}: {e}"

def _dump(x):
    return json.dumps(x, default=lambda o: sorted(o) if isinstance(o, (set, frozenset)) else str(o))

def _load(code, name):
    global _fn
    _fn = None
    ns = {"__name__": "candidate"}
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            exec(compile(code, "your code", "exec"), ns)
    except BaseException as e:
        return _dump({"error": _err(e)})
    f = ns.get(name)
    if not callable(f):
        return _dump({"error": f"Define a function named {name}."})
    _fn = f
    return _dump({"ok": True})

def _run(cases_json):
    out = []
    for text in json.loads(cases_json):
        args = json.loads(text)
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                res = _fn(*args)
            out.append({"result": res, "args": args})
        except BaseException as e:
            out.append({"error": _err(e)})
    return _dump(out)

def _bench(js, slow_ms):
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            clock = time.perf_counter
            probe = json.loads(js)
            s = clock()
            _fn(*probe)
            a = (clock() - s) * 1000
            k = 1 if a >= 1 else max(1, min(4000, math.ceil(5 / max(a, 0.001)), 8000000 // max(1, len(js))))
            times = [a] if k == 1 else []
            for _ in range(3):
                if a > slow_ms:
                    break
                sets = [json.loads(js) for _ in range(k)]
                s = clock()
                for args in sets:
                    _fn(*args)
                times.append((clock() - s) * 1000 / k)
    except BaseException as e:
        return _dump({"wrong": True, "error": _err(e)})
    return _dump({"a": a, "ms": max(min(times), 0)})

# What a candidate can reach from here. This is a courtesy, not a wall: it only ever runs in their own browser.
for _m in ("js", "pyodide_js"):
    sys.modules[_m] = None
`;

/** Defines the helper functions inside a fresh Pyodide. Call once. */
export function install(py: Py): void {
  py.runPython(HELPER);
}

function call(py: Py, name: string, ...args: unknown[]): string {
  const f = py.globals.get(name);
  if (!f) throw new Error(`Python helper ${name} is missing`);
  return String(f(...args));
}

type Loaded = { ok: true } | { error: string };
const load = (py: Py, code: string, name: string) => JSON.parse(call(py, "_load", code, name)) as Loaded;

export function runTestsPy(py: Py, code: string, task: Task): Ran {
  const l = load(py, code, task.fnPy);
  if ("error" in l) return { ok: false, error: l.error };
  const raw = JSON.parse(call(py, "_run", JSON.stringify(task.tests.map((t) => JSON.stringify(t.args))))) as ({ result: unknown; args: unknown[] } | { error: string })[];
  const tests = task.tests.map((t, i): TestResult => {
    const r = raw[i];
    if ("error" in r) return { name: t.name, pass: false, error: r.error };
    try {
      return { name: t.name, pass: Boolean(t.ok(r.result, r.args)) };
    } catch (e) {
      return { name: t.name, pass: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  return { ok: true, tests, passed: tests.filter((t) => t.pass).length };
}

/** One call per input size, repeated while it is too quick to time, and stopped once a size takes too long. */
export function profilePy(py: Py, code: string, task: Task, slowMs = 1500): Profile | { error: string } {
  const l = load(py, code, task.fnPy);
  if ("error" in l) return { error: l.error };
  type Bench = { a: number; ms: number } | { wrong: true; error?: string };
  const bench = (n: number) => JSON.parse(call(py, "_bench", JSON.stringify(task.scale(n)), slowMs)) as Bench;
  bench(100); // untimed, so first-use costs (imports, caches) do not land on the smallest size
  const samples: Sample[] = [];
  let stoppedAt: number | null = null;
  let wrong = false;
  for (const n of SIZES) {
    const r = bench(n);
    if ("wrong" in r) {
      wrong = true;
      break;
    }
    samples.push({ n, ms: r.ms });
    if (r.a > slowMs) {
      stoppedAt = n;
      break;
    }
  }
  return { samples, stoppedAt, wrong };
}
