/**
 * The dictionary under a word in the Translate window: one pack per
 * language, built from Wiktionary by scripts/dictionary-build.mjs and
 * downloaded with that language's translation model. Meanings are
 * Wiktionary's English glosses.
 *
 * Pack lines are UTF-8 text, one per word and part of speech, sorted by
 * key (code-unit order, as JavaScript sorts strings):
 *
 *     huis\thuis\tnoun\thouse\u001fhome\t
 *     huizen\thuizen\tnoun\tplural of huis\thuis
 *
 * fields: key (`dictionaryKey`), the word as written, part of speech,
 * glosses (separated by U+001F), and for an inflected form its lemma. The
 * downloaded file holds them in gzipped chunks (`ChunkedDictionary`).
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
    files: [{ name: "words.dict", url: DICTIONARY_URL + file, bytes, sha256 }],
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

/** Where words are looked up: a whole pack (tests), or a chunked file. */
export interface WordSource {
  lines(text: string): Promise<DictionaryLine[]>;
}

/** The lines of a pack's text: the header line is optional (a chunk has none). */
export class DictionaryPack implements WordSource {
  /** Where each line starts. */
  private readonly starts: Uint32Array;

  constructor(
    private readonly text: string,
    readonly lang: string,
  ) {
    const starts: number[] = [];
    let at = text.startsWith("#") ? text.indexOf("\n") + 1 : 0;
    while (at >= 0 && at < text.length) {
      if (text[at] !== "\n" && text[at] !== "\r") starts.push(at);
      const next = text.indexOf("\n", at);
      at = next < 0 ? text.length : next + 1;
    }
    this.starts = Uint32Array.from(starts);
  }

  /** A whole pack from its text, with the header naming its language; null when it is not one. */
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

  /** Every line for a key, in pack order. */
  linesOfKey(key: string): DictionaryLine[] {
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

  lines(text: string): Promise<DictionaryLine[]> {
    return Promise.resolve(this.linesOfKey(dictionaryKey(text)));
  }
}

/** What a chunked file starts with, before its index line. */
export const FILE_MAGIC = "FNDICT2\n";
/** Chunks kept unzipped at once. */
const CHUNKS_HELD = 6;

/** The index of a chunked file: each chunk's first key, and where its gzip lies after the index. */
interface ChunkIndex {
  lang: string;
  /** [first key, offset, length]; offsets count from the first byte after the index line. */
  chunks: [string, number, number][];
}

/**
 * A dictionary file as downloaded: `FNDICT2\n`, one line of JSON (the
 * index), then the chunks, each a gzipped run of pack lines in key order;
 * no key's lines are split between two chunks. A lookup unzips only the
 * chunk its key falls in, so a language of a million lines costs its
 * zipped size in memory, not ten times that.
 */
export class ChunkedDictionary implements WordSource {
  private readonly held = new Map<number, Promise<DictionaryPack>>();

  private constructor(
    private readonly bytes: Uint8Array,
    private readonly dataStart: number,
    private readonly index: ChunkIndex,
    private readonly unzip: (gz: Uint8Array) => Promise<string>,
  ) {}

  /** The file's dictionary, or null when the bytes are not one. `unzip` gunzips a chunk to text. */
  static parse(
    bytes: Uint8Array,
    unzip: (gz: Uint8Array) => Promise<string>,
  ): ChunkedDictionary | null {
    const magic = new TextEncoder().encode(FILE_MAGIC);
    if (bytes.length < magic.length || magic.some((b, i) => bytes[i] !== b)) return null;
    const end = bytes.indexOf(10, magic.length);
    if (end < 0) return null;
    try {
      const index = JSON.parse(
        new TextDecoder().decode(bytes.subarray(magic.length, end)),
      ) as ChunkIndex;
      if (typeof index.lang !== "string" || !Array.isArray(index.chunks)) return null;
      return new ChunkedDictionary(bytes, end + 1, index, unzip);
    } catch {
      return null;
    }
  }

  get lang(): string {
    return this.index.lang;
  }

  /** The chunk a key falls in: the last whose first key is not after it; -1 before the first. */
  chunkOf(key: string): number {
    const chunks = this.index.chunks;
    let lo = 0;
    let hi = chunks.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (chunks[mid][0] <= key) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  private chunk(i: number): Promise<DictionaryPack> {
    const cached = this.held.get(i);
    if (cached) {
      // Most recently used last.
      this.held.delete(i);
      this.held.set(i, cached);
      return cached;
    }
    const [, offset, length] = this.index.chunks[i];
    const start = this.dataStart + offset;
    const made = this.unzip(this.bytes.subarray(start, start + length)).then(
      (text) => new DictionaryPack(text, this.index.lang),
    );
    made.catch(() => this.held.delete(i));
    this.held.set(i, made);
    while (this.held.size > CHUNKS_HELD) {
      const oldest = this.held.keys().next().value;
      if (oldest === undefined) break;
      this.held.delete(oldest);
    }
    return made;
  }

  async lines(text: string): Promise<DictionaryLine[]> {
    const key = dictionaryKey(text);
    const i = key ? this.chunkOf(key) : -1;
    if (i < 0) return [];
    return (await this.chunk(i)).linesOfKey(key);
  }
}

/** One meaning as the Translate window lists it. */
export interface Meaning {
  pos: string;
  gloss: string;
}

/** Glosses that are rarely what a reader of a selected word wants. */
const ASIDE = /^(initialism|acronym|abbreviation|clipping|ellipsis) of\b/i;

/** A line's glosses as meanings, names and abbreviations ("Initialism of …") apart. */
function split(lines: DictionaryLine[]): { plain: Meaning[]; aside: Meaning[] } {
  const plain: Meaning[] = [];
  const aside: Meaning[] = [];
  for (const line of lines) {
    for (const gloss of line.glosses) {
      (line.pos === "name" || ASIDE.test(gloss) ? aside : plain).push({ pos: line.pos, gloss });
    }
  }
  return { plain, aside };
}

/**
 * The meanings to show for `text`, at most `max`, in the order a reader
 * wants them: for an inflected form the gloss that says so ("plural of
 * huis") and the first two meanings of its dictionary form (one step only),
 * then the word's other meanings, then the rest of the dictionary form's.
 * Names and abbreviations come last.
 */
export async function meanings(source: WordSource, text: string, max = 5): Promise<Meaning[]> {
  const out: Meaning[] = [];
  const seen = new Set<string>();
  const add = (list: Meaning[]): void => {
    for (const { pos, gloss } of list) {
      const id = `${pos}\u0000${gloss}`;
      if (out.length >= max || seen.has(id)) continue;
      seen.add(id);
      out.push({ pos, gloss });
    }
  };
  // A key holds every spelling of a word ("set", "SET", "Set"): the one as
  // written, or the plain lower-case word, before the others.
  const written = text.normalize("NFC").trim();
  const near = (l: DictionaryLine): number =>
    l.word === written || l.word === l.word.toLowerCase() ? 0 : 1;
  const own = [...(await source.lines(text))].sort((a, b) => near(a) - near(b));
  const key = dictionaryKey(text);
  const heads: { plain: Meaning[]; aside: Meaning[] }[] = [];
  const looked = new Set<string>([key]);
  for (const line of own) {
    const head = line.lemma ? dictionaryKey(line.lemma) : "";
    if (!head || looked.has(head)) continue;
    looked.add(head);
    // "running" (verb) wants run's verb senses first, not its adjective's.
    const same = (l: DictionaryLine): number => (l.pos === line.pos ? 0 : 1);
    const lines = [...(await source.lines(head))];
    heads.push(split(lines.sort((a, b) => same(a) - same(b) || near(a) - near(b))));
  }
  const inflected = split(own.filter((l) => l.lemma));
  const others = split(own.filter((l) => !l.lemma));
  add(inflected.plain);
  for (const head of heads) add(head.plain.slice(0, 2));
  add(others.plain);
  for (const head of heads) add(head.plain);
  add([...inflected.aside, ...others.aside, ...heads.flatMap((h) => h.aside)]);
  return out;
}
