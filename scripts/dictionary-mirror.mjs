#!/usr/bin/env node
/**
 * Uploads the dictionary packs scripts/dictionary-build.mjs made to the
 * `dictionary-1` release of Joost-8/FineNotes-templates, where the plugin
 * downloads them (src/translate/dictionary-catalog.ts).
 *
 *   node scripts/dictionary-mirror.mjs <the build's out folder> [--notes-only]
 *
 * - Creates the release when it is missing, with notes crediting Wiktionary
 *   (CC BY-SA 4.0) and wiktextract, and listing every file, its size and
 *   SHA-256.
 * - Each pack is checked against the catalogue (size, SHA-256) before it is
 *   uploaded; one already in the release with the right size is skipped, so
 *   a run that stopped can simply be started again.
 * - Pushes nothing to git and makes no tag in the FineNotes repository.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = "Joost-8/FineNotes-templates";
const TAG = "dictionary-1";
const work = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: dictionary-mirror.mjs <out folder>");
/** [lang, file, bytes, sha256, lines, bytes unzipped], as the build wrote them. */
const rows = JSON.parse(readFileSync(join(work, "dictionary-sources.json"), "utf8"));

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 << 20 });

function notes() {
  const total = rows.reduce((sum, r) => sum + r[2], 0);
  return [
    'Dictionaries for FineNotes\' "Translate": the meanings shown under a single word, on the device.',
    "The plugin downloads a language's pack with its translation model and checks it by size and SHA-256.",
    "",
    "Made from Wiktionary (English edition, https://en.wiktionary.org), licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/), by the Wiktionary contributors.",
    'Extracted with wiktextract (Tatu Ylonen, "Wiktextract: Wiktionary as Machine-Readable Structured Data", LREC 2022) as published on https://kaikki.org.',
    "Changed: shortened to at most four glosses per word and part of speech, obsolete and archaic senses left out. These packs are shared under CC BY-SA 4.0 too.",
    "",
    "A pack is gzipped UTF-8 text, one line per word and part of speech: key, word, part of speech, glosses (separated by U+001F), dictionary form.",
    "",
    `${rows.length} files, ${(total / 1e6).toFixed(0)} MB.`,
    "",
    "| File | Lines | Size | SHA-256 |",
    "| --- | --- | --- | --- |",
    ...rows.map(
      (r) =>
        `| ${r[1]} | ${r[4].toLocaleString("en")} | ${r[2].toLocaleString("en")} B | ${r[3]} |`,
    ),
    "",
  ].join("\n");
}

function releaseAssets() {
  try {
    const id = gh("api", `repos/${REPO}/releases/tags/${TAG}`, "--jq", ".id").trim();
    const listed = gh(
      "api",
      "--paginate",
      `repos/${REPO}/releases/${id}/assets?per_page=100`,
      "--jq",
      ".[] | [.name, .size] | @tsv",
    );
    const map = new Map();
    for (const line of listed.trim().split("\n")) {
      if (!line) continue;
      const [name, size] = line.split("\t");
      map.set(name, Number(size));
    }
    return map;
  } catch {
    return null;
  }
}

const notesFile = join(work, "NOTES.md");
writeFileSync(notesFile, notes());
let have = releaseAssets();
if (!have) {
  gh(
    "release",
    "create",
    TAG,
    "-R",
    REPO,
    "--title",
    "Dictionaries 1",
    "--notes-file",
    notesFile,
    "--latest=false",
  );
  have = new Map();
  console.log(`created release ${TAG}`);
} else {
  gh("release", "edit", TAG, "-R", REPO, "--notes-file", notesFile);
}
if (process.argv.includes("--notes-only")) process.exit(0);

let done = 0;
let skipped = 0;
for (const [, file, bytes, sha256] of rows) {
  if (have.get(file) === bytes) {
    skipped++;
    continue;
  }
  const path = join(work, file);
  const body = readFileSync(path);
  const sha = createHash("sha256").update(body).digest("hex");
  if (body.length !== bytes || sha !== sha256)
    throw new Error(`${file}: not the file the catalogue lists`);
  if (have.has(file)) gh("release", "delete-asset", TAG, file, "-R", REPO, "-y");
  gh("release", "upload", TAG, path, "-R", REPO);
  done++;
  console.log(`${done + skipped}/${rows.length} ${file}`);
}
console.log(`uploaded ${done}, already there ${skipped}`);
