/**
 * "Search this notebook": find a word across every page and say which pages
 * hold it, so a tap can jump there.
 *
 * Handwriting is searched through its transcription — there is no text in a
 * stroke — from two places:
 *
 * - the note's own text layer (AI → Transcribe), one entry per page
 *   (`src/recognition/page-transcripts.ts`);
 * - the transcript server's sidecar file, `Title.transcript.md` beside the
 *   note (or `_transcript.md` in a notebook folder), which uses the same
 *   `<!--goodobsidian-page key hash-->` markers under its own headings.
 *
 * Typed text boxes are searched as they are, and so is the printed text of
 * a PDF page (#112, read with pdf.js by the view). Matching ignores case and
 * accents; every word of the query must be on the page, in any order. A
 * page holding the words as typed, one after another (a phrase: "recipe for
 * defining"), comes first, and there only the phrase is a match.
 *
 * PURE: no DOM, no Obsidian.
 */

import type { Page } from "../model/document";
import { isFolderNotebook } from "../model/folder-notebook";
import { onShownLayers } from "../model/layers";
import { OWN_FOLDER_TRANSCRIPTS, inkFileSuffix } from "../model/new-notebook";
import { SPOT_TAIL } from "../model/spot-link";
import { pageKeys, parsePageTranscripts } from "../recognition/page-transcripts";
export type SourceKind = "handwriting" | "text" | "pdf";

export interface PageSource {
  kind: SourceKind;
  text: string;
  /**
   * This device's own reading of the handwriting (Grape), not a
   * transcription: it misreads a letter here and there, so Home's search
   * lets a word be a little off in it.
   */
  guess?: true;
  /** The text box it is, for a text box's text (#112's results list). */
  boxId?: string;
}

/** Everything searchable on one page. */
export interface PageText {
  pageIndex: number;
  sources: PageSource[];
}

export interface Snippet {
  kind: SourceKind;
  before: string;
  match: string;
  after: string;
}

export interface SearchHit {
  pageIndex: number;
  /** Occurrences of any query word on the page, or of the phrase on a phrase page. */
  count: number;
  /** The page holds the query's words as typed, one after another. */
  phrase: boolean;
  /** The first few, in reading order, with some context. */
  snippets: Snippet[];
}

/**
 * Where the transcript server keeps a note's transcriptions: `Title.transcript.md`
 * beside `Title.notebook.md` / `.page.md` / `.ink.md`, or `_transcript.md`
 * beside a notebook folder's `_notebook.md` (the transcript server's
 * `GoodObsidian-transcripts` repo, `src/vault.ts`). `null` for a file that is not a handwritten note.
 */
export function transcriptSidecarPath(notePath: string): string | null {
  const slash = notePath.lastIndexOf("/");
  const dir = slash >= 0 ? notePath.slice(0, slash + 1) : "";
  const name = notePath.slice(slash + 1);
  if (name === "_notebook.md") return `${dir}_transcript.md`;
  const suffix = inkFileSuffix(name);
  if (!suffix) return null;
  return `${dir}${name.slice(0, -suffix.length)}.transcript.md`;
}

/**
 * Where the transcript server puts a new sidecar for a notebook with a folder
 * of its own (`X/X.notebook.md`): its folder's Transcripts,
 * `X/Transcripts/X.transcript.md`. A sidecar already beside the note
 * (`transcriptSidecarPath`) stays the one in use, so read that first.
 * `null` for a note without a folder of its own.
 */
export function folderNotebookSidecarPath(notePath: string): string | null {
  if (!isFolderNotebook(notePath)) return null;
  const slash = notePath.lastIndexOf("/");
  const name = notePath.slice(slash + 1);
  const suffix = inkFileSuffix(name) ?? "";
  const title = name.slice(0, -suffix.length);
  return `${notePath.slice(0, slash)}/${OWN_FOLDER_TRANSCRIPTS}/${title}.transcript.md`;
}

const PAGE_RE = new RegExp(`^#?\\s*(?:page\\s*=?\\s*|p)(\\d+)\\s*${SPOT_TAIL}\\s*$`, "i");

/**
 * The page a link asks for, 0-based: `#Page 3`, `#page=3` (as PDF links
 * write it) or `#p3`, also with a spot on it (`model/spot-link`). `null` for any other subpath, or a page past the end.
 */
export function pageFromSubpath(subpath: string, pageCount: number): number | null {
  const match = PAGE_RE.exec(subpath.trim());
  if (!match) return null;
  const n = Number(match[1]);
  return n >= 1 && n <= pageCount ? n - 1 : null;
}

/**
 * The page of the open notebook a link leads to, 0-based: `#page=3` (a link
 * inside the same note, as Obsidian writes one) or `Name#page=3` when
 * `isThisNotebook("Name")`. `null` for a link elsewhere, or one without a
 * page in it; that link opens as any other.
 */
export function pageInThisNotebook(
  target: string,
  pageCount: number,
  isThisNotebook: (path: string) => boolean,
): number | null {
  const hash = target.indexOf("#");
  if (hash < 0) return null;
  const path = target.slice(0, hash).trim();
  if (path !== "" && !isThisNotebook(path)) return null;
  return pageFromSubpath(target.slice(hash), pageCount);
}

/** Characters of context either side of a match in a snippet. */
const CONTEXT = 36;
const MAX_SNIPPETS = 3;

/** Any heading a transcript file puts over a page: `### Page 2`, `## Page 2 · [[Note|open]]`. */
const PAGE_HEADING_RE = /^#{1,6}\s+Page\s+\d+\b.*$/;

/**
 * Per-page transcriptions from a transcript section or file, by page key.
 * Page headings are dropped first: the sidecar's carry a link, which the
 * text layer's parser does not recognise as a heading and would otherwise
 * read as the end of the previous page's text.
 */
export function transcriptsByKey(markdown: string | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!markdown) return out;
  const cleaned = markdown
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !PAGE_HEADING_RE.test(line.trim()))
    .join("\n");
  for (const entry of parsePageTranscripts(cleaned).entries) {
    if (!entry.text) continue;
    const prior = out.get(entry.key);
    out.set(entry.key, prior ? `${prior}\n${entry.text}` : entry.text);
  }
  return out;
}

const NO_LAYERS: ReadonlySet<string> = new Set();

/**
 * Collect every page's searchable text: its transcription from the text
 * layer and from the sidecar (both, when both exist and differ), then its
 * text boxes in order, then its PDF's printed text (`pdfText`, when read).
 * A board's text boxes on layers hidden on this device (`hiddenLayers`) are
 * left out (FineNotes#440); its handwriting is one reading per page.
 */
export function collectPageText(
  pages: readonly Page[],
  textLayer: string | null,
  sidecar: string | null,
  pdfText: (page: Page) => string | undefined = () => undefined,
  hiddenLayers: (page: Page) => ReadonlySet<string> = () => NO_LAYERS,
): PageText[] {
  const keys = pageKeys(pages);
  const layer = transcriptsByKey(textLayer);
  const file = transcriptsByKey(sidecar);
  return pages.map((page, pageIndex) => {
    const sources: PageSource[] = [];
    const own = layer.get(keys[pageIndex]);
    const server = file.get(keys[pageIndex]);
    if (own) sources.push({ kind: "handwriting", text: own });
    if (server && server !== own) sources.push({ kind: "handwriting", text: server });
    for (const box of onShownLayers(page, page.textBoxes ?? [], hiddenLayers(page))) {
      if (box.text?.trim()) sources.push({ kind: "text", text: box.text, boxId: box.id });
    }
    const printed = pdfText(page);
    if (printed?.trim()) sources.push({ kind: "pdf", text: printed });
    return { pageIndex, sources };
  });
}

/** Whether any page has a transcription at all (to explain an empty result). */
export function hasTranscripts(index: readonly PageText[]): boolean {
  return index.some((page) => page.sources.some((s) => s.kind === "handwriting"));
}

/** The words of a query, folded; empty when there is nothing to search for. */
export function queryTerms(query: string): string[] {
  return [...new Set(fold(query).text.split(/\s+/).filter(Boolean))];
}

/** A run of text, `[start, end)`. */
export interface TextSpan {
  start: number;
  end: number;
}

/** What may stand between two words of a phrase: spaces, line breaks, punctuation. */
const BETWEEN_WORDS = String.raw`[^\p{L}\p{N}]+`;

/**
 * The query as a phrase: its words in the order typed, folded, repeats
 * kept, any punctuation or line break allowed between them; `null` for a
 * single word. The first word may end a longer word and the last may start
 * one, as a single word may be any part of one: "recipe for definin" finds
 * "Recipe for defining".
 */
function phraseOf(query: string): RegExp | null {
  return parsed(query).phrase;
}

/**
 * The query's words and phrase, kept for the last query asked: a search
 * matches every page and source against the same query, and folding it
 * again for each counted against a 1,000-page notebook (research/SCALE.md).
 */
let lastParsed: { query: string; terms: string[]; phrase: RegExp | null } | null = null;

function parsed(query: string): { terms: string[]; phrase: RegExp | null } {
  if (lastParsed?.query === query) return lastParsed;
  const words = fold(query).text.split(/\s+/).filter(Boolean);
  lastParsed = { query, terms: [...new Set(words)], phrase: buildPhrase(words) };
  return lastParsed;
}

function buildPhrase(words: readonly string[]): RegExp | null {
  if (words.length < 2) return null;
  const escaped = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));
  return new RegExp(escaped.join(BETWEEN_WORDS), "gu");
}

/**
 * Where `query` matches in already-folded text: the phrase, when `phrase`
 * is set, else every query word (non-overlapping, left to right).
 */
export function matchFolded(folded: string, query: string, phrase: boolean): TextSpan[] {
  const re = phrase ? phraseOf(query) : null;
  if (!re) return occurrences(folded, parsed(query).terms);
  re.lastIndex = 0;
  return [...folded.matchAll(re)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
}

/** Where `query` matches in `text` (see {@link matchFolded}), as spans of `text` itself. */
export function matchText(text: string, query: string, phrase: boolean): TextSpan[] {
  const folded = foldCompact(text);
  const { map } = folded;
  if (!map) return matchFolded(folded.text, query, phrase);
  return matchFolded(folded.text, query, phrase).map((span) => ({
    start: map[span.start],
    end: span.end < map.length ? map[span.end] : text.length,
  }));
}

/**
 * Whether `text` from `start` to `end` is the query as typed: capitals and
 * accents aside, the same letters and the same marks between its words (any
 * run of spaces is one). Looser matches are good for finding, not for
 * replacing. A space typed before or after it asks for the end of a word there.
 */
export function isAsTyped(text: string, { start, end }: TextSpan, query: string): boolean {
  const plain = (s: string): string => fold(s).text.trim().replace(/\s+/g, " ");
  if (plain(text.slice(start, end)) !== plain(query)) return false;
  const inWord = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  if (/^\s/.test(query) && inWord(text[start - 1])) return false;
  return !(/\s$/.test(query) && inWord(text[end]));
}

/** Whether a page holds the query as a phrase, in any one of its texts. */
export function holdsPhrase(page: PageText | undefined, query: string): boolean {
  const re = phraseOf(query);
  if (!re || !page) return false;
  return page.sources.some((source) => {
    re.lastIndex = 0;
    return re.test(foldedOf(source).text);
  });
}

/**
 * The pages holding every word of `query`, and whether as a phrase: those
 * that do first, each in page order. A word is in one of a page's texts
 * (no word of a query spans two).
 */
export function matchingPages(
  index: readonly PageText[],
  query: string,
): { page: PageText; phrase: boolean }[] {
  const { terms } = parsed(query);
  if (terms.length === 0) return [];
  const holding = index
    .filter(({ sources }) =>
      terms.every((term) => sources.some((source) => foldedOf(source).text.includes(term))),
    )
    .map((page) => ({ page, phrase: holdsPhrase(page, query) }));
  return [...holding.filter((hit) => hit.phrase), ...holding.filter((hit) => !hit.phrase)];
}

/** Pages holding every word of `query`: those holding it as a phrase first, each in page order. */
export function searchPages(index: readonly PageText[], query: string): SearchHit[] {
  return matchingPages(index, query).map(({ page, phrase }) => {
    const folded = page.sources.map((source) => ({ source, ...foldedOf(source) }));
    let count = 0;
    const snippets: Snippet[] = [];
    for (const f of folded) {
      for (const range of matchFolded(f.text, query, phrase)) {
        count++;
        if (snippets.length < MAX_SNIPPETS) {
          snippets.push(snippetAt(f.source, f.map, range.start, range.end));
        }
      }
    }
    return { pageIndex: page.pageIndex, count, phrase, snippets };
  });
}

/**
 * Each source's folded text, made the first time it is searched. The search
 * box searches on every keystroke, and folding every page again each time
 * took ~230 ms a key in a 1,000-page notebook (research/SCALE.md). Keyed on
 * the source object, so it lives as long as the index that holds it; an
 * index made again keeps the unchanged ones (`reuse-sources.ts`, #353).
 * `map` is `null` when folded indices match the original 1:1 (true for all
 * ASCII and most Unicode pages), avoiding tens of megabytes of index arrays.
 */
const foldedSources = new WeakMap<PageSource, { of: string; text: string; map: number[] | null }>();

export function foldedOf(source: PageSource): { text: string; map: readonly number[] | null } {
  let folded = foldedSources.get(source);
  // A source given new text is folded again.
  if (folded?.of !== source.text) {
    folded = { of: source.text, ...foldCompact(source.text) };
    foldedSources.set(source, folded);
  }
  return folded;
}

/** Non-overlapping matches of any term, left to right, longest term first at a tie. */
function occurrences(
  text: string,
  terms: readonly string[],
): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  if (terms.length === 1) {
    const term = terms[0];
    const len = term.length;
    let at = 0;
    while (at < text.length) {
      const i = text.indexOf(term, at);
      if (i < 0) break;
      out.push({ start: i, end: i + len });
      at = i + len;
    }
    return out;
  }
  const byLength = [...terms].sort((a, b) => b.length - a.length);
  let at = 0;
  while (at < text.length) {
    let best: { start: number; end: number } | null = null;
    for (const term of byLength) {
      const i = text.indexOf(term, at);
      if (i >= 0 && (best === null || i < best.start)) best = { start: i, end: i + term.length };
    }
    if (!best) break;
    out.push(best);
    at = best.end;
  }
  return out;
}

/** A match in its original spelling, with context trimmed at word boundaries, on one line. */
export function snippetAt(
  source: PageSource,
  map: readonly number[] | null,
  start: number,
  end: number,
): Snippet {
  const text = source.text;
  const from = map ? map[start] : start;
  const to = map ? (end < map.length ? map[end] : text.length) : end;
  let a = Math.max(0, from - CONTEXT);
  let b = Math.min(text.length, to + CONTEXT);
  // Cut the context at word boundaries; line breaks in it read as spaces.
  if (a > 0) a = nextBoundary(text, a, from);
  if (b < text.length) b = prevBoundary(text, b, to);
  const oneLine = (s: string): string => s.replace(/\s+/g, " ");
  return {
    kind: source.kind,
    before: (a > 0 ? "…" : "") + oneLine(text.slice(a, from)).trimStart(),
    match: oneLine(text.slice(from, to)),
    after: oneLine(text.slice(to, b)).trimEnd() + (b < text.length ? "…" : ""),
  };
}

function nextBoundary(text: string, i: number, limit: number): number {
  const space = text.slice(i, limit).search(/\s/);
  return space < 0 ? i : i + space + 1;
}

function prevBoundary(text: string, i: number, limit: number): number {
  const slice = text.slice(limit, i);
  const space = Math.max(slice.lastIndexOf(" "), slice.lastIndexOf("\n"));
  return space < 0 ? i : limit + space;
}

/** True when `text` holds any character outside 7-bit ASCII. */
function hasNonAscii(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) >= 0x80) return true;
  }
  return false;
}

/**
 * Lower-case, accent-free text, omitting `map` (`null`) when every folded
 * code unit stays at its original index. Pure ASCII uses native `toLowerCase`;
 * mixed text slices ASCII runs and only allocates `map` if a non-ASCII
 * character changes UTF-16 length (ligatures like "ﬁ", surrogate pairs).
 */
function foldCompact(text: string): { text: string; map: number[] | null } {
  if (!hasNonAscii(text)) return { text: text.toLowerCase(), map: null };
  let out = "";
  let map: number[] | null = null;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const start = i;
    while (i < n && text.charCodeAt(i) < 0x80) i++;
    if (i > start) {
      out += text.slice(start, i).toLowerCase();
      if (map) {
        for (let j = start; j < i; j++) map.push(j);
      }
      if (i >= n) break;
    }
    const code = text.charCodeAt(i);
    const ch = String.fromCodePoint(text.codePointAt(i) ?? code);
    const folded = ch.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    // Only 1-to-1 BMP characters preserve the identity map `map[k] === k`;
    // surrogate pairs map both code units to the pair's start index `i`.
    if (!map && (ch.length !== 1 || folded.length !== 1)) {
      map = new Array<number>(out.length);
      for (let j = 0; j < out.length; j++) map[j] = j;
    }
    if (map) {
      for (let k = 0; k < folded.length; k++) map.push(i);
    }
    out += folded;
    i += ch.length;
  }
  return { text: out, map };
}

/**
 * Lower-case, accent-free text, with `map[i]` the index in the original of
 * folded character `i`. Folding can change a character's length ("ﬁ" → "fi",
 * "İ" → "i̇"), so the map is what lets a snippet show the original spelling.
 */
export function fold(text: string): { text: string; map: number[] } {
  const compact = foldCompact(text);
  if (compact.map) return { text: compact.text, map: compact.map };
  const map = new Array<number>(compact.text.length);
  for (let i = 0; i < compact.text.length; i++) map[i] = i;
  return { text: compact.text, map };
}
