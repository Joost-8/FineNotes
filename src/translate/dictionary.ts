/**
 * The dictionary under a word in the Translate window: one pack per
 * language, built from Wiktionary by scripts/dictionary/build.mjs and
 * downloaded with that language's translation model. Meanings are
 * Wiktionary's English glosses.
 *
 * A pack, once unzipped, is UTF-8 text: a header line, then one line per
 * word and part of speech, sorted by key (code-unit order, as JavaScript
 * sorts strings):
 *
 *     #finenotes-dictionary 1 nl
 *     huis\thuis\tnoun\thouse\u001fhome\t
 *     huizen\thuizen\tnoun\tplural of huis\thuis
 *
 * fields: key (`dictionaryKey`), the word as written, part of speech,
 * glosses (separated by U+001F), and for an inflected form its lemma.
 *
 * PURE: no DOM, no Obsidian, no network.
 */

import type { ModelAsset } from "../downloads/model-manifest";
import { DICTIONARIES, DICTIONARY_URL, DICTIONARY_VERSION } from "./dictionary-catalog";

export const PACK_HEADER = "#finenotes-dictionary 1";
/** Glosses separate with this in a pack line. */
export const GLOSS_SEP = "\u001f";

/** One line of a pack: a word in one part of speech. */
export interface DictionaryLine {
  word: string;
  pos: string;
  glosses: string[];
  /** For an inflected form ("huizen"), its dictionary form ("huis"). */
  lemma: string | null;
}

/**
 * How a word is looked up: Unicode-normalised, lower case, inner spaces
 * single, and without the punctuation a selection drags along ("word,").
 */
export function dictionaryKey(text: string): string {
  return text
    .normalize("NFC")
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, "")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("und");
}

/** Whether a text is short enough to be a dictionary word: at most three words. */
export function isLookupText(text: string): boolean {
  const key = dictionaryKey(text);
  return key.length > 0 && key.length <= 60 && key.split(" ").length <= 3;
}

/** The pack a language's words are in: Chinese in either script is one. */
export function dictionaryLanguage(code: string): string {
  return code.startsWith("zh") ? "zh" : code;
}

/** A dictionary's asset id ("dictionary-nl"). */
export function dictionaryId(lang: string): string {
  return `dictionary-${lang}`;
}

/** The folder a pack is kept in, beside the translation models. */
const FOLDER_PREFIX = "translation/dictionary-";

/**
 * The dictionary for text in `code` as a downloadable model, or null when
 * there is no pack for it. `label` and `purpose` come from the caller
 * (translated).
 */
export function dictionaryAsset(
  code: string,
  label: string,
  purpose: string,
  catalog: typeof DICTIONARIES = DICTIONARIES,
): ModelAsset | null {
  const lang = dictionaryLanguage(code);
  const row = catalog.find(([l]) => l === lang);
  if (!row) return null;
  const [, file, bytes, sha256] = row;
  return {
    id: dictionaryId(lang),
    label,
    purpose,
    version: DICTIONARY_VERSION,
    format: 1,
    folder: FOLDER_PREFIX + lang,
    files: [{ name: "words.dict.gz", url: DICTIONARY_URL + file, bytes, sha256 }],
    chunkBytes: 8 * 1024 * 1024,
  };
}

/** The language a `translation/dictionary-<lang>` folder name holds, or null. */
export function dictionaryOfFolder(
  name: string,
  catalog: typeof DICTIONARIES = DICTIONARIES,
): string | null {
  const prefix = FOLDER_PREFIX.slice(FOLDER_PREFIX.indexOf("/") + 1);
  if (!name.startsWith(prefix)) return null;
  const lang = name.slice(prefix.length);
  return catalog.some(([l]) => l === lang) ? lang : null;
}

export class DictionaryPack {
  /** Where each line after the header starts. */
  private readonly starts: Uint32Array;

  private constructor(
    private readonly text: string,
    readonly lang: string,
  ) {
    const starts: number[] = [];
    let at = text.indexOf("\n") + 1;
    while (at > 0 && at < text.length) {
      starts.push(at);
      const next = text.indexOf("\n", at);
      at = next < 0 ? text.length : next + 1;
    }
    this.starts = Uint32Array.from(starts);
  }

  /** A pack from its unzipped text, or null when it is not one. */
  static parse(text: string): DictionaryPack | null {
    const end = text.indexOf("\n");
    const header = (end < 0 ? text : text.slice(0, end)).replace(/\r$/, "");
    if (!header.startsWith(PACK_HEADER + " ")) return null;
    return new DictionaryPack(text, header.slice(PACK_HEADER.length + 1).trim());
  }

  get size(): number {
    return this.starts.length;
  }

  private keyAt(i: number): string {
    const start = this.starts[i];
    return this.text.slice(start, this.text.indexOf("\t", start));
  }

  private lineAt(i: number): DictionaryLine {
    const start = this.starts[i];
    let end = this.text.indexOf("\n", start);
    if (end < 0) end = this.text.length;
    const [, word = "", pos = "", glosses = "", lemma = ""] = this.text
      .slice(start, end)
      .replace(/\r$/, "")
      .split("\t");
    return {
      word,
      pos,
      glosses: glosses ? glosses.split(GLOSS_SEP) : [],
      lemma: lemma || null,
    };
  }

  /** Every line for `text`'s key, in pack order. */
  lines(text: string): DictionaryLine[] {
    const key = dictionaryKey(text);
    if (!key) return [];
    let lo = 0;
    let hi = this.starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.keyAt(mid) < key) lo = mid + 1;
      else hi = mid;
    }
    const out: DictionaryLine[] = [];
    for (let i = lo; i < this.starts.length && this.keyAt(i) === key; i++) out.push(this.lineAt(i));
    return out;
  }
}

/** One meaning as the Translate window lists it. */
export interface Meaning {
  pos: string;
  gloss: string;
}

/**
 * The meanings to show for `text`, at most `max`: its own glosses first;
 * for an inflected form, the gloss that says so ("plural of huis"), then
 * its dictionary form's meanings, one step only.
 */
export function meanings(pack: DictionaryPack, text: string, max = 5): Meaning[] {
  const out: Meaning[] = [];
  const seen = new Set<string>();
  const add = (pos: string, gloss: string): void => {
    const id = `${pos}\u0000${gloss}`;
    if (out.length >= max || seen.has(id)) return;
    seen.add(id);
    out.push({ pos, gloss });
  };
  const lemmas: string[] = [];
  for (const line of pack.lines(text)) {
    for (const gloss of line.glosses) add(line.pos, gloss);
    if (line.lemma && !lemmas.includes(line.lemma)) lemmas.push(line.lemma);
  }
  const key = dictionaryKey(text);
  for (const lemma of lemmas) {
    if (dictionaryKey(lemma) === key) continue;
    for (const line of pack.lines(lemma)) {
      if (line.lemma) continue;
      for (const gloss of line.glosses) add(line.pos, gloss);
    }
  }
  return out;
}
