/// <reference lib="webworker" />
/**
 * The scratchpad's runner. Bundled to public/scratch-worker.js by scripts/build-scratch-worker.mjs
 * and served with a policy that has no network, so a snippet can compute and nothing else.
 */
import { profile, runTests } from "./scratch";
import { taskById } from "./tasks";

type Msg = { id: number; kind: "test" | "profile"; code: string; task: string };

self.onmessage = (e: MessageEvent<Msg>) => {
  const { id, kind, code, task } = e.data;
  const t = taskById(task);
  if (!t) return self.postMessage({ id, kind, error: "Unknown task." });
  self.postMessage({ id, kind, result: kind === "test" ? runTests(code, t) : profile(code, t) });
};
