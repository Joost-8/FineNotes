/**
 * Two pages side by side, scrolling down (discussion #635): the pages in
 * rows of two, as a book lies open. Which pages pair up is the notebook's
 * choice (`model/two-pages.ts`); whether there is room for two is the
 * pane's, asked at every layout and never stored.
 *
 * A row's pages share their top edge (`y`), which is how the functions here
 * tell a row: two shown pages belong together when their `y` is the same.
 * Everything that took "one page per height" for granted asks them instead:
 * the page being read, going a page on, and where a jump puts the view.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Page } from "../model/document";
import type { Pairing } from "../model/two-pages";
import { type ZoomPlace, type ZoomRect, clampZoomBox } from "../model/zoom-box";
import { dropPageAt } from "./lasso";
import type { DocumentLayout, PageBox } from "./page-layout";

/** Layout px between the two pages of a row: a spine, narrower than the gap between rows. */
export const PAIR_GAP = 12;

/** The narrowest pane, CSS px, that shows two pages: below it neither can be read. */
export const PAIR_MIN_WIDTH = 700;

/**
 * Once two pages show, how much taller than wide the pane may get before one
 * shows again: a toolbar row coming or going must not flip a squarish pane.
 */
const PAIR_KEEP = 0.9;

/**
 * Whether a pane has room for two pages: wide enough and not upright. A
 * tablet held upright, a phone or a narrow split view shows one page a row.
 * `was`: two pages show now.
 */
export function pairsFitPane(width: number, height: number, was: boolean): boolean {
  return width >= PAIR_MIN_WIDTH && width >= height * (was ? PAIR_KEEP : 1);
}

/**
 * Whether the pane has room for two pages, kept up at every layout. Two
 * things make a pane shorter that are no new pane, and change nothing: a
 * toolbar row coming or going (`rowMoved`), and the keyboard. While `typing`
 * the height says little, so only another width is looked at; once it ends
 * the pane is measured afresh.
 */
export class PairRoom {
  fits = false;
  private width = -1;
  private height = -1;
  /** The last answer was given while something was typed in. */
  held = false;

  measure(width: number, height: number, typing: boolean, rowMoved: boolean): boolean {
    const same = width === this.width;
    const kept = typing || rowMoved || (height === this.height && !this.held);
    if (!same || !kept) this.fits = pairsFitPane(width, height, this.fits);
    this.width = width;
    this.height = height;
    this.held = typing;
    return this.fits;
  }
}

/**
 * The pages in rows of two. Both meet the spine in the middle of the layout,
 * whatever their sizes, and share a top edge; the next row starts below the
 * taller one. A page without a partner keeps its own side: a last odd page
 * the left, a first page on its own the right, as in a book.
 */
export function layoutPairs(
  pages: readonly Page[],
  pairing: Pairing,
  room: { gap: number; side: number; marginY: number },
): DocumentLayout {
  let widest = 0;
  for (const page of pages) widest = Math.max(widest, page.geometry.width);
  const spine = room.side + widest;
  const shift = pairing === "alone" ? 1 : 0;
  const boxes: PageBox[] = [];
  let y = room.marginY;
  let tallest = 0;
  pages.forEach((page, index) => {
    const { width, height } = page.geometry;
    const right = (index + shift) % 2 === 1;
    if (!right && index > 0) {
      y += tallest + room.gap;
      tallest = 0;
    }
    const x = right ? spine + PAIR_GAP : spine - width;
    boxes.push({ index, id: page.id, x, y, width, height });
    tallest = Math.max(tallest, height);
  });
  const width = 2 * spine + PAIR_GAP;
  return {
    boxes,
    width,
    height: y + tallest + room.marginY,
    direction: "vertical",
    fitWidth: width,
    pairs: pairing,
  };
}

/** The part of the layout on screen, layout px. */
export interface PairView {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** How much of a page's width is between `left` and `right`, 0..1. */
function shownAcross(box: PageBox, left: number, right: number): number {
  if (!(box.width > 0)) return 0;
  const shown = Math.min(right, box.x + box.width) - Math.max(left, box.x);
  return Math.max(0, shown) / box.width;
}

/** The pages of the row with its top at `y`, left to right. */
function rowAt(layout: DocumentLayout, y: number): PageBox[] {
  return layout.boxes.filter((box) => box.parked !== true && box.y === y);
}

/** A page cut off by no more than this (layout px) is in view whole: a jump rounds. */
const WHOLE_SLACK = 2;

/** How much more of one page than of the other must show for it to be the one being read. */
const CLEARLY_MORE = 0.25;

/** The ids of the pages in one row with page `id`, itself included. */
export function pairRowOf(layout: DocumentLayout, id: string): string[] {
  const own = layout.pairs && layout.boxes.find((box) => box.id === id);
  return own ? rowAt(layout, own.y).map((box) => box.id) : [id];
}

/**
 * The page being read: of the row covering most of the view's height, the
 * page showing clearly more of its width; with both in view alike, the one
 * last written on, tapped or gone to (`touched`, a page id), else the left.
 * Of several rows in view whole (slides), it is the touched page's.
 */
export function currentPageInPairs(
  layout: DocumentLayout,
  view: PairView,
  touched: string | null,
): number {
  let best: PageBox | null = null;
  // -Infinity, not -1: past the last row every cover is negative.
  let bestCover = -Infinity;
  for (const box of layout.boxes) {
    if (box.parked) continue;
    const cover = Math.min(view.bottom, box.y + box.height) - Math.max(view.top, box.y);
    if (box.id === touched && cover >= box.height - WHOLE_SLACK) {
      best = box;
      break;
    }
    if (cover <= bestCover) continue;
    bestCover = cover;
    best = box;
  }
  if (!best) return 0;
  const [a, b] = rowAt(layout, best.y);
  if (!b) return a.index;
  // Beside a taller page, a short one can be scrolled past with the row still in view.
  const past = (box: PageBox) => box.y + box.height <= view.top + WHOLE_SLACK;
  if (past(a) !== past(b)) return past(a) ? b.index : a.index;
  const more = shownAcross(b, view.left, view.right) - shownAcross(a, view.left, view.right);
  if (Math.abs(more) > CLEARLY_MORE) return more > 0 ? b.index : a.index;
  return b.id === touched ? b.index : a.index;
}

/** A page counts as in view across the pane when this much of its width is. */
const IN_VIEW = 0.9;

/**
 * The page a step on (or back) goes to, from `from`. `next` gives the page
 * after a page that way, or the page itself when there is none (it passes
 * over boards and filtered pages). With the whole row in view the step is a
 * row, since the page beside is already there to read, and back lands on the
 * first page of that row; zoomed in on one page it is a page.
 */
export function pairStep(
  layout: DocumentLayout,
  from: number,
  view: { left: number; right: number },
  next: (index: number) => number,
): number {
  const own = layout.boxes[from];
  if (!own) return next(from);
  const row = rowAt(layout, own.y);
  if (row.some((box) => shownAcross(box, view.left, view.right) < IN_VIEW)) return next(from);
  let to = from;
  do {
    const on = next(to);
    // None further: the row being read stays.
    if (on === to) return from;
    to = on;
  } while (layout.boxes[to]?.y === own.y);
  // Back into a row: on to its first page.
  const y = layout.boxes[to]?.y;
  for (let on = next(to); on < to && layout.boxes[on]?.y === y; on = next(to)) to = on;
  return to;
}

/**
 * The page a jump to `to` is reckoned from (`planPageJump` counts pages): a
 * page of the same row or the row beside it is one page away, so going on a
 * row glides however many pages lie between.
 */
export function pairJumpFrom(layout: DocumentLayout, from: number, to: number): number {
  const a = layout.boxes[from];
  const b = layout.boxes[to];
  if (layout.pairs === undefined || !a || !b || from === to) return from;
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  const between = layout.boxes.some((box) => !box.parked && box.y > top && box.y < bottom);
  return between ? from : to - Math.sign(to - from);
}

/**
 * The scroll x (screen px) that shows page `to`, coming from page `from` at
 * scroll `x`. A page in view, or that fits the pane, moves no more than it
 * must; one wider than the pane shows the same part across as `from` did.
 */
export function pairScrollX(
  layout: DocumentLayout,
  from: number,
  to: number,
  scale: number,
  paneWidth: number,
  x: number,
): number {
  const box = layout.boxes[to];
  if (layout.pairs === undefined || !box || box.parked) return x;
  const left = box.x * scale;
  const right = (box.x + box.width) * scale - paneWidth;
  if (right <= left) return Math.min(left, Math.max(right, x));
  const was = layout.boxes[from] ?? box;
  return Math.min(right, Math.max(left, x + (box.x - was.x) * scale));
}

/**
 * A Zoom box dragged by (dx, dy) page px from `start` on page `index`: onto
 * the page its middle is over, beside, above or below, and kept on it.
 */
export function dragZoomBoxInPairs(
  layout: DocumentLayout,
  start: ZoomRect,
  dx: number,
  dy: number,
  index: number,
): ZoomPlace {
  const from = layout.boxes[index];
  if (!from) return { index, box: start };
  const x = from.x + start.x + dx;
  const y = from.y + start.y + dy;
  const shown = layout.boxes.filter((box) => box.parked !== true);
  const to = shown[dropPageAt(shown, { x: x + start.w / 2, y: y + start.h / 2 })] ?? from;
  const box = clampZoomBox({ ...start, x: x - to.x, y: y - to.y }, to.width, to.height);
  return { index: to.index, box };
}

/**
 * The page to keep when the pages go from one a row to two, or back: the one
 * last gone to (`touched`) while the view still stands where that put it,
 * (`topFor`), else `current`. With pages of different sizes the page covering most of the
 * view can be the next one, and turning there and back would lose the row.
 */
export function pageKeptByTurn(
  layout: DocumentLayout,
  current: number,
  touched: string | null,
  view: { y: number; height: number; scale: number },
  topFor: (layout: DocumentLayout, index: number) => number,
): number {
  const box = layout.boxes.find(({ id, parked }) => id === touched && parked !== true);
  if (!box) return current;
  const end = Math.max(0, layout.height * view.scale - view.height);
  const top = Math.min(topFor(layout, box.index) * view.scale, end);
  return Math.abs(view.y - top) <= WHOLE_SLACK ? box.index : current;
}
