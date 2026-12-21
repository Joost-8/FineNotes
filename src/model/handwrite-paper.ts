/**
 * The paper of a Handwrite here block (discussion #572): a plain or designed
 * paper, which grows with the ink, or a page of My templates (a PDF), which
 * shows whole: the block takes the template's shape and keeps it.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Backdrop, Page, PageGeometry, PdfBackdrop, SyntheticBackdrop } from "./document";
import {
  INLINE_BOTTOM_PAD,
  INLINE_DEFAULT_HEIGHT,
  inlineTrimHeight,
  isInlineSketchPage,
  lowestInlineContentY,
} from "./inline-sketch";
import {
  PAPER_COPY_PREFIX,
  type PaperEntry,
  paperBackdrop,
  paperGeometry,
  paperName,
} from "./paper-library";

/** A template of My templates, as a block remembers it: where it is, and its shape. */
export type BlockTemplate = Pick<PaperEntry, "path" | "page" | "width" | "height">;

/** What a block is written on. */
export type BlockPaper =
  { kind: "plain"; backdrop: SyntheticBackdrop } | { kind: "template"; template: BlockTemplate };

/**
 * The tallest a template's block may be for its width: a little over A4
 * (1.415 once rounded to page px). The editor's layers are as tall as the
 * block, so a long strip of a template may not decide it.
 */
const TALLEST = 1.5;

/** A stored {@link BlockTemplate}, or null for anything else. */
export function parseBlockTemplate(raw: unknown): BlockTemplate | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { path, page, width, height } = raw as Record<string, unknown>;
  if (typeof path !== "string" || path.trim() === "") return null;
  if (typeof page !== "number" || !Number.isInteger(page) || page < 0) return null;
  const size = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  return size(width) && size(height) ? { path, page, width, height } : null;
}

/** Whether a block's height follows its ink and its bottom handle: not on a template, shown whole. */
export function blockIsResizable(page: Pick<Page, "id" | "backdrop">): boolean {
  return isInlineSketchPage(page) && page.backdrop.kind !== "pdf";
}

/**
 * Template `template`, from the notebook's copy at `copyPath`, as the paper of
 * `page`: the page's width and the template's shape. A template taller than a
 * page is fitted, centred, in the tallest block; ink that reaches below it
 * keeps room, with the template at the top.
 */
export function templateOnBlock(
  page: Page,
  template: BlockTemplate,
  copyPath: string,
): { backdrop: PdfBackdrop; geometry: PageGeometry } {
  const width = page.geometry.width;
  const own = paperGeometry(template, width);
  const tallest = Math.round(width * TALLEST);
  const lowest = lowestInlineContentY(page);
  const shown = Math.min(own.height, tallest);
  const height = Math.max(shown, lowest > 0 ? Math.ceil(lowest + INLINE_BOTTOM_PAD) : 0);
  const backdrop = paperBackdrop(copyPath, template.page);
  if (own.height > tallest) {
    const fitted = Math.round((width * shown) / own.height);
    backdrop.frame = {
      x: Math.round((width - fitted) / 2),
      y: 0,
      width: fitted,
      height: shown,
    };
  } else if (height > shown) {
    backdrop.frame = { x: 0, y: 0, width, height: shown };
  }
  return { backdrop, geometry: { width, height } };
}

/** The size of `page` once plain paper takes a template's place: its ink's, at least a new block's. */
export function plainBlockGeometry(page: Page): PageGeometry {
  return {
    ...page.geometry,
    height: Math.max(INLINE_DEFAULT_HEIGHT, inlineTrimHeight(page)),
  };
}

/** Whether `backdrop` is a notebook's copy of `template`, for the picker to show it as chosen. */
export function isCopyOfTemplate(backdrop: Backdrop, template: BlockTemplate): boolean {
  if (backdrop.kind !== "pdf" || backdrop.page !== template.page) return false;
  const leaf = backdrop.path.slice(backdrop.path.lastIndexOf("/") + 1);
  const stem = leaf.replace(/\.pdf$/i, "").replace(/ \d+$/, "");
  const name = `${PAPER_COPY_PREFIX}${paperName(template.path)}`;
  return leaf.replace(/\.pdf$/i, "") === name || stem === name;
}
