/**
 * What is on a page and exactly where, for Ask AI: every object with an id,
 * and every word of the handwriting and of a PDF page's print, so that the
 * AI points at a word by its id (`point_out`) and never at a guessed place.
 *
 * Ids: `ink:s12` is a line of handwriting, named by its first stroke;
 * `ink:s12/3` its third word and `ink:s12/2-4` its second to fourth. `pdf:7`
 * is the seventh printed line and `pdf:7/2` a word of it. Everything else is
 * its kind and its own id (`text:t3`, `shape:s9`).
 *
 * A word of handwriting is kept as its strokes ({@link ToldWords}), so its
 * place is always where the ink is now, also after it was moved, and a word
 * erased since the AI read the page never passes its number on to another.
 *
 * PURE: no DOM, no Obsidian.
 */

import type { TextLayout } from "../canvas/pdf-text";
import { POINT_STRIDE, type Page, type Stroke } from "../model/document";
import { segmentPage } from "./hwr/lines";

/** Left, top, right, bottom, in page px. */
export type Area = readonly [number, number, number, number];

/** A word read in the ink: its text and its strokes. */
export interface InkWordRead {
  text: string;
  strokeIds: readonly string[];
}

/** A printed line of a PDF page, and its words. */
export interface PrintedLine {
  area: Area;
  words: Array<{ text: string; area: Area }>;
}

/** What is known of a page beyond the page itself. */
export interface PageLook {
  /** The words the device read in its handwriting. */
  words: readonly InkWordRead[];
  /** Lines read whose words have no ink of their own. */
  lines: readonly InkWordRead[];
  /** The printed lines of the PDF page behind it. */
  print: readonly PrintedLine[];
}

export const NO_LOOK: PageLook = { words: [], lines: [], print: [] };

/** An object on a page, as `read_objects` lists it. */
export interface Listed {
  id: string;
  kind: string;
  area: Area;
  /** What the AI is told beyond its id, kind and place. */
  about: Record<string, unknown>;
  /** The strokes it is made of. */
  strokes?: string[];
  /** A line of handwriting's words, each as its strokes. */
  words?: string[][];
}

/** Most objects one `read_objects` lists. */
export const MAX_LISTED = 150;
/** Most of an object's text it shows, characters. */
const MAX_SHOWN = 300;

const round = (n: number): number => Math.round(n * 1000) / 1000;
const shown = (text: string): string => {
  const chars = [...text];
  return chars.length > MAX_SHOWN ? `${chars.slice(0, MAX_SHOWN).join("")}…` : text;
};

/** `1:The 2:sum`. */
const numbered = (words: readonly string[]): string =>
  words.map((word, i) => `${i + 1}:${word}`).join(" ");

/** The smallest area round them all; null for none. */
export function around(areas: Iterable<Area>): Area | null {
  let out: [number, number, number, number] | null = null;
  for (const a of areas) {
    out = out
      ? [
          Math.min(out[0], a[0]),
          Math.min(out[1], a[1]),
          Math.max(out[2], a[2]),
          Math.max(out[3], a[3]),
        ]
      : [a[0], a[1], a[2], a[3]];
  }
  return out;
}

/** A stroke's place by its points. */
function strokeArea(stroke: Stroke): Area | null {
  const points: Area[] = [];
  for (let i = 0; i + 1 < stroke.pts.length; i += POINT_STRIDE) {
    const x = stroke.pts[i];
    const y = stroke.pts[i + 1];
    points.push([x, y, x, y]);
  }
  return around(points);
}

/** Where strokes `ids` of `page` are now; null when none of them is there. */
export function strokesArea(page: Page, ids: Iterable<string>): Area | null {
  const wanted = new Set(ids);
  return around(
    page.strokes.flatMap((stroke) => {
      const area = wanted.has(stroke.id) ? strokeArea(stroke) : null;
      return area ? [area] : [];
    }),
  );
}

/** The printed lines of a PDF page's text, as laid out on the page. */
export function printedLines(layout: TextLayout): PrintedLine[] {
  const out: PrintedLine[] = [];
  for (const line of layout.lines) {
    const words: PrintedLine["words"] = [];
    let open: { text: string; x0: number; x1: number } | null = null;
    const close = (): void => {
      if (open) words.push({ text: open.text, area: [open.x0, line.top, open.x1, line.bottom] });
      open = null;
    };
    for (const char of layout.chars.slice(line.start, line.end)) {
      if (/^\s*$/.test(char.ch)) close();
      else if (open) open = { text: open.text + char.ch, x0: open.x0, x1: char.x1 };
      else open = { text: char.ch, x0: char.x0, x1: char.x1 };
    }
    close();
    const area = around(words.map((word) => word.area));
    if (area) out.push({ area, words });
  }
  return out;
}

/** About how tall a text box is that keeps no height: its lines at its width. */
function textHeight(box: Page["textBoxes"][number]): number {
  if (box.h !== undefined) return box.h;
  const perLine = Math.max(1, Math.floor(box.w / (box.fontSize * 0.5)));
  const lines = box.text
    .split("\n")
    .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perLine)), 0);
  return lines * box.fontSize * 1.3;
}

/** The words of a line cut by its gaps (`found`), as they were read where they were. */
function lineWords(look: PageLook, found: string[][]): { said: unknown; words: string[][] } {
  const line = new Set(found.flat());
  const within = (word: InkWordRead): boolean =>
    word.strokeIds.length > 0 && word.strokeIds.every((id) => line.has(id));
  const read = look.words.filter(within);
  if (read.length > 0) {
    return {
      said: numbered(read.map((word) => word.text)),
      words: read.map((word) => [...word.strokeIds]),
    };
  }
  // Not read: how many words there are, so that they can still be named.
  return { said: look.lines.find(within)?.text ?? found.length, words: found };
}

/** Everything on `page` but its print, bottom to top within its kind. `hidden`: layers not shown. */
export function listObjects(
  page: Page,
  look: PageLook = NO_LOOK,
  hidden: ReadonlySet<string> = new Set(),
): Listed[] {
  const out: Listed[] = [];
  const seen = (element: { layer?: string }): boolean =>
    element.layer === undefined || !hidden.has(element.layer);
  const put = (
    prefix: string,
    id: string,
    kind: string,
    area: Area,
    about: Record<string, unknown>,
    more: Pick<Listed, "strokes" | "words"> = {},
  ): void => {
    out.push({ id: `${prefix}:${id}`, kind, area, about, ...more });
  };
  const strokes = page.strokes.filter(seen);
  for (const stroke of strokes) {
    const area = stroke.shape ? strokeArea(stroke) : null;
    if (!stroke.shape || !area) continue;
    const kind = stroke.shape === "line" && stroke.heads ? "arrow" : stroke.shape;
    put("shape", stroke.id, kind, area, { color: stroke.color }, { strokes: [stroke.id] });
  }
  const pen = strokes.filter((stroke) => !stroke.shape && stroke.tool === "pen");
  for (const line of segmentPage(pen).lines) {
    const found = line.words.map((word) => word.strokes.map((stroke) => stroke.id));
    const ids = found.flat();
    if (ids.length === 0) continue;
    const read = lineWords(look, found);
    const color = line.words[0]?.strokes[0]?.color;
    put(
      "ink",
      ids[0],
      "handwriting",
      line.box,
      { words: read.said, color },
      { strokes: ids, words: read.words },
    );
  }
  for (const stroke of strokes) {
    const area = !stroke.shape && stroke.tool !== "pen" ? strokeArea(stroke) : null;
    if (area)
      put("ink", stroke.id, stroke.tool, area, { color: stroke.color }, { strokes: [stroke.id] });
  }
  for (const image of page.images.filter(seen)) {
    const area: Area = [image.x, image.y, image.x + image.w, image.y + image.h];
    if (image.sticky) {
      const text = page.textBoxes.filter((box) => box.onSticky === image.id).map((box) => box.text);
      put("sticky", image.id, "sticky note", area, { text: shown(text.join("\n")) });
    } else {
      put("picture", image.id, "picture", area, { file: image.path });
    }
  }
  for (const box of page.textBoxes.filter(seen)) {
    if (box.onSticky) continue;
    put("text", box.id, "text", [box.x, box.y, box.x + box.w, box.y + textHeight(box)], {
      text: shown(box.text),
      ...(box.onShape ? { in: `shape:${box.onShape}` } : {}),
    });
  }
  const total = (sizes: readonly number[]): number => sizes.reduce((a, b) => a + b, 0);
  for (const table of (page.tables ?? []).filter(seen)) {
    const { x, y } = table;
    put("table", table.id, "table", [x, y, x + total(table.cols), y + total(table.rows)], {
      cells: table.cells.map((row) => row.map(shown)),
    });
  }
  for (const graph of (page.graphs ?? []).filter(seen)) {
    const { x, y, w, h } = graph;
    put("graph", graph.id, "graph", [x, y, x + w, y + h], { expressions: graph.spec.expressions });
  }
  for (const equation of (page.equations ?? []).filter(seen)) {
    const { x, y, w, h } = equation;
    put("equation", equation.id, "equation", [x, y, x + w, y + h], { tex: shown(equation.tex) });
  }
  for (const comment of page.comments ?? []) {
    const { x, y } = comment;
    put("comment", comment.id, "comment", [x, y, x, y], {
      text: shown(comment.text),
      by: comment.author === "ai" ? "you" : "the user",
    });
  }
  return out;
}

/** `read_objects`: what is on page `number` (from 1), read on from object `from`. */
export function objectsText(
  number: number,
  page: Page,
  listed: readonly Listed[],
  print: readonly PrintedLine[],
  from: number,
): string {
  const { width, height } = page.geometry;
  const all: Array<Record<string, unknown>> = listed.map(({ id, kind, area, about }) => ({
    id,
    kind,
    x: round(area[0] / width),
    y: round(area[1] / height),
    width: round((area[2] - area[0]) / width),
    height: round((area[3] - area[1]) / height),
    ...about,
  }));
  print.forEach((line, i) =>
    all.push({
      id: `pdf:${i + 1}`,
      y: round(line.area[1] / height),
      words: numbered(line.words.map((word) => word.text)),
    }),
  );
  if (all.length === 0) return `Page ${number} is empty.`;
  if (all.length <= from) return `Page ${number} has ${all.length} objects.`;
  const out = [`Page ${number}, ${all.length} objects:`];
  for (const object of all.slice(from, from + MAX_LISTED)) out.push(JSON.stringify(object));
  if (all.length > from + MAX_LISTED) out.push(`(More: read on with from: ${from + MAX_LISTED}.)`);
  return out.join("\n");
}

/**
 * The words the AI was told of, as their strokes: its numbers mean these
 * until it reads the page again, whatever the user writes in between.
 */
export class ToldWords {
  private readonly pages = new Map<string, Map<string, string[][]>>();

  told(pageId: string, listed: readonly Listed[]): void {
    const lines = new Map<string, string[][]>();
    for (const line of listed) if (line.words?.length) lines.set(line.id, line.words);
    this.pages.set(pageId, lines);
  }

  words(pageId: string, line: string): string[][] | null {
    return this.pages.get(pageId)?.get(line) ?? null;
  }
}

/** `ink:s12/2-4` as `ink:s12` and words 1 to 3 (from 0); without a `/`, the whole. */
function partsOf(id: string): { base: string; words: [number, number] | null } | null {
  const slash = id.lastIndexOf("/");
  if (slash < 0) return { base: id, words: null };
  const match = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(id.slice(slash + 1));
  if (!match) return null;
  const from = Number(match[1]);
  const to = match[2] === undefined ? from : Number(match[2]);
  return from >= 1 && to >= from ? { base: id.slice(0, slash), words: [from - 1, to - 1] } : null;
}

const noWord = (base: string, n: number): string =>
  n === 0 ? `${base} has no words.` : `${base} has only ${n === 1 ? "one word" : `${n} words`}.`;

/** What an id is looked up in. */
export interface SightOf {
  page: Page;
  listed: readonly Listed[];
  print: readonly PrintedLine[];
  told?: ToldWords;
}

/** Where `id` is on the page now, page px; or what is wrong with it. */
export function areaOfId(sight: SightOf, id: string): Area | string {
  const gone = `there is no ${id} on this page.`;
  const parts = partsOf(id);
  if (!parts) return gone;
  const { base, words } = parts;
  if (base.startsWith("pdf:")) {
    const n = Number(base.slice(4));
    const line = Number.isInteger(n) ? sight.print[n - 1] : undefined;
    if (!line) return gone;
    if (!words) return line.area;
    if (words[1] >= line.words.length) return noWord(base, line.words.length);
    return around(line.words.slice(words[0], words[1] + 1).map((word) => word.area)) ?? gone;
  }
  // A line is named by its first stroke; any other stroke of it finds it too.
  const stroke = base.startsWith("ink:") ? base.slice(4) : null;
  const object =
    sight.listed.find((l) => l.id === base) ??
    (stroke === null ? undefined : sight.listed.find((l) => l.strokes?.includes(stroke)));
  if (!words) return object?.area ?? gone;
  const pageId = sight.page.id;
  const line =
    sight.told?.words(pageId, base) ??
    (object ? (sight.told?.words(pageId, object.id) ?? object.words) : undefined);
  if (!line) return gone;
  if (words[1] >= line.length) return noWord(base, line.length);
  const strokes = line.slice(words[0], words[1] + 1).flat();
  return strokesArea(sight.page, strokes) ?? `${id} is not on the page any more.`;
}

/** What is written on the page, which a comment's marker does not cover. */
export function takenAreas(sight: SightOf): Area[] {
  const taken: Area[] = [];
  for (const object of sight.listed) {
    if (object.id.startsWith("comment:") || object.id.startsWith("shape:")) continue;
    // A line is as free as the gaps in it.
    if (object.words?.length) {
      for (const word of object.words) {
        const area = strokesArea(sight.page, word);
        if (area) taken.push(area);
      }
    } else taken.push(object.area);
  }
  for (const line of sight.print) taken.push(...line.words.map((word) => word.area));
  return taken;
}

/**
 * Where `wanted` stands among `words` (a page's words in reading order): the
 * words in a row that are it, or the row most like it when more than half of
 * it is there, since handwriting is read with mistakes. First and last.
 */
export function findWords(words: readonly string[], wanted: string): [number, number] | null {
  const bare = (word: string): string => {
    const low = word.toLowerCase();
    return low.replace(/^[!-/:-@[-`{-~]+|[!-/:-@[-`{-~]+$/g, "") || low;
  };
  const want = wanted.split(/\s+/).filter(Boolean).map(bare);
  const have = words.map(bare);
  const n = Math.min(want.length, have.length);
  if (n === 0) return null;
  let most = 0;
  let best = 0;
  for (let at = 0; at + n <= have.length; at++) {
    let same = 0;
    for (let i = 0; i < n; i++) if (have[at + i] === want[i]) same++;
    if (same > most) [most, best] = [same, at];
  }
  return most * 2 > want.length ? [best, best + n - 1] : null;
}

/** Where `spot` (an id, or some words that stand there) is on the page; null: not there. */
export function findSpot(sight: SightOf, look: PageLook, spot: string): Area | null {
  const byId = areaOfId(sight, spot);
  if (typeof byId !== "string") return byId;
  const ink = findWords(
    look.words.map((word) => word.text),
    spot,
  );
  if (ink) {
    const area = strokesArea(
      sight.page,
      look.words.slice(ink[0], ink[1] + 1).flatMap((word) => [...word.strokeIds]),
    );
    if (area) return area;
  }
  const print = sight.print.flatMap((line) => line.words);
  const at = findWords(
    print.map((word) => word.text),
    spot,
  );
  if (at) return around(print.slice(at[0], at[1] + 1).map((word) => word.area));
  // Typed words: the text box, note or table they are in.
  const wanted = spot.trim().toLowerCase();
  if (!wanted) return null;
  const holds = (value: unknown): boolean =>
    typeof value === "string"
      ? value.toLowerCase().includes(wanted)
      : Array.isArray(value) && value.some(holds);
  return (
    sight.listed.find((l) => holds(l.about.text) || holds(l.about.tex) || holds(l.about.cells))
      ?.area ?? null
  );
}
