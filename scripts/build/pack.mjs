// Packing for main.js: text and data the bundle carries are stored DEFLATEd
// as base64 and unpacked by src/model/compress.ts's `inflateFromBase64` when
// the module that holds them first runs. Obsidian Sync's Standard plan does
// not sync a file over 5 MB, and the directory's review warns about one
// (RELEASE.md, "Bundle size").
//
// What is packed, and when it unpacks:
// - imported .txt and .md files (the word list, CHANGELOG.md, the translation
//   runtime's glue): a string, as esbuild's "text" loader gave;
// - the inlined workers (`worker:` imports): their bundled source;
// - generated data modules (DATA_MODULES): their exports, as JSON.
// Every packed module but the data modules and the changelog is reached only
// through `import()`, so it unpacks when first used, not at plugin load.
//
// Deterministic: the same input gives the same bytes, so a release rebuilt
// from its tag stays byte-identical.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import esbuild from "esbuild";
import { deflateSync, strToU8 } from "fflate";

/** Text to base64 of its DEFLATEd UTF-8, which `inflateFromBase64` reverses. */
export function packText(text) {
  return Buffer.from(deflateSync(strToU8(text), { level: 9 })).toString("base64");
}

/** How many releases "What's new" carries; the rest are linked. */
export const CHANGELOG_RELEASES = 8;

const RELEASE_HEADING = /^## \[\d+\.\d+\.\d+\]/gm;
const FULL_CHANGELOG = "https://github.com/Joost-8/FineNotes/blob/main/CHANGELOG.md";

/**
 * CHANGELOG.md as the plugin carries it: its `keep` newest releases, and a
 * link to the rest. The preamble and `## [Unreleased]` are never shown
 * (src/changelog.ts leaves out everything before the first release heading),
 * and the link joins the last release kept, the only place it is shown.
 */
export function releasedPart(markdown, keep = CHANGELOG_RELEASES) {
  const starts = [...markdown.matchAll(RELEASE_HEADING)].map((match) => match.index);
  if (starts.length === 0) return markdown;
  if (starts.length <= keep) return markdown.slice(starts[0]);
  const kept = markdown.slice(starts[0], starts[keep]).trimEnd();
  return `${kept}\n\nEarlier releases: [the full changelog on GitHub](${FULL_CHANGELOG}).\n`;
}

/** The generated data modules whose exports are packed as JSON. */
export const DATA_MODULES = [
  "src/canvas/ligature-lexicon.ts",
  "src/model/finenotes-guide-data.ts",
  "src/recognition/practice-pool.ts",
];

/** The repository, and where `inflateFromBase64` lives, for the modules the packing writes. */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COMPRESS_DIR = path.join(REPO, "src/model");

/** A file's path from the repository's root, with forward slashes: the label a payload carries. */
export function sourceLabel(file) {
  return path.relative(REPO, path.resolve(file)).split(path.sep).join("/");
}

/**
 * A CommonJS module whose exports are getters: `names` pairs each export
 * with an expression over `read()`, which unpacks `payload` with `unpack`
 * (an expression over `packed`, the unpacked text) once, at the first read.
 * esbuild turns every use of a name imported from a CommonJS module into a
 * property read where it is used, so nothing unpacks when the plugin loads,
 * only when the data is first needed (measured: the changelog and the three
 * data modules cost ~18 ms of a cold load when they unpacked at once).
 *
 * `from` (the source's path, `sourceLabel`) stays readable in main.js as
 * the module's hidden `packedFrom`: `scripts/build/unpack.mjs main.js`
 * writes every payload out under that name, for anyone reviewing main.js.
 */
function lazyModule(payload, unpack, names, from) {
  return (
    `"use strict";\n` +
    `let value;\n` +
    `const read = () => {\n` +
    `  if (value === undefined) {\n` +
    `    const packed = require("./compress").inflateFromBase64(${JSON.stringify(payload)});\n` +
    `    value = ${unpack};\n` +
    `  }\n` +
    `  return value;\n` +
    `};\n` +
    `Object.defineProperty(exports, "__esModule", { value: true });\n` +
    `Object.defineProperty(exports, "packedFrom", { value: ${JSON.stringify(from)} });\n` +
    names
      .map(
        ([name, of]) =>
          `Object.defineProperty(exports, ${JSON.stringify(name)}, { enumerable: true, get: () => ${of} });\n`,
      )
      .join("")
  );
}

/** A module whose default export is `text`, packed; it unpacks when first read. */
export function packedTextModule(text, from = "text") {
  return lazyModule(packText(text), "packed", [["default", "read()"]], from);
}

/**
 * Throws unless `value` is what JSON keeps exactly: strings, finite numbers,
 * booleans, null, arrays and plain objects, none of them `undefined`.
 */
export function assertJsonExact(value, where = "value") {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (Number.isFinite(value) && !Object.is(value, -0)) return;
    throw new Error(`${where} is ${value}, which JSON does not keep`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertJsonExact(item, `${where}[${index}]`));
    return;
  }
  if (typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto !== null && Object.getPrototypeOf(proto) !== null) {
      throw new Error(`${where} is not a plain object`);
    }
    for (const [key, item] of Object.entries(value)) assertJsonExact(item, `${where}.${key}`);
    return;
  }
  throw new Error(`${where} is a ${typeof value}, which JSON does not keep`);
}

/** A module with the same named exports as the data module `source`, packed as JSON; it unpacks when first read. */
export async function packedDataModule(source, file = "data module") {
  const js = await esbuild.transform(source, { loader: "ts", format: "cjs", target: "es2020" });
  const module = { exports: {} };
  vm.runInNewContext(js.code, {
    module,
    exports: module.exports,
    require: () => {
      throw new Error(`${file} imports at run time; only type imports can be packed`);
    },
  });
  const names = Object.keys(module.exports).filter((name) => name !== "__esModule");
  if (names.length === 0) throw new Error(`${file} exports nothing`);
  const data = {};
  for (const name of names) {
    assertJsonExact(module.exports[name], `${file}: ${name}`);
    data[name] = module.exports[name];
  }
  return lazyModule(
    packText(JSON.stringify(data)),
    "JSON.parse(packed)",
    names.map((name) => [name, `read()[${JSON.stringify(name)}]`]),
    file,
  );
}

/** The esbuild plugin that packs .txt and .md imports and the data modules. */
export function packPlugin(root) {
  const data = new Set(DATA_MODULES.map((file) => path.resolve(root, file)));
  return {
    name: "finenotes-pack",
    setup(build) {
      build.onLoad({ filter: /\.(txt|md)$/ }, async (args) => {
        let text = await readFile(args.path, "utf8");
        if (path.basename(args.path) === "CHANGELOG.md") text = releasedPart(text);
        const from = sourceLabel(args.path);
        return { contents: packedTextModule(text, from), loader: "js", resolveDir: COMPRESS_DIR };
      });
      build.onLoad({ filter: /\.ts$/ }, async (args) => {
        if (!data.has(path.resolve(args.path))) return undefined;
        const source = await readFile(args.path, "utf8");
        const contents = await packedDataModule(source, sourceLabel(args.path));
        return { contents, loader: "js", resolveDir: COMPRESS_DIR };
      });
    },
  };
}

/**
 * The source of an inlined worker module: the worker bundled on its own,
 * packed. With `stringless`, the English strings are replaced by a table
 * that throws when read: the worker's reply then carries an error and its
 * client does the work on the main thread instead (see STRINGLESS_WORKERS).
 */
export async function packedWorkerModule(entry, { minify, stringless }) {
  const plugins = stringless ? [stringlessPlugin()] : [];
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "iife",
    target: "es2020",
    minify,
    metafile: true,
    logLevel: "silent",
    plugins,
  });
  return {
    contents: packedTextModule(result.outputFiles[0].text, `${sourceLabel(entry)} (worker)`),
    inputs: Object.keys(result.metafile.inputs),
    bytes: result.outputFiles[0].text.length,
  };
}

/**
 * Workers that never show a string. `read-worker` reaches the i18n tables
 * only through model modules' command labels and captions, none of which
 * it calls; bundled with them, it carried every English string a second
 * time (~250 KB). tests/scripts/pack.test.ts runs the built worker on real
 * notebooks to hold this.
 */
export const STRINGLESS_WORKERS = ["src/view/read-worker.ts"];

/** The English table, for a stringless worker: reading any key throws. */
export const STRINGLESS_TABLE =
  `const fail = () => { throw new Error("this worker has no strings"); };\n` +
  `export const EN = new Proxy({}, { get: fail, has: fail, getOwnPropertyDescriptor: fail, ownKeys: fail });\n`;

function stringlessPlugin() {
  return {
    name: "finenotes-stringless",
    setup(build) {
      build.onLoad({ filter: /[\\/]src[\\/]i18n[\\/]en[\\/]index\.ts$/ }, () => ({
        contents: STRINGLESS_TABLE,
        loader: "js",
      }));
    },
  };
}
