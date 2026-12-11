/**
 * Runs a candidate's function against a task. Used inside the sandbox page's worker, and directly
 * in tests, so the harness that is tested is the one that runs.
 */
import { FLOOR_MS, SIZES, type Sample } from "./bigO";
import type { Task } from "./tasks";

export type TestResult = { name: string; pass: boolean; error?: string };
export type Ran = { ok: true; tests: TestResult[]; passed: number } | { ok: false; error: string };

/** Turns the candidate's source into the function it defines, or says why it cannot. */
export function load(code: string, name: string): { fn: (...a: unknown[]) => unknown } | { error: string } {
  try {
    // The sandbox page has no network, no cookies and no page to reach; this only runs there.
    const make = new Function(`"use strict";\n${code}\nreturn typeof ${name} === "function" ? ${name} : undefined;`);
    const fn = make() as ((...a: unknown[]) => unknown) | undefined;
    return fn ? { fn } : { error: `Define a function named ${name}.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

const fresh = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function runTests(code: string, task: Task): Ran {
  const l = load(code, task.fn);
  if ("error" in l) return { ok: false, error: l.error };
  const tests = task.tests.map((t): TestResult => {
    try {
      const args = fresh(t.args);
      const out = l.fn(...args);
      return { name: t.name, pass: Boolean(t.ok(out, args)) };
    } catch (e) {
      return { name: t.name, pass: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  return { ok: true, tests, passed: tests.filter((t) => t.pass).length };
}

const BATCH_MAX = 4000;
/** The most text one timing batch may copy at once, so an empty function on a large input cannot exhaust memory. */
export const MAX_CLONED_CHARS = 8_000_000;

export type Profile = { samples: Sample[]; stoppedAt: number | null; wrong: boolean };

/** One call per input size, repeated while it is too quick to time, and stopped once a size takes too long. */
export function profile(code: string, task: Task, now: () => number = () => performance.now(), slowMs = 1500): Profile | { error: string } {
  const l = load(code, task.fn);
  if ("error" in l) return { error: l.error };
  // Untimed calls first. A function that has only just been defined runs in the interpreter, which
  // can be ten times slower than the optimised code it becomes, and that would flatten the curve at
  // the small sizes and hide a quadratic. Stops early for anything slow, so a heavy solution is not run twice.
  for (const [n, calls] of [[100, 60], [1000, 12]] as const) {
    for (let i = 0; i < calls; i++) {
      const args = task.scale(n);
      const a = now();
      try {
        l.fn(...args);
      } catch {
        break;
      }
      if (now() - a > 40) break;
    }
  }
  const samples: Sample[] = [];
  let stoppedAt: number | null = null;
  let wrong = false;
  for (const n of SIZES) {
    const base = task.scale(n);
    const once = (): number => {
      const args = fresh(base);
      const a = now();
      l.fn(...args);
      return now() - a;
    };
    let t1: number;
    try {
      t1 = once();
    } catch {
      wrong = true;
      break;
    }
    // Browser clocks tick in tenths of a millisecond, so a call that quick is timed in a batch and divided.
    // Every call in a batch needs its own copy of the input, so the batch is also capped by how much that copies.
    const weight = Math.max(1, JSON.stringify(base).length);
    const k = t1 >= 1 ? 1 : Math.max(1, Math.min(BATCH_MAX, Math.ceil(5 / Math.max(t1, 0.001)), Math.floor(MAX_CLONED_CHARS / weight)));
    // A single call is only used to pick the batch size. On a clock that ticks every tenth of a millisecond it often
    // reads exactly zero, and as the fastest reading that zero would win. Only a call slow enough to be read
    // accurately on its own is kept.
    const times: number[] = k === 1 ? [t1] : [];
    for (let rep = 0; rep < 3 && t1 <= slowMs; rep++) {
      const sets = Array.from({ length: k }, () => fresh(base));
      const a = now();
      try {
        for (const args of sets) l.fn(...args);
      } catch {
        wrong = true;
        break;
      }
      times.push((now() - a) / k);
    }
    // Pre-emption and garbage collection only ever add time, so the fastest repeat is the truest one.
    const best = Math.min(...times);
    samples.push({ n, ms: Math.max(best, 0) });
    if (t1 > slowMs) {
      stoppedAt = n;
      break;
    }
  }
  return { samples, stoppedAt, wrong };
}

export { FLOOR_MS };
