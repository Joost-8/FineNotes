// Builds the MathJax worker FineNotes downloads on the first equation
// (src/canvas/mathjax-asset.ts) and prints the size and SHA-256 to pin there.
// Usage: node scripts/mathjax-runtime.mjs [out-dir]   (default: build/mathjax)
// The file goes up as an asset of the templates repository's `mathjax-1`
// release; the build must be byte-for-byte the one pinned, so pin after
// building from the commit that ships, with the locked mathjax-full.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import esbuild from "esbuild";

const require = createRequire(import.meta.url);
const outDir = process.argv[2] ?? join("build", "mathjax");
const name = "fn-mathjax-1.js";
const version = JSON.parse(
  readFileSync(require.resolve("mathjax-full/package.json"), "utf8"),
).version;

const result = await esbuild.build({
  entryPoints: ["src/canvas/mathjax-worker.ts"],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2020",
  minify: true,
  legalComments: "eof",
  banner: {
    js: `/* FineNotes equation typesetter: MathJax ${version} (Apache-2.0, https://github.com/mathjax/MathJax-src) in a worker. */`,
  },
  logLevel: "warning",
});

const bytes = result.outputFiles[0].contents;
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, name), bytes);
const sha256 = createHash("sha256").update(bytes).digest("hex");
console.log(`${join(outDir, name)}\n  bytes: ${bytes.length}\n  sha256: ${sha256}`);
