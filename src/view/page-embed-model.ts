/**
 * The pure half of page embeds: `![[Physics.notebook#page=3]]` in an
 * ordinary note shows that page, read-only (see `page-embed.ts`).
 *
 * What a link asks for, the size a page is painted at, which painted pages
 * give their pixels back when there are too many, and the decoded notebooks
 * every embed of the same file shares.
 *
 * No DOM, no Obsidian.
 */

import { BOARD_BLOCK, BOARD_CUT_STEP, boardDrawingBox, drawnBounds } from "../model/board";
import type { Page, TextBoxElement } from "../model/document";
import { stripInkSuffix } from "../model/new-notebook";
import { findRegion, regionSubpathName } from "../model/regions";
import { pageFromSubpath } from "../search/notebook-search";
import { type PreviewPage, previewPageIndexes } from "../model/preview-pages";

/** The part of a page an embed shows, page px. */
export interface EmbedCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * What an embed of a board shows (`![[Mind map.notebook]]`): its drawing
 * with a little paper round it, the same cut its PDF export makes
 * (`boardDrawingBox`), not the metres of empty page it has grown to. An
 * empty board shows a strip of its paper, a block wide and half a block
 * tall, from its middle: there is nothing to frame, and a full square of
 * blank paper would push the note's text a screen down.
 */
export function boardEmbedBox(
  page: Page,
  textHeight?: (text: TextBoxElement) => number,
): EmbedCrop {
  if (drawnBounds(page, textHeight) !== null) return boardDrawingBox(page, textHeight);
  const step = (v: number): number => Math.max(0, Math.floor(v / BOARD_CUT_STEP) * BOARD_CUT_STEP);
  const width = Math.min(BOARD_BLOCK, page.geometry.width);
  const height = Math.min(BOARD_BLOCK / 2, page.geometry.height);
  return {
    x: step(page.geometry.width / 2 - width / 2),
    y: step(page.geometry.height / 2 - height / 2),
    width,
    height,
  };
}

/**
 * The page a link's subpath names, 1-based, in every form `pageFromSubpath`
 * reads (`#page=3`, `#Page 3`, `#p3`), whether or not the notebook has it.
 * `null` for any other subpath, such as a heading: those stay Obsidian's.
 */
export function embeddedPageNumber(subpath: string): number | null {
  const index = pageFromSubpath(subpath, Number.MAX_SAFE_INTEGER);
  return index === null ? null : index + 1;
}

/**
 * A stable page id subpath (`#id=hw-a1b2c3d4`): points to that exact page
 * even if pages are reordered or deleted in the backing notebook.
 */
export function embeddedPageId(subpath: string): string | null {
  const match = /^#?\s*id=([A-Za-z0-9_-]+)\s*$/.exec(subpath);
  return match ? match[1] : null;
}

/** 0-based index of the page with `pageId`, or -1 when absent. */
export function pageIndexById(pages: readonly Pick<Page, "id">[], pageId: string): number {
  return pages.findIndex((p) => p.id === pageId);
}

/**
 * What an embed of a notebook shows: page `page` (1-based); `whole` for a
 * link to the notebook itself; `region` for a named part of a page; `pageId`
 * for a stable page-id reference (`#id=…`).
 */
export interface EmbedTarget {
  /** The page named; 1 for a notebook embedded whole, or until a region/pageId is found. */
  page: number;
  /** `![[Physics.notebook]]`: every page is shown, one under the other. */
  whole: boolean;
  /** `![[Mind map.notebook#Krebs cycle]]`: the region of that name, alone (discussion #167). */
  region?: string;
  /** `![[Lecture.notebook#id=hw-a1b2c3d4]]`: stable page id (immune to page reorders). */
  pageId?: string;
}

/**
 * What an embed of a notebook with this subpath shows, the first that
 * matches:
 *
 * 1. no subpath: the whole notebook;
 * 2. a page (`#page=3`, `#Page 3`, `#p3`): that page, even when a region
 *    is named like one;
 * 3. a stable page id (`#id=…`): the page with that `page.id`;
 * 4. a block (`#^id`): `null`, left to Obsidian;
 * 5. any other text: the region of that name (`#Krebs cycle`). Whether the
 *    notebook has one is only known once it is read; when it has none, the
 *    embed is handed back to Obsidian, which shows the heading of that name
 *    in the note's text as it always did (`regionEmbedPart`).
 */
export function embedTarget(subpath: string): EmbedTarget | null {
  if (/^#?\s*$/.test(subpath)) return { page: 1, whole: true };
  const page = embeddedPageNumber(subpath);
  if (page !== null) return { page, whole: false };
  const pageId = embeddedPageId(subpath);
  if (pageId !== null) return { page: 1, whole: false, pageId };
  const region = regionSubpathName(subpath);
  return region === null ? null : { page: 1, whole: false, region };
}

/**
 * The page (1-based) and the part of it an embed of region `name` shows,
 * or `null` when the notebook has no region of that name.
 */
export function regionEmbedPart(
  pages: readonly Page[],
  name: string,
): { page: number; crop: EmbedCrop } | null {
  const found = findRegion(pages, name);
  if (!found) return null;
  const { x, y, w, h } = found.region;
  return { page: found.index + 1, crop: { x, y, width: w, height: h } };
}

/**
 * The most pages a hover preview of a notebook link shows; a notebook with
 * more shows its cover and the pages `previewPageIndexes` picks, then how
 * many it left out. An embed in a note shows every page. Set by memory on
 * an iPad: a hover preview is about 450 CSS px wide, painted 512 px at 2x,
 * so an A4 page holds 1024 × 1448 device px, 5.7 MB. Nine of them, the
 * preview scrolled end to end, hold 51 MB, inside the 64 MB all embeds may
 * keep painted (`EMBED_CANVAS_BUDGET`) with room for a page of the note
 * behind it; twelve would pass it. A test pins the sum.
 */
export const MAX_PREVIEW_PAGES = 9;

/**
 * The pages an embed shows, 1-based, in order. A single page names itself,
 * whether or not the notebook has it (the embed then says it is missing). A
 * notebook embedded whole shows every page, one under the other; in a hover
 * preview, a notebook of more than `MAX_PREVIEW_PAGES` shows its cover and
 * the pages its contents and bookmarks point to (`previewPageIndexes`).
 */
export function embedPageNumbers(
  target: EmbedTarget,
  pages: readonly PreviewPage[],
  hover = false,
): number[] {
  if (!target.whole) return [target.page];
  if (!hover) return pages.map((_, i) => i + 1);
  return previewPageIndexes(pages, MAX_PREVIEW_PAGES).map((i) => i + 1);
}

/**
 * The link a click on page `page` of an embed opens: the embed's own link
 * for a single page, and that page of the notebook for one embedded whole
 * (`Physics.notebook` → `Physics.notebook#page=3`), so the notebook opens
 * where the click was.
 */
export function embedPageLink(linktext: string, target: EmbedTarget, page: number): string {
  if (!target.whole && !target.pageId) return linktext;
  const hash = linktext.indexOf("#");
  const path = hash < 0 ? linktext : linktext.slice(0, hash);
  return `${path}#page=${page}`;
}

/**
 * A page's label in an embed: "Physics, page 3", the notebook's name for
 * its only page, or "Mind map, Krebs cycle" for a region.
 */
export function embedPageLabel(
  basename: string,
  target: EmbedTarget,
  page: number,
  pageCount: number,
): string {
  return (target.whole && pageCount <= 1) || target.region !== undefined
    ? embedLabel(basename, target)
    : pageLinkLabel(basename, page);
}

/**
 * The width a page is painted at for a PDF export, CSS px, when the print
 * layout gives the box none (a page box measures 0 until it is laid out):
 * about a portrait A4 page's text column.
 */
export const PRINT_FALLBACK_WIDTH = 680;
/** Device px per CSS px when painting for a PDF export: sharp on paper, not a screen's ratio. */
export const PRINT_DPR = 2;

/**
 * The size to paint at for a PDF export of a box `cssWidth` wide (0 when
 * unknown); `aspect` as for {@link embedPaintSize}.
 */
export function printPaintSize(cssWidth: number, aspect = 0): { cssWidth: number; dpr: number } {
  const width = cssWidth > 0 && Number.isFinite(cssWidth) ? cssWidth : PRINT_FALLBACK_WIDTH;
  // Never null: the width is positive.
  return embedPaintSize(width, PRINT_DPR, aspect) ?? { cssWidth: PRINT_FALLBACK_WIDTH, dpr: 1 };
}

const QUOTE_PREFIX_RE = /^((?:[ \t]*>[ \t]?)+)/;

function stripQuotePrefix(line: string, depth: number): string | null {
  let rest = line;
  for (let i = 0; i < depth; i++) {
    const match = /^[ \t]*>[ \t]?/.exec(rest);
    if (!match) return null;
    rest = rest.slice(match[0].length);
  }
  return rest;
}

/** Whether `line` is an Obsidian callout header (`> [!type] optional title`). */
export function isCalloutHeaderLine(line: string): boolean {
  const quote = QUOTE_PREFIX_RE.exec(line);
  if (!quote) return false;
  return /^\[![^\]]+\]/.test(line.slice(quote[1].length).trim());
}

/**
 * Where on `line` an embed goes for a cursor at column `ch`: past the end of
 * a callout header (`> [!type] title`), so its title is never split, and
 * past a quote prefix (`> `, `> > `) when the cursor sits inside or before
 * it, so the embed stays inside the quote instead of cutting it in two.
 */
export function embedColumn(line: string, ch: number): number {
  if (isCalloutHeaderLine(line)) return line.length;
  const quote = QUOTE_PREFIX_RE.exec(line);
  return quote && ch < quote[1].length ? quote[1].length : ch;
}

/**
 * The text that embeds a new notebook at the cursor: `link` (as Obsidian's
 * `generateMarkdownLink` wrote it, `[[…]]` or `[…](…)`) made an embed, on a
 * paragraph of its own: a blank line from text `before` and `after` the
 * cursor on its line, and from the lines above (`above`) and below
 * (`below`) when they hold text, so the embed shows as a block and the text
 * around it stays where it was. Inside a blockquote or callout (`> `), keeps
 * the quote prefix on every inserted line so the callout is never broken, and
 * separates unquoted following text with a blank line so CommonMark does not
 * pull it into the quote as a lazy continuation.
 */
export function embedInsertion(
  link: string,
  before: string,
  after: string,
  above = "",
  below = "",
): string {
  const embed = link.startsWith("!") ? link : `!${link}`;
  const quote = QUOTE_PREFIX_RE.exec(before);
  if (!quote) {
    const head = before.trim() ? "\n\n" : above.trim() ? "\n" : "";
    const tail = after.trim() ? "\n\n" : below.trim() ? "\n" : "";
    return `${head}${embed}${tail}`;
  }
  const rawPrefix = quote[1];
  const depth = (rawPrefix.match(/>/g) ?? []).length;
  const hasTrailingSpace = /[ \t]$/.test(rawPrefix);
  const prefix = hasTrailingSpace ? rawPrefix : `${rawPrefix} `;
  const blank = prefix.trimEnd();
  const beforeText = before.slice(rawPrefix.length).trim();
  const afterText = after.trim();
  const aboveQuoted = stripQuotePrefix(above, depth);
  const belowQuoted = stripQuotePrefix(below, depth);
  const aboveText = aboveQuoted !== null ? aboveQuoted.trim() : "";
  const belowText = belowQuoted !== null ? belowQuoted.trim() : "";
  const isCalloutHeader = (s: string): boolean => /^\[![^\]]+\]/.test(s);

  let head: string;
  if (beforeText) {
    head = isCalloutHeader(beforeText) ? `\n${prefix}` : `\n${blank}\n${prefix}`;
  } else if (aboveText && !isCalloutHeader(aboveText)) {
    head = `\n${prefix}`;
  } else {
    head = hasTrailingSpace ? "" : " ";
  }

  const belowQuote = QUOTE_PREFIX_RE.exec(below);
  const belowDepth = belowQuote ? (belowQuote[1].match(/>/g) ?? []).length : 0;
  let tail: string;
  if (afterText) {
    tail = `\n${blank}\n${prefix}`;
  } else if (belowText) {
    tail = `\n${blank}`;
  } else if (belowDepth === 0 && below.trim()) {
    // Unquoted text directly below would lazy-continue the blockquote without a blank line.
    tail = "\n";
  } else if (belowDepth > 0 && belowDepth < depth) {
    // Returning to an outer callout/quote: keep the parent quote intact with an outer blank quote line.
    const outerPrefix = belowQuote ? belowQuote[1].trimEnd() : "";
    const outerText = stripQuotePrefix(below, belowDepth)?.trim() ?? "";
    tail = outerText ? `\n${outerPrefix}` : "";
  } else {
    tail = "";
  }
  return `${head}${embed}${tail}`;
}

/**
 * What an embed reads as when it is a link: "Physics" for the whole
 * notebook, "Mind map, Krebs cycle" for a region, else "Physics, page 3".
 */
export function embedLabel(basename: string, target: EmbedTarget): string {
  if (target.region !== undefined) return `${stripInkSuffix(basename)}, ${target.region}`;
  return target.whole ? stripInkSuffix(basename) : pageLinkLabel(basename, target.page);
}

/** What a link to page `page` (1-based) of a notebook reads as: "Physics, page 3". */
export function pageLinkLabel(basename: string, page: number): string {
  return `${stripInkSuffix(basename)}, page ${page}`;
}

/**
 * The width an embed asks for, CSS px: Obsidian's size syntax,
 * `![[Physics.notebook#page=3|300]]` (or `|300x200`, whose height the page's
 * own shape overrides). Live preview hands it over as a `width` attribute,
 * reading view as the `alt` text. `null` for none, or an alias.
 */
export function embedWidth(widthAttr: string | null, alt: string | null): number | null {
  for (const text of [widthAttr, alt]) {
    const match = /^\s*(\d+)(?:\s*x\s*\d*)?\s*$/i.exec(text ?? "");
    const width = match ? Number(match[1]) : 0;
    if (width > 0) return width;
  }
  return null;
}

/** Steps an embed's painted width snaps to, CSS px, so a resize repaints only past one. */
export const EMBED_WIDTH_STEP = 64;
/** The widest an embed is painted, device px: past it the canvas only costs memory. */
export const MAX_EMBED_DEVICE_WIDTH = 2048;
/**
 * The tallest a cut-out embed (a board's drawing, a region) is painted,
 * device px: a tall narrow cut shown at the note's width would otherwise
 * make a canvas many screens high.
 */
export const MAX_EMBED_DEVICE_HEIGHT = 4096;

/**
 * The size to paint at for a box `cssWidth` CSS px wide on a screen of
 * `dpr`: the width rounded up to the next step (the canvas is shown at the
 * box's width, so a little larger is sharp and a little smaller is not), and
 * the pixel ratio lowered so the canvas stays within
 * `MAX_EMBED_DEVICE_WIDTH`, and, given a cut's `aspect` (height / width),
 * within `MAX_EMBED_DEVICE_HEIGHT`. `null` while the box has no width yet.
 */
export function embedPaintSize(
  cssWidth: number,
  dpr: number,
  aspect = 0,
): { cssWidth: number; dpr: number } | null {
  if (!(cssWidth > 0)) return null;
  const width = Math.ceil(cssWidth / EMBED_WIDTH_STEP) * EMBED_WIDTH_STEP;
  const ratio = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  const tall =
    aspect > 0 && Number.isFinite(aspect) ? MAX_EMBED_DEVICE_HEIGHT / (width * aspect) : 1 / 0;
  return { cssWidth: width, dpr: Math.min(ratio, MAX_EMBED_DEVICE_WIDTH / width, tall) };
}

/** One painted embed, as the budget sees it. */
export interface PaintedEmbed<K> {
  key: K;
  /** Its canvas' backing store: width × height × 4. */
  bytes: number;
  /** On screen now. */
  visible: boolean;
  /** When it was last on screen, ms on any clock that only goes up. */
  lastSeen: number;
}

/**
 * All painted embeds together may hold this many bytes of canvas. A note
 * that embeds thirty pages would otherwise keep thirty page-sized canvases,
 * and WebKit on an older iPad kills a page past a few hundred MB of them.
 */
export const EMBED_CANVAS_BUDGET = 64 * 1024 * 1024;

/**
 * The embeds to give their canvas back so the rest fit in `budget`: those
 * off screen, the longest gone first. One on screen is never chosen, even
 * when the screen alone is over budget.
 */
export function embedsToRelease<K>(painted: readonly PaintedEmbed<K>[], budget: number): K[] {
  let total = 0;
  for (const entry of painted) total += entry.bytes;
  const out: K[] = [];
  const offScreen = painted.filter((entry) => !entry.visible);
  offScreen.sort((a, b) => a.lastSeen - b.lastSeen);
  for (const entry of offScreen) {
    if (total <= budget) break;
    out.push(entry.key);
    total -= entry.bytes;
  }
  return out;
}

/**
 * Decoded notebooks by path, for every embed of the same file to share: one
 * read and one decode however many of its pages a note shows, and again only
 * when the file changes (its `version`, the modification time). A load in
 * flight is shared too. Holds at most `limit` notebooks, the least recently
 * asked for leaving first; an embed keeps only its own page.
 */
export class SharedNotebooks<T> {
  private readonly entries = new Map<string, { version: number; value: Promise<T> }>();

  constructor(private readonly limit = 4) {}

  /** The notebook at `path` as of `version`, loading it if that is not what is held. */
  get(path: string, version: number, load: () => Promise<T>): Promise<T> {
    const held = this.entries.get(path);
    if (held && held.version === version) {
      // Most recently used goes to the end.
      this.entries.delete(path);
      this.entries.set(path, held);
      return held.value;
    }
    const value = load();
    const entry = { version, value };
    this.entries.delete(path);
    this.entries.set(path, entry);
    // A load that fails is not kept: the next ask tries again.
    value.catch(() => {
      if (this.entries.get(path) === entry) this.entries.delete(path);
    });
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return value;
  }

  /** The file at `path` changed, moved or went: the next ask reads it again (its single pages too). */
  forget(path: string): boolean {
    let forgot = this.entries.delete(path);
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(`${path}#`)) forgot = this.entries.delete(key) || forgot;
    }
    return forgot;
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
