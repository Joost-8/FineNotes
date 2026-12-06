#!/usr/bin/env node
/**
 * Builds the dictionary packs the Translate window shows meanings from
 * (src/translate/dictionary.ts), one per language the translator has, from
 * Wiktionary as wiktextract extracts it (kaikki.org).
 *
 *   node scripts/dictionary-build.mjs <raw-wiktextract-data.jsonl[.gz]> <out folder> --version <n>
 *
 * - Every build that changes a file is a new version: released files never
 *   change (dictionary-mirror.mjs refuses), since installed copies check them
 *   by SHA-256. A new version is a new release, dictionary-<n>, and a new
 *   folder version, so the plugin downloads the packs again.
 *
 * - Input: kaikki.org's raw English-Wiktionary extract
 *   (https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz), read as
 *   a stream: every language's entries, glosses in English.
 * - Output: `<lang>.dict` per language, chunked and gzipped
 *   (dictionary-pack.mjs; no timestamps, so a rebuild of the same data is
 *   byte-identical), and src/translate/dictionary-catalog.ts with each
 *   file's size and SHA-256.
 * - Kept per word and part of speech: at most MAX_GLOSSES glosses of at most
 *   MAX_GLOSS characters, the most specific gloss of each sense; for an
 *   inflected form, its lemma. Obsolete and archaic senses, and entries
 *   that are not words (characters, affixes, symbols), are left out.
 * - Wiktionary's text is CC BY-SA 4.0; the release notes credit it.
 * - Pushes nothing and uploads nothing: scripts/dictionary-mirror.mjs does.
 */

import { createHash } from "node:crypto";
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";
import { chunkedFile, sortLines } from "./dictionary-pack.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const MAX_GLOSSES = 4;
const MAX_GLOSS = 180;
const SKIP_POS = new Set([
  "character",
  "symbol",
  "prefix",
  "suffix",
  "infix",
  "interfix",
  "circumfix",
  "affix",
  "combining_form",
  "romanization",
  "punct",
  "soft-redirect",
  "root",
  "syllable",
]);
const SKIP_TAGS = new Set(["obsolete", "archaic", "no-gloss", "rare-form"]);
const POS_NAMES = {
  adj: "adjective",
  adv: "adverb",
  name: "name",
  pron: "pronoun",
  prep: "preposition",
  postp: "postposition",
  conj: "conjunction",
  intj: "interjection",
  num: "numeral",
  det: "determiner",
  abbrev: "abbreviation",
  prep_phrase: "phrase",
  adv_phrase: "phrase",
  circumpos: "circumposition",
};

const [input, outArg] = process.argv.slice(2);
const at = process.argv.indexOf("--version");
const version = at > 0 ? process.argv[at + 1] : "";
if (!input || !outArg || !/^[1-9][0-9]*$/.test(version ?? "")) {
  throw new Error(
    "usage: dictionary-build.mjs <raw-wiktextract-data.jsonl[.gz]> <out folder> --version <n>",
  );
}
const out = resolve(outArg);
mkdirSync(out, { recursive: true });

/** The languages the translator has, as dictionary packs name them (catalog.ts). */
function languages() {
  const catalog = readFileSync(join(ROOT, "src/translate/catalog.ts"), "utf8");
  const codes = new Set();
  for (const m of catalog.matchAll(/\["([a-zA-Z-]+)","([a-zA-Z-]+)","/g)) {
    codes.add(m[1]);
    codes.add(m[2]);
  }
  return new Set([...codes].map((c) => (c.startsWith("zh") ? "zh" : c)));
}

/** As dictionary.ts's `dictionaryKey`. */
function key(text) {
  return text
    .normalize("NFC")
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, "")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("und");
}

const clean = (s) => s.replace(/[\t\n\r\u001f]+/g, " ").trim();

function gloss(text) {
  const g = clean(text);
  return g.length > MAX_GLOSS ? `${g.slice(0, MAX_GLOSS - 1).trimEnd()}…` : g;
}

const wanted = languages();

/** Whether any "lang_code" in a raw line is one we ship. */
function namesWanted(raw) {
  for (
    let at = raw.indexOf('"lang_code": "');
    at >= 0;
    at = raw.indexOf('"lang_code": "', at + 1)
  ) {
    if (wanted.has(raw.slice(at + 14, raw.indexOf('"', at + 14)))) return true;
  }
  return false;
}
/** lang → Map(line key "key\tword\tpos" → { glosses: Set, lemma }) */
const packs = new Map([...wanted].map((l) => [l, new Map()]));
let read = 0;
let kept = 0;

const stream = createReadStream(input);
const lines = createInterface({
  input: input.endsWith(".gz") ? stream.pipe(createGunzip()) : stream,
  crlfDelay: Infinity,
});
for await (const raw of lines) {
  read++;
  if (read % 500_000 === 0)
    console.error(`${read.toLocaleString("en")} read, ${kept.toLocaleString("en")} kept`);
  // Cheap filter before parsing: skip a line naming none of our languages.
  // Etymologies and translations nest other "lang_code"s, so the first one
  // in a line is often not the entry's own: look at every one.
  if (!namesWanted(raw)) continue;
  let entry;
  try {
    entry = JSON.parse(raw);
  } catch {
    continue;
  }
  const code = entry.lang_code;
  if (!wanted.has(code) || typeof entry.word !== "string" || SKIP_POS.has(entry.pos)) continue;
  const word = clean(entry.word);
  const k = key(word);
  if (!k || k.length > 60) continue;
  const pos = POS_NAMES[entry.pos] ?? clean(String(entry.pos ?? ""));
  const id = `${k}\t${word}\t${pos}`;
  const pack = packs.get(code);
  let line = pack.get(id);
  for (const sense of entry.senses ?? []) {
    if ((sense.tags ?? []).some((t) => SKIP_TAGS.has(t))) continue;
    const glosses = sense.glosses ?? sense.raw_glosses;
    const text = Array.isArray(glosses) ? glosses.at(-1) : null;
    if (typeof text !== "string" || !text.trim()) continue;
    line ??= { glosses: new Set(), lemma: "" };
    // A line is a form of another word ("plural of huis") only when its
    // first sense says so; "set" is not a form of "sett" for its fourth.
    const first = line.glosses.size === 0;
    if (line.glosses.size < MAX_GLOSSES) line.glosses.add(gloss(text));
    const of = sense.form_of?.[0]?.word ?? sense.alt_of?.[0]?.word;
    if (first && typeof of === "string" && key(of) !== k) line.lemma = clean(of);
  }
  if (line && !pack.has(id)) {
    pack.set(id, line);
    kept++;
  }
}
console.error(`${read.toLocaleString("en")} read, ${kept.toLocaleString("en")} kept`);

const rows = [];
for (const [lang, pack] of [...packs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
  if (pack.size === 0) {
    console.error(`${lang}: no entries, no pack`);
    continue;
  }
  const lines = sortLines(
    [...pack].map(([id, line]) => `${id}\t${[...line.glosses].join("\u001f")}\t${line.lemma}`),
  );
  const unzipped = lines.reduce((sum, l) => sum + Buffer.byteLength(l) + 1, 0);
  const gz = chunkedFile(lang, lines);
  const file = `${lang}.dict`;
  writeFileSync(join(out, file), gz);
  const sha256 = createHash("sha256").update(gz).digest("hex");
  rows.push([lang, file, gz.length, sha256, pack.size, unzipped]);
  console.error(
    `${lang}: ${pack.size.toLocaleString("en")} lines, ${(gz.length / 1e6).toFixed(1)} MB zipped, ${(unzipped / 1e6).toFixed(1)} MB unzipped`,
  );
}

const catalog = `/**
 * GENERATED by scripts/dictionary-build.mjs from Wiktionary (English
 * edition, as kaikki.org's wiktextract extracts it; CC BY-SA 4.0). Do not
 * edit by hand: build again, then upload with scripts/dictionary-mirror.mjs.
 *
 * One pack per language: [language, file in DICTIONARY_URL, bytes, sha256,
 * lines, bytes unzipped].
 *
 * PURE: data only.
 */

export const DICTIONARY_URL =
  "https://github.com/Joost-8/FineNotes-templates/releases/download/dictionary-${version}/";

export const DICTIONARY_VERSION = "${version}";

// prettier-ignore
export const DICTIONARIES: readonly (readonly [string, string, number, string, number, number])[] = [
${rows.map((r) => `    ${JSON.stringify(r)},`).join("\n")}
];
`;
writeFileSync(join(ROOT, "src/translate/dictionary-catalog.ts"), catalog);
writeFileSync(join(out, "dictionary-sources.json"), JSON.stringify(rows, null, 1));
console.error(`wrote ${rows.length} packs to ${out} and src/translate/dictionary-catalog.ts`);
