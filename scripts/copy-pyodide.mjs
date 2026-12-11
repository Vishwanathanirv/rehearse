// Copies the Python runtime (Pyodide, from node_modules) into public/pyodide, so the scratchpad's Python runner is
// served by this site and loads from nowhere else. The files are large and come from the package, so they are not
// kept in the repository. Runs before `dev` and `build`.
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules/pyodide");
const to = join(root, "public/pyodide");
const FILES = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];

if (!existsSync(from)) throw new Error("Run npm install first: node_modules/pyodide is missing.");
mkdirSync(to, { recursive: true });
for (const f of FILES) {
  const src = join(from, f);
  const dst = join(to, f);
  if (!existsSync(dst) || statSync(dst).size !== statSync(src).size || statSync(dst).mtimeMs < statSync(src).mtimeMs) copyFileSync(src, dst);
}
