// Writes out every payload packed into a built main.js (scripts/build/pack.mjs),
// as readable files named after their source, for anyone reviewing main.js:
//
//   node scripts/build/unpack.mjs main.js [out-dir]     (default: main.js.unpacked/)
//
// Each payload is base64 of DEFLATEd UTF-8, the same as the plugin's own
// `inflateFromBase64` reads; its source path is the string beside it
// (`packedFrom`). Workers come out as the JavaScript they run, data modules as
// JSON, text files as they were bundled.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { inflateSync, strFromU8 } from "fflate";

const PAYLOAD = /inflateFromBase64\("([A-Za-z0-9+/=]+)"\)/g;
const LABEL = /"packedFrom",\{value:"([^"]+)"\}|"packedFrom", \{ value: "([^"]+)" \}/;

/** Every payload in `bundle`, unpacked, with the source it was made from. */
export function unpackAll(bundle) {
  const found = [];
  for (const match of bundle.matchAll(PAYLOAD)) {
    const after = bundle.slice(match.index + match[0].length, match.index + match[0].length + 600);
    const label = LABEL.exec(after);
    const text = strFromU8(inflateSync(Buffer.from(match[1], "base64")));
    found.push({
      from: label ? (label[1] ?? label[2]) : `payload-${found.length + 1}`,
      packed: match[1].length,
      text,
    });
  }
  return found;
}

/** A file name for a payload's source: "src/view/read-worker.ts (worker)" -> "src__view__read-worker.ts.worker.js". */
export function outName(from, text) {
  const worker = from.endsWith(" (worker)");
  const base = from.replace(/ \(worker\)$/, "").replace(/[\\/]/g, "__");
  if (worker) return `${base}.worker.js`;
  return /\.ts$/.test(base) && /^\s*[[{]/.test(text) ? `${base}.json` : base;
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [input = "main.js", outDir = `${input}.unpacked`] = process.argv.slice(2);
  const payloads = unpackAll(readFileSync(input, "utf8"));
  mkdirSync(outDir, { recursive: true });
  for (const { from, packed, text } of payloads) {
    const name = outName(from, text);
    writeFileSync(path.join(outDir, name), text);
    console.log(
      `${(packed / 1024).toFixed(0).padStart(5)} KB packed -> ${(text.length / 1024).toFixed(0).padStart(5)} KB  ${name}`,
    );
  }
  console.log(`${payloads.length} payloads written to ${outDir}`);
}
