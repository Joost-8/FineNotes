#!/usr/bin/env node
/**
 * Uploads the dictionary packs scripts/dictionary-build.mjs made to the
 * `dictionary-<DICTIONARY_VERSION>` release of Joost-8/FineNotes-templates, where the plugin
 * downloads them (src/translate/dictionary-catalog.ts).
 *
 *   node scripts/dictionary-mirror.mjs <the build's out folder> [--notes-only]
 *
 * - Creates the release when it is missing, with notes crediting Wiktionary
 *   (CC BY-SA 4.0) and wiktextract, and listing every file, its size and
 *   SHA-256.
 * - Each pack is checked against the catalogue (size, SHA-256) before it is
 *   uploaded; one already in the release is skipped when it is the same file
 *   (size and GitHub's SHA-256), so a run that stopped can simply be started
 *   again. A different file under the same name stops the run: released
 *   files are never replaced (build a new --version instead).
 * - Pushes nothing to git and makes no tag in the FineNotes repository.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "Joost-8/FineNotes-templates";
const HERE = dirname(fileURLToPath(import.meta.url));
// The release the catalogue points at: dictionary-<DICTIONARY_VERSION>.
const version = readFileSync(join(HERE, "../src/translate/dictionary-catalog.ts"), "utf8").match(
  /DICTIONARY_VERSION = "(\d+)"/,
)?.[1];
if (!version) throw new Error("no DICTIONARY_VERSION in src/translate/dictionary-catalog.ts");
const TAG = `dictionary-${version}`;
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
    "Changed: at most four glosses per word and part of speech, each cut to 180 characters; obsolete, archaic and rare forms, and entries that are not words (characters, affixes, symbols), left out. These packs are shared under CC BY-SA 4.0 too.",
    "",
    'A pack starts with the line "FNDICT2", then a JSON index line ({lang, chunks: [[first key, offset, length]]}), then gzipped chunks of UTF-8 text, one line per word and part of speech: key, word, part of speech, glosses (separated by U+001F), dictionary form.',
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
      '.[] | [.name, .size, (.digest // "")] | @tsv',
    );
    const map = new Map();
    for (const line of listed.trim().split("\n")) {
      if (!line) continue;
      const [name, size, digest] = line.split("\t");
      map.set(name, { size: Number(size), digest: digest.replace(/^sha256:/, "") });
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
    `Dictionaries ${version}`,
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
  const there = have.get(file);
  if (there) {
    // Released files never change: installed copies check them by SHA-256.
    if (there.size !== bytes || (there.digest && there.digest !== sha256)) {
      throw new Error(
        `${file}: ${TAG} already holds a different file. Build again with a new --version.`,
      );
    }
    skipped++;
    continue;
  }
  const path = join(work, file);
  const body = readFileSync(path);
  const sha = createHash("sha256").update(body).digest("hex");
  if (body.length !== bytes || sha !== sha256)
    throw new Error(`${file}: not the file the catalogue lists`);
  gh("release", "upload", TAG, path, "-R", REPO);
  done++;
  console.log(`${done + skipped}/${rows.length} ${file}`);
}
console.log(`uploaded ${done}, already there ${skipped}`);
