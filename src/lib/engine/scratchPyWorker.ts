/// <reference lib="webworker" />
/**
 * The scratchpad's Python runner. Bundled to public/scratch-py-worker.js as a module worker, and loaded only when
 * someone switches the scratchpad to Python, so the page and the JavaScript runner carry none of its weight. Pyodide
 * itself is served from this site (public/pyodide), never from another host.
 */
import { install, profilePy, runTestsPy, type Py } from "./scratchPy";
import { taskById } from "./tasks";

type Msg = { id: number; kind: "warm" | "test" | "profile"; code?: string; task?: string };

let booting: Promise<Py> | null = null;
function boot(): Promise<Py> {
  booting ??= (async () => {
    const url = "/pyodide/pyodide.mjs";
    const { loadPyodide } = (await import(/* webpackIgnore: true */ url)) as { loadPyodide: (o: { indexURL: string }) => Promise<Py> };
    const py = await loadPyodide({ indexURL: "/pyodide/" });
    install(py);
    return py;
  })();
  return booting;
}

self.onmessage = async (e: MessageEvent<Msg>) => {
  const { id, kind, code, task } = e.data;
  let py: Py;
  try {
    py = await boot();
  } catch {
    booting = null;
    return self.postMessage({ id, kind, error: "Python could not load." });
  }
  if (kind === "warm") return self.postMessage({ id, kind, ready: true });
  const t = task ? taskById(task) : null;
  if (!t || code === undefined) return self.postMessage({ id, kind, error: "Unknown task." });
  try {
    self.postMessage({ id, kind, result: kind === "test" ? runTestsPy(py, code, t) : profilePy(py, code, t) });
  } catch (err) {
    self.postMessage({ id, kind, result: { ok: false, error: err instanceof Error ? err.message : String(err) } });
  }
};
