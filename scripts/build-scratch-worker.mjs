// Bundles the scratchpad's runner into public/scratch-worker.js, so the same code the tests check is
// the code that runs in the browser. Runs before `dev` and `build`.
import { build } from "esbuild";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
await build({
  entryPoints: [join(root, "src/lib/engine/scratchWorker.ts")],
  outfile: join(root, "public/scratch-worker.js"),
  bundle: true,
  format: "iife",
  target: "es2020",
  minify: true,
  legalComments: "none",
});
