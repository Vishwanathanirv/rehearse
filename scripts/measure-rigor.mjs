// Bundles and runs scripts/measure-rigor.ts. esbuild resolves the @/ paths from tsconfig.
import { build } from "esbuild";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "rigor-"));
const outfile = join(dir, "measure.cjs");
await build({ entryPoints: [join(root, "scripts/measure-rigor.ts")], outfile, bundle: true, platform: "node", format: "cjs", target: "node20", logLevel: "error", define: { __dirname: JSON.stringify(join(root, "scripts")) } });
await import(pathToFileURL(outfile).href);
