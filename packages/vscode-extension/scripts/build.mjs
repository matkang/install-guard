import * as esbuild from "esbuild";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const minify = !process.argv.includes("--no-minify");

await esbuild.build({
  entryPoints: [path.join(root, "src/extension.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  external: ["vscode"],
  outfile: path.join(root, "dist/extension.js"),
  minify,
  legalComments: "none",
  sourcemap: false,
  logLevel: "info",
});

// Test bundle: analysis + license logic without the vscode host.
await esbuild.build({
  entryPoints: [path.join(root, "src/analysis.ts"), path.join(root, "src/license.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  outdir: path.join(root, "dist/test"),
  sourcemap: false,
  logLevel: "warning",
});

fs.mkdirSync(path.join(root, "data"), { recursive: true });
for (const f of ["npm-index.json.gz", "pypi-index.json.gz", "index-meta.json"]) {
  fs.copyFileSync(path.resolve(root, "../../data", f), path.join(root, "data", f));
}
const size = fs.statSync(path.join(root, "dist/extension.js")).size;
console.log(`dist/extension.js: ${(size / 1024).toFixed(1)} KiB`);
