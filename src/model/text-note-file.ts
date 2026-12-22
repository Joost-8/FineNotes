/**
 * A text note on disk: ordinary Markdown, one block a line, so the file
 * reads (and can be edited) in any Markdown editor and Obsidian's search,
 * links and sync treat it as the note it is. PURE.
 *
 * ```
 * ---
 * finenotes-note: 1
 * ---
 * # Title
 * Body text with **bold**, *italic*, <u>underline</u> and ~~strike~~.
 * * a bullet
 * 	* an indented one (a tab a level)
 * - a dashed item
 * 1. a numbered item
 * A. a lettered item (a. in small letters)
 * - [x] a ticked checklist item
 * > a quote
 * ![[Pictures/photo.jpg|360]]
 * %%finenotes-ink
 * v2:<the strokes, as a notebook page stores them>
 * %%
 * %%finenotes-graph
 * {"expressions":["y = x^2"],"xMin":-10, …}
 * %%
 * ```
 *
 * - A line is a block; an empty line is an empty paragraph. One empty line
 *   written after a list item or quote, before body text or a picture, is only a
 *   separator (Markdown would otherwise read that text into the list), and
 *   reading drops exactly one empty line there.
 * - Monostyled lines that follow each other share one code fence.
 * - A handwriting section is an Obsidian comment (`%%`), so reading view
 *   hides it. Its payload is a one-page notebook document
 *   ({@link INK_WIDTH} wide, the section's height), written and read by the
 *   notebook's own serializer: every stroke field a notebook keeps, a
 *   section keeps. What the device read the ink as follows the opener on
 *   its line, as JSON (`%%finenotes-ink {"read":"…","of":"<ink hash>"}`),
 *   so search finds handwriting; older versions read such a section too.
 * - A picture is an embed on a line of its own; the number is its width.
 * - A recording is one too, `![[Recordings/x.m4a|1:23]]`: the time is its
 *   length ({@link readAudioEmbed}).
 * - Text that would read as one of the above is written with a backslash.
 * - A section this version cannot read is kept as it is ({@link RawBlock}).
 */

import { emptyDocument, type Stroke } from "./document";
import { encodeTable, readTable, tableStartsAt } from "./note-table";
import { makeGraph } from "./graph-element";
import { audioEmbedLine, readAudioEmbed } from "./note-audio-embed";
import { decodeInline, encodeInline } from "./note-inline";
import {
  LETTER,
  ListReader,
  keepSource,
  numberOfLetter,
  numberText,
  sourceAt,
  type BlockSource,
  type ItemSource,
} from "./note-source";
import { calloutOpener, readCallout } from "./note-callout";
import { decodeDocument, encodeDocument } from "./serialize";
import {
  INK_MIN_HEIGHT,
  INK_PAPERS,
  INK_WIDTH,
  MAX_INDENT,
  ORDERED_KINDS,
  blockText,
  captionText,
  clampInkHeight,
  emptyNote,
  isList,
  isTypingLine,
  type HeadingLevel,
  type InkPaper,
  type ListForm,
  textBlock,
  type IdSource,
  type ImageBlock,
  type InkBlock,
  type NoteBlock,
  type TextBlock,
  type TextNote,
  type GraphBlock,
} from "./text-note";

export { decodeInline, encodeInline };

/** The file name suffix of a text note: `Title.note.md`. */
export const TEXT_NOTE_FILE_SUFFIX = ".note.md";

/** The frontmatter key a new text note carries (its value is the format's version). */
export const TEXT_NOTE_FLAG = "finenotes-note";

/** Opens a handwriting section; a line that is only `%%` closes it. */
export const INK_OPEN = "%%finenotes-ink";
const INK_CLOSE = "%%";

/**
 * Opens a graph: the calculator's graph as one line of JSON, then a line
 * that is only `%%`. A comment like a handwriting section, so reading view
 * hides it; the JSON names its expressions, so another editor shows what
 * is plotted.
 */
export const GRAPH_OPEN = "%%finenotes-graph";
const BACKSLASH = String.fromCharCode(92);

/** Whether a file name is a text note's. */
export function isTextNoteName(name: string): boolean {
  return name.toLowerCase().endsWith(TEXT_NOTE_FILE_SUFFIX);
}

/** The longest file name a title is turned into, in characters. */
const MAX_TITLE_NAME = 80;

/**
 * A note's title as a file name (without the suffix): the characters a file
 * name or an Obsidian link cannot hold are dropped. Empty when nothing is left.
 */
export function titleFileName(title: string): string {
  const clean = title
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, MAX_TITLE_NAME)
    .trim();
  return clean.replace(/[. ]+$/, "");
}

/**
 * Whether a file still has the name a new note is given (`base`, or `base 2`,
 * `base 3`, …): only then does the note's title name the file.
 */
export function hasDefaultName(name: string, base: string): boolean {
  const stem = stripTextNoteSuffix(name);
  if (stem === base) return true;
  return stem.startsWith(`${base} `) && /^\d+$/.test(stem.slice(base.length + 1));
}

/** A daily note's name, or another date: never a title's to change. */
const DATE_NAME = /^\d{4}-\d{2}(?:-\d{2})?$/;

/**
 * Whether a note's file is named after its title: it still has the name a
 * new note gets (`untitled`), or the one its title gave it (`named`). A name
 * somebody chose stays: "Week 3" is one under the title "Week", unless
 * "Week" was taken (`taken`) and the number is ours.
 */
export function isNamedByTitle(
  name: string,
  named: string,
  untitled: string,
  taken: (name: string) => boolean,
): boolean {
  if (!isTextNoteName(name) || DATE_NAME.test(stripTextNoteSuffix(name))) return false;
  if (hasDefaultName(name, untitled)) return true;
  if (named === "" || !hasDefaultName(name, named)) return false;
  return stripTextNoteSuffix(name) === named || taken(`${named}${TEXT_NOTE_FILE_SUFFIX}`);
}

/** The first of `base`, `base 2`, `base 3`, … that `taken` does not refuse. */
export function freeNoteName(base: string, taken: (name: string) => boolean): string {
  for (let n = 1; ; n++) {
    const name = `${n === 1 ? base : `${base} ${n}`}${TEXT_NOTE_FILE_SUFFIX}`;
    if (!taken(name)) return name;
  }
}

/** A text note's title as its file is named: the name without the suffix. */
export function stripTextNoteSuffix(name: string): string {
  return isTextNoteName(name) ? name.slice(0, -TEXT_NOTE_FILE_SUFFIX.length) : name;
}

// ---------------------------------------------------------------- lines

/** A no-break space: an indented paragraph starts with four a level. */
const NBSP = String.fromCharCode(0xa0);
const INDENT_LEAD = new RegExp(`^(?:${NBSP}{4})+`);

function indentLead(indent: number | undefined): string {
  return NBSP.repeat(4 * Math.max(0, indent ?? 0));
}

/** A paragraph's indent read from its no-break spaces, and the text after them. */
function readIndent(text: string): { indent: number; rest: string } {
  const lead = INDENT_LEAD.exec(text)?.[0] ?? "";
  return { indent: Math.min(MAX_INDENT, lead.length / 4), rest: text.slice(lead.length) };
}

const HEADING = /^(#{1,6})(?: (.*)|$)/;
const LIST = /^([\t ]*)(?:([-*+])|(\d{1,9})([.)]))(?: (.*)|$)/;
const CHECK = /^\[([ xX])\](?: (.*)|$)/;
const QUOTE = /^>(?: ?(.*))$/;
/** A fence of backticks (whose language holds none) or of tildes. */
const FENCE = /^(?:(`{3,})([^`]*)|(~{3,})(.*))$/;
const EMBED =
  /^!\[\[([^\]|\n]+?\.(?:png|jpe?g|gif|webp|svg|bmp|avif|heic))(?:\|([^\]\n]*))?\]\]\s*$/i;

/** A picture on a line of its own (`![[a.png|A caption|300]]`); null for any other line. */
function readImage(line: string): { path: string; width?: number; caption?: string } | null {
  const embed = EMBED.exec(line);
  if (!embed) return null;
  const parts = embed[2] === undefined ? [] : embed[2].split("|");
  const last = parts[parts.length - 1] ?? "";
  // A size in both directions is Obsidian's, not one this note can show.
  if (/^\d+x\d+$/.test(last.trim())) return null;
  const width = /^\d{1,5}$/.test(last) ? Number(parts.pop()) : 0;
  const caption = parts.join("|").trim();
  return {
    path: embed[1].trim(),
    ...(width > 0 ? { width } : {}),
    ...(caption ? { caption } : {}),
  };
}

/** A picture's line. A caption that ends like a size needs one after it, or it would be read as one. */
function imageLine(block: ImageBlock): string {
  const caption = captionText(block.caption ?? "");
  const sized = /(?:^|\|)\s*\d+(?:x\d+)?$/.test(caption);
  const width = block.width ?? (sized ? INK_WIDTH : undefined);
  const parts = [block.path, caption, width === undefined ? "" : String(Math.round(width))];
  return `![[${parts.filter(Boolean).join("|")}]]`;
}
const RULE = /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

/** Body text that would read as something else gets a backslash where the marker is. */
function guardLine(line: string, lists: ListReader, next: string | undefined): string {
  if (HEADING.test(line) || QUOTE.test(line) || RULE.test(line)) return `\\${line}`;
  // A line of pipes could start a table.
  if (line.trimStart().startsWith("|")) {
    const lead = line.length - line.trimStart().length;
    return `${line.slice(0, lead)}\\${line.slice(lead)}`;
  }
  if (
    FENCE.test(line) ||
    line.startsWith(INK_OPEN) ||
    line.startsWith(GRAPH_OPEN) ||
    readImage(line)
  ) {
    return `\\${line}`;
  }
  if (readAudioEmbed(line)) return `\\${line}`;
  const list = LIST.exec(line);
  if (list) {
    const lead = list[1].length;
    // A bullet escapes its marker; a number escapes the dot after it.
    if (list[2]) return `${line.slice(0, lead)}\\${line.slice(lead)}`;
    const dot = lead + list[3].length;
    return `${line.slice(0, dot)}\\${line.slice(dot)}`;
  }
  return guardLetter(line, lists, next);
}

/** "J. Smith" is written as it is, unless the lines around it make it an item of a lettered list. */
function guardLetter(line: string, lists: ListReader, next: string | undefined): string {
  const letter = LETTER.exec(line);
  if (!letter || !lists.isItem(letter[1], letter[2], next)) return line;
  const dot = letter[1].length + 1;
  return `${line.slice(0, dot)}\\${line.slice(dot)}`;
}

/**
 * A section's packed ink, kept by its strokes: they never change in place,
 * packing is the slow part of a save, and a new reading changes none of it.
 */
const packed = new WeakMap<
  readonly Stroke[],
  { height: number; paper?: InkPaper; lines: string[] }
>();

function inkLines(block: InkBlock): string[] {
  let kept = packed.get(block.strokes);
  if (!kept || kept.height !== block.height || kept.paper !== block.paper) {
    kept = { height: block.height, paper: block.paper, lines: [packInk(block)] };
    packed.set(block.strokes, kept);
  }
  return [inkOpener(block.reading), ...kept.lines, INK_CLOSE];
}

function packInk(block: InkBlock): string {
  const doc = emptyDocument(INK_WIDTH);
  const page = doc.pages[0];
  page.geometry = { width: INK_WIDTH, height: clampInkHeight(block.height) };
  if (block.paper && block.paper !== "blank") page.backdrop = { kind: block.paper };
  page.strokes = block.strokes.map((stroke) => ({ ...stroke, pts: stroke.pts.slice() }));
  return encodeDocument(doc);
}

/** A `%` written as JSON's escape for it: `%%` in the line would end Obsidian's comment. */
const PERCENT_ESCAPE = `${String.fromCharCode(92)}u0025`;

/**
 * A section's first line. With a reading, the reading follows on the same
 * line as JSON (`%%finenotes-ink {"read":"…","of":"…"}`): still inside the
 * comment, and a version that knows no readings reads the section anyway,
 * since it only looks at what the line starts with.
 */
export function inkOpener(reading?: { text: string; of: string }): string {
  if (!reading || (reading.text === "" && reading.of === "")) return INK_OPEN;
  // Ink read as nothing (a drawing) keeps only its hash, so it is not read again at every open.
  const value = reading.text === "" ? { of: reading.of } : { read: reading.text, of: reading.of };
  return `${INK_OPEN} ${JSON.stringify(value).replace(/%/g, PERCENT_ESCAPE)}`;
}

/** The reading a section's first line carries, or null (none, or not understood). */
export function readingOfOpener(line: string): { text: string; of: string } | null {
  const rest = line.slice(INK_OPEN.length).trim();
  if (!rest.startsWith("{")) return null;
  try {
    const value = JSON.parse(rest) as { read?: unknown; of?: unknown } | null;
    const text = typeof value?.read === "string" ? value.read : "";
    const of = typeof value?.of === "string" ? value.of : "";
    if (text === "" && of === "") return null;
    return { text, of };
  } catch {
    return null;
  }
}

const HEADING_MARK: Partial<Record<TextBlock["kind"], string>> = {
  title: "#",
  heading: "##",
  subheading: "###",
};

/** Whether one empty line after this block, before anything else, is only a separator. */
function endsGroup(block: NoteBlock | undefined): boolean {
  if (block?.type === "table") return true;
  return block?.type === "text" && (isList(block.kind) || block.kind === "quote");
}

/** An empty paragraph: an empty line of the file. */
function isEmptyLine(block: NoteBlock): boolean {
  return block.type === "text" && block.kind === "body" && !block.indent && blockText(block) === "";
}

/** Whether an empty line is written between two blocks, where nothing else decides it. */
function separates(above: NoteBlock, below: NoteBlock): boolean {
  // Markdown reads a line right above or below a table into it.
  if (above.type === "table") return below.type === "text";
  if (below.type === "table") return above.type === "text";
  // Body text or a picture right under a list or quote would be read into it.
  if (!endsGroup(above)) return false;
  // A callout right under a quote would be a line of that quote.
  if (below.type === "text" && below.callout)
    return above.type === "text" && above.kind === "quote";
  return (
    (below.type === "text" && below.kind === "body") ||
    below.type === "image" ||
    below.type === "audio"
  );
}

export interface EncodeOptions {
  /** Write every block anew, also those that could be written as they were read. */
  fresh?: boolean;
  /** Filled with the line each block starts on, from 0. */
  starts?: number[];
}

/**
 * A note's blocks as the lines of its Markdown body. A block nobody edited
 * since it was read is written as it was read (`note-source.ts`).
 */
export function encodeNote(note: TextNote, options: EncodeOptions = {}): string {
  const lines: string[] = [];
  const blocks = written(note.blocks);
  const lists = new ListReader();
  let above: NoteBlock | undefined;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const source = options.fresh ? null : sourceAt(blocks, i);
    const gap = gapBefore(above, block, source, i === blocks.length - 1);
    lines.push(...gap);
    const from = lines.length;
    let count = 1;
    if (source) {
      count = source.blocks.length;
      lines.push(...keptLines(source, block, lists, nextLine(blocks, i + 1)));
      if (source.unclosed && i + count < blocks.length) lines.push(source.unclosed);
    } else if (block.type === "text" && block.kind === "mono") {
      // The monostyled lines that follow share this fence.
      count = fenceLength(blocks, i, options.fresh === true);
      lines.push(...fenceLines(blocks.slice(i, i + count) as TextBlock[]));
      lists.end();
    } else {
      lines.push(...blockLines(block, lists, nextLine(blocks, i + 1)));
    }
    if (count === 1) lines[from] = guardUnder(lines[from], block, above, gap.length > 0);
    if (options.starts) {
      // A fence's own lines count one each, under the line that opens it.
      const inner = block.type === "text" && block.kind === "mono" ? 1 : 0;
      for (let k = 0; k < count; k++) options.starts.push(from + inner + k);
    }
    i += count - 1;
    above = blocks[i];
  }
  return lines.join("\n");
}

/** A line whose meaning hangs on the one above it, written so that it still says what it says here. */
function guardUnder(
  line: string,
  block: NoteBlock,
  above: NoteBlock | undefined,
  apart: boolean,
): string {
  // Dashes divide, except right under a line of text.
  if (block.type === "rule") return isRule(line, above, apart) ? line : "***";
  if (block.type !== "text") return line;
  if (block.kind === "body") return isRule(line, above, apart) ? `\\${line}` : line;
  if (block.kind !== "quote" || block.callout) return line;
  // "[!tip]" on a quote's first line would open a callout.
  const goesOn = above?.type === "text" && above.kind === "quote" && !apart;
  const text = readIndent(QUOTE.exec(line)?.[1] ?? "").rest;
  return !goesOn && readCallout(text) ? line.replace("[!", "[\\!") : line;
}

/** A note's blocks without the empty line the page adds under a last picture or table to type on. */
function written(blocks: readonly NoteBlock[]): readonly NoteBlock[] {
  const last = blocks.length - 1;
  return last > 0 && isTypingLine(blocks[last]) ? blocks.slice(0, last) : blocks;
}

/** A callout right under a quote: without a line between, it would be more of that quote. */
function opensUnderQuote(above: NoteBlock, block: NoteBlock): boolean {
  const opens = block.type === "text" && block.callout !== undefined;
  return opens && above.type === "text" && above.kind === "quote";
}

/** The empty lines between a block and the one above it: as the file had them, where that still reads right. */
function gapBefore(
  above: NoteBlock | undefined,
  block: NoteBlock,
  source: BlockSource | null,
  last: boolean,
): readonly string[] {
  if (!above) return [];
  const group = endsGroup(above);
  const kept = source !== null && source.afterGroup === group;
  // The file's last empty line is a paragraph, also right under a list.
  if (kept && last && source.gap.length === 0 && !opensUnderQuote(above, block)) return [];
  const needed =
    (group && isEmptyLine(block)) ||
    (block.type === "table" && isEmptyLine(above)) ||
    opensUnderQuote(above, block);
  if (kept && (source.gap.length > 0 || !needed)) return source.gap;
  const apart = block.type === "text" && group ? block.apart : undefined;
  return needed || (apart ?? separates(above, block)) ? [""] : [];
}

/** The first line of the block at `index`, as far as it decides how the line above it reads. */
function nextLine(blocks: readonly NoteBlock[], index: number): string | undefined {
  const block = blocks[index];
  if (block?.type !== "text") return undefined;
  if (block.kind === "body") return sourceAt(blocks, index)?.lines[0] ?? blockText(block);
  if (block.kind !== "upper" && block.kind !== "lower") return undefined;
  return `${block.form?.number ?? numberText(block.kind, block.start ?? 1)}. `;
}

/** A line nobody touched gets its backslash only where the lines around it changed what it says. */
function guardKept(line: string, lists: ListReader, next: string | undefined): string {
  if (next !== undefined && tableStartsAt([line, next], 0)) return line.replace("|", "\\|");
  return guardLetter(line, lists, next);
}

/** An untouched block's own lines. Only a list's number follows what changed above it. */
function keptLines(
  source: BlockSource,
  block: NoteBlock,
  lists: ListReader,
  next: string | undefined,
): readonly string[] {
  if (source.item && block.type === "text") {
    const { number, tail } = source.item;
    return [itemLine(block, lists, source.item.lead, number === "" ? "" : null, tail)];
  }
  // A formula over several lines is one paragraph: written as it was.
  if (block.type === "text" && block.kind === "body" && source.lines.length === 1) {
    const line = guardKept(source.lines[0], lists, next);
    lists.end();
    return [line];
  }
  lists.end();
  return source.lines;
}

/** One list item's line: where it sits and what it counts come from the list it is in now. */
function itemLine(
  block: TextBlock,
  lists: ListReader,
  lead: string | undefined,
  marker: string | null,
  tail: string,
): string {
  const depth = block.indent ?? 0;
  const fits = lead !== undefined && lists.depth(lead) === depth;
  const space = fits ? lead : "\t".repeat(depth);
  const n = lists.counter.add(block);
  const number = n === null ? "" : (block.form?.number ?? numberText(block.kind, n));
  lists.item(space, block.kind === "upper" || block.kind === "lower" ? number : undefined);
  return `${space}${marker ?? number}${tail}`;
}

/** How many blocks from `index` on share a fence: until another one opens or the language changes. */
function fenceLength(blocks: readonly NoteBlock[], index: number, fresh: boolean): number {
  const first = blocks[index] as TextBlock;
  let count = 1;
  for (; index + count < blocks.length; count++) {
    const next = blocks[index + count];
    if (next.type !== "text" || next.kind !== "mono") break;
    if (next.opens || next.code !== first.code) break;
    // A fence nobody touched stays its own.
    if (!fresh && sourceAt(blocks, index + count)) break;
  }
  return count;
}

function fenceLines(blocks: readonly TextBlock[]): string[] {
  const run = blocks.map((block) => blockText(block));
  const code = blocks[0].code ?? "";
  // A language line with a backtick in it can only follow tildes.
  const mark = code.includes("`") ? "~" : "`";
  const longest = run.reduce((n, line) => {
    let marks = 0;
    while (line[marks] === mark) marks++;
    return Math.max(n, marks);
  }, 0);
  const fence = mark.repeat(Math.max(3, longest + 1));
  return [`${fence}${code}`, ...run, fence];
}

/** Any block but a monostyled one, written anew. */
function blockLines(block: NoteBlock, lists: ListReader, next: string | undefined): string[] {
  if (block.type === "text" && isList(block.kind)) return [freshItem(block, lists)];
  const lines = plainLines(block, lists, next);
  lists.end();
  return lines;
}

function plainLines(block: NoteBlock, lists: ListReader, next: string | undefined): string[] {
  switch (block.type) {
    case "ink":
      return inkLines(block);
    case "image":
      return [imageLine(block)];
    // Never "---": right under a line of text that makes the text a heading.
    case "rule":
      return ["***"];
    case "raw":
      return [block.text];
    case "table":
      return encodeTable(block);
    case "graph":
      return graphLines(block);
    case "audio":
      return [audioEmbedLine(block)];
  }
  const text = encodeInline(block.runs);
  const mark = block.level ? "#".repeat(block.level) : HEADING_MARK[block.kind];
  if (mark) return [text ? `${mark} ${text}` : mark];
  const lead = indentLead(block.indent);
  if (block.kind === "quote") {
    if (block.callout) return [`> ${lead}${calloutOpener(block.callout)}${text ? ` ${text}` : ""}`];
    return [text || lead ? `> ${lead}${text}` : ">"];
  }
  return [lead + guardLine(text, lists, next)];
}

function freshItem(block: TextBlock, lists: ListReader): string {
  const text = encodeInline(block.runs);
  const form: ListForm = block.form ?? {};
  let marker: string | null = null;
  let end = "";
  if (ORDERED_KINDS.includes(block.kind)) {
    end = form.end ?? ".";
  } else if (block.kind === "check") {
    marker = `${form.bullet ?? "-"} ${block.checked ? "[x]" : "[ ]"}`;
  } else {
    marker = form.bullet ?? (block.kind === "bullet" ? "*" : "-");
  }
  const line = itemLine(block, lists, form.lead, marker, `${end}${text ? ` ${text}` : ""}`);
  // "- - -" would read as a rule, not as a bullet holding "- -".
  if (!RULE.test(line) || marker === null) return line;
  return line.replace(/^([\t ]*\S+ )/, "$1\\");
}

function readInk(
  payload: string,
  id: string,
  reading: { text: string; of: string } | null,
): InkBlock | null {
  try {
    const page = decodeDocument(payload, INK_WIDTH).pages[0];
    if (!page) return null;
    const kind: string = page.backdrop.kind;
    const paper = INK_PAPERS.find((p): p is InkPaper => p === kind && p !== "blank");
    return {
      type: "ink",
      id,
      height: clampInkHeight(page.geometry.height),
      strokes: page.strokes,
      ...(paper ? { paper } : {}),
      ...(reading ? { reading } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * A graph's lines. A `%` is written as its JSON escape (backslash, u0025):
 * two of them would end Obsidian's comment in the middle of the graph.
 */
function graphLines(block: GraphBlock): string[] {
  const json = JSON.stringify(block.spec).replace(/%/g, `${BACKSLASH}u0025`);
  return [GRAPH_OPEN, json, INK_CLOSE];
}

/** A graph's JSON as a block; null when it is not a graph the calculator can draw. */
function readGraph(payload: string, id: string): GraphBlock | null {
  try {
    const raw: unknown = JSON.parse(payload);
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const graph = makeGraph({ id, x: 0, y: 0, spec: raw as GraphBlock["spec"] });
    if (graph.spec.expressions.length === 0) return null;
    return { type: "graph", id, spec: graph.spec };
  } catch {
    return null;
  }
}

export interface DecodeOptions {
  /**
   * Leave handwriting undecoded: each section is an empty one that keeps
   * only its reading. For searching many notes, where the strokes are not
   * needed and unpacking them is the slow part.
   */
  readingsOnly?: boolean;
}

/** What one step of reading made of the lines from where it started. */
interface Read {
  /** The index of the last line it took. */
  end: number;
  blocks: NoteBlock[];
  item?: ItemSource;
  unclosed?: string;
}

/** A Markdown body as a note. Any text is a note: what is not understood is body text. */
export function decodeNote(body: string, newId: IdSource, options: DecodeOptions = {}): TextNote {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: NoteBlock[] = [];
  const lists = new ListReader();
  let gap: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const above = blocks[blocks.length - 1];
    // One empty line after a list, a quote or a table, or above a table, only separates them.
    if (
      lines[i] === "" &&
      lines[i + 1] !== undefined &&
      ((gap.length === 0 && endsGroup(above)) ||
        (above?.type === "text" && tableStartsAt(lines, i + 1)))
    ) {
      gap.push("");
      continue;
    }
    const read = readAt(lines, i, lists, newId, options, above, gap.length > 0);
    if (!read.item) lists.end();
    const group = endsGroup(above);
    const first = read.blocks[0];
    if (group && first.type === "text" && separates(above, first) !== gap.length > 0) {
      read.blocks[0] = { ...first, apart: gap.length > 0 };
    }
    blocks.push(...read.blocks);
    if (!options.readingsOnly) {
      keepSource({
        lines: lines.slice(i, read.end + 1),
        blocks: read.blocks,
        gap,
        afterGroup: group,
        ...(read.item ? { item: read.item } : {}),
        ...(read.unclosed ? { unclosed: read.unclosed } : {}),
      });
    }
    gap = [];
    i = read.end;
  }
  return blocks.length > 0 ? { blocks } : emptyNote(newId);
}

function readAt(
  lines: readonly string[],
  i: number,
  lists: ListReader,
  newId: IdSource,
  options: DecodeOptions,
  above: NoteBlock | undefined,
  apart: boolean,
): Read {
  const line = lines[i];
  const one = (block: NoteBlock): Read => ({ end: i, blocks: [block] });
  if (tableStartsAt(lines, i)) {
    const table = readTable(lines, i, newId());
    return { end: table.end, blocks: [table.block] };
  }
  if (line === INK_OPEN || line.startsWith(`${INK_OPEN} `)) {
    return readComment(lines, i, newId(), (payload, id) => {
      const reading = readingOfOpener(line);
      if (options.readingsOnly) {
        const block: InkBlock = { type: "ink", id, height: INK_MIN_HEIGHT, strokes: [] };
        return reading ? { ...block, reading } : block;
      }
      const ink = readInk(payload.join(""), id, reading);
      // A new reading, or a new height, does not pack the ink again.
      if (ink) packed.set(ink.strokes, { height: ink.height, paper: ink.paper, lines: payload });
      return ink;
    });
  }
  if (line === GRAPH_OPEN || line.startsWith(`${GRAPH_OPEN} `)) {
    return readComment(lines, i, newId(), (payload, id) => readGraph(payload.join(""), id));
  }
  const fence = FENCE.exec(line);
  if (fence) return readFence(lines, i, newId, above, fence[1] ?? fence[3], fence[2] ?? fence[4]);
  const image = readImage(line);
  if (image) return one({ type: "image", id: newId(), ...image });
  const audio = readAudioEmbed(line);
  if (audio) return one({ type: "audio", id: newId(), ...audio });
  if (line === "") return one(textBlock(newId()));
  if (isRule(line, above, apart)) return one({ type: "rule", id: newId() });
  if (line === "$$") {
    const formula = readFormula(lines, i);
    if (formula) {
      const runs = [{ text: formula.text, marks: 0 }];
      return { end: formula.end, blocks: [textBlock(newId(), "body", runs)] };
    }
  }
  const heading = HEADING.exec(line);
  if (heading) {
    const level = heading[1].length;
    const kind = level === 1 ? "title" : level === 2 ? "heading" : "subheading";
    const extra = level > 3 ? { level: level as HeadingLevel } : {};
    return one(textBlock(newId(), kind, decodeInline(heading[2] ?? ""), extra));
  }
  const quote = QUOTE.exec(line);
  if (quote) {
    const { indent, rest } = readIndent(quote[1] ?? "");
    // Only a quote's first line names a callout.
    const goesOn = above?.type === "text" && above.kind === "quote" && !apart;
    const opens = goesOn ? null : readCallout(rest);
    const extra = { indent, ...(opens ? { callout: opens.callout } : {}) };
    return one(textBlock(newId(), "quote", decodeInline(opens?.rest ?? rest), extra));
  }
  const item = readItem(line, lines[i + 1], lists, newId);
  if (item) return { end: i, ...item };
  const { indent, rest } = readIndent(line);
  return one(textBlock(newId(), "body", decodeInline(rest), { indent }));
}

/** Whether a line divides: dashes right under a line of text are that text's underline instead. */
function isRule(line: string, above: NoteBlock | undefined, apart: boolean): boolean {
  if (!RULE.test(line)) return false;
  if (!line.startsWith("-") || apart) return true;
  return !(above?.type === "text" && above.kind === "body" && blockText(above) !== "");
}

/** A formula with its `$$` on lines of their own, as one line of text; null when it is not one. */
function readFormula(lines: readonly string[], i: number): { end: number; text: string } | null {
  for (let end = i + 1; end < lines.length; end++) {
    const line = lines[end];
    if (line.trimEnd() === "$$") {
      const tex = lines
        .slice(i + 1, end)
        .map((part) => part.trim())
        .join(" ")
        .trim();
      return tex ? { end, text: `$$${tex}$$` } : null;
    }
    // A comment ends with its line, so its lines cannot be joined; another "$$" is another formula.
    if (/(?:^|[^\\])%/.test(line) || line.includes("$$")) return null;
  }
  return null;
}

/** A section kept as an Obsidian comment, to the line that closes it; one that cannot be read stays as it is. */
function readComment(
  lines: readonly string[],
  i: number,
  id: string,
  read: (payload: string[], id: string) => NoteBlock | null,
): Read {
  let end = i + 1;
  while (end < lines.length && lines[end].trim() !== INK_CLOSE) end++;
  const closed = end < lines.length;
  const last = Math.min(end, lines.length - 1);
  const block = closed ? read(lines.slice(i + 1, end), id) : null;
  return {
    end: last,
    blocks: [block ?? { type: "raw", id, text: lines.slice(i, last + 1).join("\n") }],
    ...(closed ? {} : { unclosed: INK_CLOSE }),
  };
}

function readFence(
  lines: readonly string[],
  i: number,
  newId: IdSource,
  above: NoteBlock | undefined,
  mark: string,
  info: string,
): Read {
  const closes = (line: string): boolean => {
    const text = line.trimEnd();
    return text.length >= mark.length && text === mark[0].repeat(text.length);
  };
  let end = i + 1;
  while (end < lines.length && !closes(lines[end])) end++;
  const code = info.trim();
  const opens = above?.type === "text" && above.kind === "mono";
  const held = lines.slice(i + 1, end);
  // An empty fence is an empty line to write code on.
  const blocks = (held.length > 0 ? held : [""]).map((text, n) =>
    textBlock(newId(), "mono", [{ text, marks: 0 }], {
      code,
      ...(opens && n === 0 ? { opens } : {}),
    }),
  );
  const closed = end < lines.length;
  return {
    end: closed ? end : lines.length - 1,
    blocks,
    ...(closed ? {} : { unclosed: mark }),
  };
}

/** A line as a list item; null when it is none. */
function readItem(
  line: string,
  next: string | undefined,
  lists: ListReader,
  newId: IdSource,
): { blocks: NoteBlock[]; item: ItemSource } | null {
  const list = RULE.test(line) ? null : LIST.exec(line);
  const letter = list ? null : LETTER.exec(line);
  if (!list && !(letter && lists.isItem(letter[1], letter[2], next))) return null;
  const lead = (list ?? letter)?.[1] ?? "";
  const indent = lists.depth(lead);
  // FineNotes writes a tab a level; anything else is kept for when the item is edited.
  const form: { -readonly [K in keyof ListForm]: ListForm[K] } =
    lead === "\t".repeat(indent) ? {} : { lead };
  let block: TextBlock;
  let number = "";
  if (list?.[2]) {
    const bullet = list[2];
    const rest = list[5] ?? "";
    const check = CHECK.exec(rest);
    const kind = check ? "check" : bullet === "-" ? "dash" : "bullet";
    if (bullet === "+" || (check && bullet !== "-")) form.bullet = bullet;
    block = textBlock(newId(), kind, decodeInline(check ? (check[2] ?? "") : rest), {
      indent,
      checked: check ? check[1] !== " " : false,
      ...(Object.keys(form).length > 0 ? { form } : {}),
    });
  } else {
    number = list ? list[3] : (letter?.[2] ?? "");
    const end = list ? list[4] : letter?.[3];
    const rest = (list ? list[5] : letter?.[4]) ?? "";
    const kind = list ? "number" : number === number.toUpperCase() ? "upper" : "lower";
    const value = list ? Number(number) : numberOfLetter(number);
    const expected = lists.counter.peek(kind, indent);
    if (end === ")") form.end = ")";
    // A list that does not count up ("1. 1. 1.") keeps its numbers as they are.
    if (numberText(kind, expected ?? value) !== number) form.number = number;
    block = textBlock(newId(), kind, decodeInline(rest), {
      indent,
      ...(expected === null ? { start: value } : {}),
      ...(Object.keys(form).length > 0 ? { form } : {}),
    });
  }
  lists.counter.add(block);
  lists.item(lead, letter ? number : undefined);
  return {
    blocks: [block],
    item: { lead, number, tail: line.slice(lead.length + number.length) },
  };
}

// ---------------------------------------------------------------- files

/** A file's frontmatter (its fences included, ending in a line break) and what follows. */
export function splitNoteFile(text: string): { frontmatter: string; body: string } {
  const { frontmatter, body } = splitNormal(text.replace(/\r\n?/g, "\n"));
  // The frontmatter keeps the file's line breaks, and so tells which ones it is written with.
  const windows = /^---\r\n/.test(text);
  return { frontmatter: windows ? frontmatter.replace(/\n/g, "\r\n") : frontmatter, body };
}

function splitNormal(normal: string): { frontmatter: string; body: string } {
  if (!normal.startsWith("---\n")) return { frontmatter: "", body: normal };
  const close = normal.indexOf("\n---\n", 3);
  if (close < 0) {
    // A fence that closes on the file's last line, with no line break after it.
    if (normal.endsWith("\n---")) return { frontmatter: `${normal}\n`, body: "" };
    return { frontmatter: "", body: normal };
  }
  return { frontmatter: normal.slice(0, close + 5), body: normal.slice(close + 5) };
}

export interface ParsedNoteFile {
  frontmatter: string;
  note: TextNote;
}

/** Read a text note's file. The one line break a file ends with is not a paragraph. */
export function parseNoteFile(
  text: string,
  newId: IdSource,
  options: DecodeOptions = {},
): ParsedNoteFile {
  const { frontmatter, body } = splitNoteFile(text);
  const trimmed = body.endsWith("\n") ? body.slice(0, -1) : body;
  return { frontmatter, note: decodeNote(trimmed, newId, options) };
}

/** A text note's file: its frontmatter as it was, then the note. */
export function buildNoteFile(frontmatter: string, note: TextNote): string {
  const text = `${encodeNote(note)}\n`;
  // Without frontmatter, a divider on the first line and another one under it would be read as that.
  const fenced = frontmatter === "" && splitNoteFile(text).frontmatter !== "";
  const body = fenced ? text.replace(/^---/, "***") : text;
  return frontmatter + (frontmatter.includes("\r\n") ? body.replace(/\n/g, "\r\n") : body);
}

/** The frontmatter a new text note starts with. */
export function newNoteFrontmatter(createdIso: string): string {
  return `---\n${TEXT_NOTE_FLAG}: 1\ncreated: ${createdIso}\n---\n`;
}

/** A new, empty text note's file. */
export function newNoteFile(createdIso: string, newId: IdSource): string {
  return buildNoteFile(newNoteFrontmatter(createdIso), emptyNote(newId));
}
