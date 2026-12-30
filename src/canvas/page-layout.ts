/**
 * Page stacking: the geometry that turns `doc.pages[]` into discrete sheets of
 * paper with a gap between them — top to bottom, or (a notebook's "Scroll
 * direction" setting, as in GoodNotes) left to right. Pure — no DOM, no
 * Obsidian.
 *
 * ## Three coordinate spaces, and why they are separate
 *
 * 1. **page space** — what is stored in `Stroke.pts`. Page-local: `(0,0)` is the
 *    page's top-left corner and the page is `geometry.width x geometry.height`
 *    page px, fixed forever.
 * 2. **layout space** — pages stacked vertically, each at its *intrinsic* size,
 *    separated by {@link PAGE_GAP} and centred on the widest page. Still fixed:
 *    nothing here depends on the window, the device or the zoom level.
 * 3. **screen space** — layout space multiplied by the view scale and offset by
 *    scroll. This is the only space that knows the viewport exists.
 *
 * The one-way street `page -> layout -> screen` is the whole reason pagination
 * fixes cross-device ink drift (see research/RESEARCH.md, "Sync and data loss":
 * a competitor's author calls the coordinate problem "not going to go away"
 * precisely because their ink coordinates are viewport-derived). **Never invert
 * it.** A screen measurement may be converted down to page space to record a
 * new stroke; a page coordinate must never be rewritten because the viewport
 * changed size.
 */

import {
  type Bounds,
  POINT_STRIDE,
  type Page,
  type PageGeometry,
  type ScrollDirection,
} from "../model/document";

import type { Pairing } from "../model/two-pages";
import { layoutPairs } from "./page-pairs";

export type { ScrollDirection };

/** Vertical gap between two stacked pages, in layout px. */
export const PAGE_GAP = 36;

/**
 * The gap between pages with "Join pages" on (discussion #51): none, so
 * the pages run on as one sheet, down or across. Only the layout changes:
 * every page keeps its own box and its own page space.
 */
export const JOINED_PAGE_GAP = 0;

/**
 * Horizontal breathing room either side of the widest page, as a fraction of
 * that page's width. The design brief asks for "generous margins either side -
 * the page is an object on a desk, not a region that fills the pane".
 */
export const PAGE_MARGIN_X_RATIO = 0.09;

/** Floor for the side margin, in layout px (tiny pages still get a gutter). */
export const PAGE_MARGIN_X = 24;

/** Space above the first page and below the last, in layout px. */
export const PAGE_MARGIN_Y = 24;

/** Where one page sits in layout space, plus its intrinsic size. */
export interface PageBox {
  /** Index into `doc.pages`. */
  index: number;
  id: string;
  /** Top-left of the page in layout space. */
  x: number;
  y: number;
  /** Intrinsic page size (page px). Layout space is 1:1 with page px. */
  width: number;
  height: number;
  /**
   * Out of the way, never shown (discussion #160): a board not being shown,
   * placed far below the pages ({@link BOARD_PARKED_Y}). Its box keeps its
   * index so `boxes[i]` stays `pages[i]`; every measure of the layout
   * (ranges, the page being read, row snapping, joins) leaves it out.
   */
  parked?: true;
}

/** The boxes the view shows, in page order: every box but the parked ones. */
export function shownBoxes(layout: DocumentLayout): PageBox[] {
  return layout.boxes.filter((box) => box.parked !== true);
}

/** What `boxes` cover between them, in the page space of `box`. */
export function roomAround(boxes: readonly PageBox[], box: PageBox): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x - box.x);
    minY = Math.min(minY, b.y - box.y);
    maxX = Math.max(maxX, b.x - box.x + b.width);
    maxY = Math.max(maxY, b.y - box.y + b.height);
  }
  return { minX, minY, maxX, maxY };
}

export interface DocumentLayout {
  boxes: PageBox[];
  /** Total layout-space width, including {@link PAGE_MARGIN_X} either side. */
  width: number;
  /** Total layout-space height, including {@link PAGE_MARGIN_Y} top and bottom. */
  height: number;
  direction: ScrollDirection;
  /**
   * The width the view fits to the pane: the whole column when pages run
   * down, one page and its side margins when they run across.
   */
  fitWidth: number;
  /** Laid out joined ({@link LayoutOptions.joined}): ink may run on over a join. */
  joined?: boolean;
  /** Laid out in rows of two (`page-pairs.ts`), and how they pair up. */
  pairs?: Pairing;
}

export interface LayoutOptions {
  gap?: number;
  /** "Join pages": {@link JOINED_PAGE_GAP} between pages, whatever `gap` says. */
  joined?: boolean;
  marginX?: number;
  marginY?: number;
  direction?: ScrollDirection;
  /** Pages down in rows of two (`page-pairs.ts`); not with `joined`, nor across. */
  pairs?: Pairing | null;
}

/** A single page's box, used when laying out a document with no pages at all. */
function fallbackBox(geometry: PageGeometry, marginX: number, marginY: number): PageBox {
  return {
    index: 0,
    id: "",
    x: marginX,
    y: marginY,
    width: geometry.width,
    height: geometry.height,
  };
}

/**
 * Stack pages vertically, centred on the widest one — or with
 * `direction: "horizontal"`, side by side, centred on the tallest. Pure
 * function of the document: the same document lays out identically on every
 * device.
 */
export function layoutPages(pages: readonly Page[], options: LayoutOptions = {}): DocumentLayout {
  const gap = options.joined ? JOINED_PAGE_GAP : (options.gap ?? PAGE_GAP);
  const marginX = options.marginX;
  const marginY = options.marginY ?? PAGE_MARGIN_Y;
  const direction = options.direction ?? "vertical";

  if (pages.length === 0) {
    const side = marginX ?? PAGE_MARGIN_X;
    const box = fallbackBox({ width: 0, height: 0 }, side, marginY);
    return {
      boxes: [],
      width: side * 2,
      height: marginY * 2 + box.height,
      direction,
      fitWidth: side * 2,
    };
  }

  let contentWidth = 0;
  for (const page of pages) contentWidth = Math.max(contentWidth, page.geometry.width);
  const side = marginX ?? Math.max(PAGE_MARGIN_X, contentWidth * PAGE_MARGIN_X_RATIO);
  if (direction === "horizontal") {
    const row = layoutRow(pages, gap, side, marginY, contentWidth);
    return options.joined ? { ...row, joined: true } : row;
  }
  if (options.pairs && options.joined !== true && pages.length > 1) {
    // Two pages share the pane's width: the desk beside them is as narrow as it gets.
    return layoutPairs(pages, options.pairs, { gap, side: marginX ?? PAGE_MARGIN_X, marginY });
  }

  const boxes: PageBox[] = [];
  let y = marginY;
  for (let index = 0; index < pages.length; index++) {
    const page = pages[index];
    const { width, height } = page.geometry;
    boxes.push({
      index,
      id: page.id,
      x: side + (contentWidth - width) / 2,
      y,
      width,
      height,
    });
    y += height + gap;
  }

  return {
    boxes,
    width: contentWidth + side * 2,
    height: y - gap + marginY,
    direction,
    fitWidth: contentWidth + side * 2,
    ...(options.joined ? { joined: true } : {}),
  };
}

/** Pages side by side, each centred on the tallest, the same margins as a column. */
function layoutRow(
  pages: readonly Page[],
  gap: number,
  side: number,
  marginY: number,
  widest: number,
): DocumentLayout {
  let tallest = 0;
  for (const page of pages) tallest = Math.max(tallest, page.geometry.height);
  const boxes: PageBox[] = [];
  let x = side;
  for (let index = 0; index < pages.length; index++) {
    const page = pages[index];
    const { width, height } = page.geometry;
    boxes.push({ index, id: page.id, x, y: marginY + (tallest - height) / 2, width, height });
    x += width + gap;
  }
  return {
    boxes,
    width: x - gap + side,
    height: tallest + marginY * 2,
    direction: "horizontal",
    fitWidth: widest + side * 2,
  };
}

/** Scale that fits `layout.width` into `availableCssWidth`. Never below a hair above 0. */
export function fitScale(layoutWidth: number, availableCssWidth: number): number {
  if (!(layoutWidth > 0) || !(availableCssWidth > 0)) return 1;
  return availableCssWidth / layoutWidth;
}

/** The boxes whose vertical extent overlaps `[top, bottom]` in layout space. */
export function visibleBoxes(layout: DocumentLayout, top: number, bottom: number): PageBox[] {
  return layout.boxes.filter((b) => b.y + b.height >= top && b.y <= bottom);
}

/** The box containing the layout-space point, or `null` (gap / margin / miss). */
export function boxAtPoint(layout: DocumentLayout, x: number, y: number): PageBox | null {
  for (const b of layout.boxes) {
    if (x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height) return b;
  }
  return null;
}

/** Layout-space point -> page-local point, for the given page. */
export function toPageSpace(box: PageBox, x: number, y: number): { x: number; y: number } {
  return { x: x - box.x, y: y - box.y };
}

/** Page-local point -> layout-space point. */
export function toLayoutSpace(box: PageBox, x: number, y: number): { x: number; y: number } {
  return { x: x + box.x, y: y + box.y };
}

/**
 * How far ink strays past the edge of a `width x height` page, in page px:
 * 0 when every point of the flat `[x, y, p, …]` list lies on the page. Ink
 * out there is kept but never drawn — every paint clips to the sheet.
 * Non-finite coordinates are skipped, and a ragged tail is ignored.
 */
export function inkBeyondPage(pts: readonly number[], width: number, height: number): number {
  let beyond = 0;
  const usable = pts.length - (pts.length % POINT_STRIDE);
  for (let i = 0; i < usable; i += POINT_STRIDE) {
    const x = pts[i];
    const y = pts[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    beyond = Math.max(beyond, -x, x - width, -y, y - height);
  }
  return beyond;
}

/**
 * Which page the reader is "on", for the "3 of 18" indicator: the page covering
 * the most of the visible band, biased to the first page when nothing overlaps
 * (scrolled into a gap above page one).
 */
export function currentPageIndex(layout: DocumentLayout, top: number, bottom: number): number {
  const boxes = shownBoxes(layout);
  if (boxes.length === 0) return 0;
  let best = boxes[0].index;
  // -Infinity, not -1: past the last page every cover is negative, and a -1
  // seed meant nothing ever beat it, so the indicator snapped back to "1 of n"
  // on overscroll. The first-page bias above page one is preserved because
  // ties keep the earliest box.
  let bestCover = -Infinity;
  for (const b of boxes) {
    const cover = Math.min(bottom, b.y + b.height) - Math.max(top, b.y);
    if (cover > bestCover) {
      bestCover = cover;
      best = b.index;
    }
  }
  return best;
}

/**
 * The page a row of pages is showing: the one covering most of the visible
 * horizontal band `[left, right]` (layout px). Ties keep the earliest page.
 */
export function currentPageIndexInRow(layout: DocumentLayout, left: number, right: number): number {
  const boxes = shownBoxes(layout);
  if (boxes.length === 0) return 0;
  let best = boxes[0].index;
  let bestCover = -Infinity;
  for (const b of boxes) {
    const cover = Math.min(right, b.x + b.width) - Math.max(left, b.x);
    if (cover > bestCover) {
      bestCover = cover;
      best = b.index;
    }
  }
  return best;
}

/**
 * The scroll x (screen px, as the scroller counts it) that centres page
 * `index` in a pane `paneWidth` wide, at `scale` screen px per layout px.
 * May be negative: the first page centred sits right of the content's left
 * edge, which is what {@link rowScrollInsets} makes room for.
 */
export function rowScrollXForPage(
  layout: DocumentLayout,
  index: number,
  scale: number,
  paneWidth: number,
): number {
  const box = layout.boxes[Math.max(0, Math.min(layout.boxes.length - 1, index))];
  if (!box) return 0;
  return (box.x + box.width / 2) * scale - paneWidth / 2;
}

/**
 * The scroll y that centres page `index` of a row in a pane `paneHeight`
 * tall, or puts its top (less the layout's margin) at the pane's top when it
 * is much taller than the pane. Never above the row's own top.
 */
export function rowScrollYForPage(
  layout: DocumentLayout,
  index: number,
  scale: number,
  paneHeight: number,
): number {
  const box = layout.boxes[Math.max(0, Math.min(layout.boxes.length - 1, index))];
  if (!box || !(scale > 0)) return 0;
  // A page a little taller (a row zoomed a hair past its floor) stays centred too.
  const y =
    box.height * scale <= paneHeight * 1.15
      ? (box.y + box.height / 2) * scale - paneHeight / 2
      : (box.y - PAGE_MARGIN_Y) * scale;
  return Math.max(0, y);
}

/**
 * The scroll range in y of a row turning pages: from the lowest to the
 * highest {@link rowScrollYForPage} of its pages, so every page can rest at
 * its own and nothing scrolls up or down beyond. One value when every page
 * has the same height.
 */
export function rowRestRangeY(
  layout: DocumentLayout,
  scale: number,
  paneHeight: number,
): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const box of shownBoxes(layout)) {
    const y = rowScrollYForPage(layout, box.index, scale, paneHeight);
    min = Math.min(min, y);
    max = Math.max(max, y);
  }
  return min <= max ? { min, max } : { min: 0, max: 0 };
}

/**
 * Extra scroll room before the first page and after the last, screen px, so
 * that either can sit centred in the pane (as GoodNotes shows every page of a
 * horizontal notebook). Zero once a page is wider than the pane.
 */
export function rowScrollInsets(
  layout: DocumentLayout,
  scale: number,
  paneWidth: number,
): { lead: number; trail: number } {
  const shown = shownBoxes(layout);
  const n = shown.length;
  if (n === 0) return { lead: 0, trail: 0 };
  const first = rowScrollXForPage(layout, shown[0].index, scale, paneWidth);
  const last = rowScrollXForPage(layout, shown[n - 1].index, scale, paneWidth);
  const maxX = layout.width * scale - paneWidth;
  return { lead: Math.max(0, -first), trail: Math.max(0, last - maxX) };
}

/**
 * The gap between pages in a row (layout px) that gives every page a slot as
 * wide as the pane at `floorScale` (screen px per layout px at the zoom
 * floor): with any page centred, its neighbours sit just off screen, so only
 * the page being read shows until a swipe slides the next one in — as
 * GoodNotes shows a horizontal notebook (Joost, 2026-09-22). Never less than
 * {@link PAGE_GAP}. Derived from the pane, like every scale: nothing here is
 * stored, so a pane of another width lays the same pages out afresh.
 */
export function rowSlotGap(pages: readonly Page[], paneWidth: number, floorScale: number): number {
  if (pages.length === 0 || !(paneWidth > 0) || !(floorScale > 0)) return PAGE_GAP;
  let narrowest = Infinity;
  for (const page of pages) narrowest = Math.min(narrowest, page.geometry.width);
  // A neighbour's near edge is `width / 2 + gap` from the centred page's
  // centre; it must be past the pane's edge, `paneWidth / 2` screen px away,
  // with a margin so not even its shadow shows. The narrowest page needs most.
  const needed = paneWidth / (2 * floorScale) - narrowest / 2 + PAGE_GAP;
  return Math.max(PAGE_GAP, Math.ceil(needed));
}

/** Screen px between neighbouring pages of a row zoomed well in, as Goodnotes' thin strip. */
export const ROW_ZOOMED_GAP_PX = 20;

/**
 * The multiple of the zoom floor below which a row keeps its slot gap, so
 * no neighbouring page shows. Measured from Goodnotes (Joost's recording,
 * 2026-10-21): only empty desk beside the page up to about 1.7x the fit.
 */
export const ROW_GAP_OPEN_ZOOM = 1.7;

/**
 * The multiple of the zoom floor at which a row's gap has closed to
 * {@link ROW_ZOOMED_GAP_PX}. From {@link ROW_GAP_OPEN_ZOOM} to here the
 * neighbour slides in, and on zooming out it is gone as quickly: Goodnotes
 * does both within about 0.3x of zoom.
 */
export const ROW_GAP_CLOSED_ZOOM = 2;

/**
 * The gap (layout px) between a row's pages at `zoom`. From the floor up to
 * {@link ROW_GAP_OPEN_ZOOM} it is the slot gap that keeps the neighbours
 * just off screen (`rowSlotGap`). Zoomed further in, a slot gap
 * would grow with the zoom and push the next page a screen or more away;
 * instead the gap closes to a constant {@link ROW_ZOOMED_GAP_PX} on screen,
 * so the neighbouring page shows beside the one being read (FineNotes#34).
 * `scale` is screen px per layout px at `zoom`.
 */
export function rowGapAtZoom(slotGap: number, zoom: number, floor: number, scale: number): number {
  if (!(floor > 0) || !(scale > 0) || !Number.isFinite(zoom)) return slotGap;
  const closed = ROW_ZOOMED_GAP_PX / scale;
  // A slot narrower than the closed gap (a pane no wider than its page) has nothing to close.
  if (closed >= slotGap) return slotGap;
  const ratio = zoom / floor;
  if (ratio <= ROW_GAP_OPEN_ZOOM) return slotGap;
  if (ratio >= ROW_GAP_CLOSED_ZOOM) return closed;
  const t = (ratio - ROW_GAP_OPEN_ZOOM) / (ROW_GAP_CLOSED_ZOOM - ROW_GAP_OPEN_ZOOM);
  const eased = t * t * (3 - 2 * t);
  return slotGap + (closed - slotGap) * eased;
}

/**
 * Up to this multiple of the zoom floor, a swipe across a row of pages turns
 * the page; zoomed in further, a swipe moves around the page being read and
 * never onto its neighbour. A little above the floor, so a pinch that lands a
 * hair past it does not lose page turning.
 */
export const ROW_PAGING_ZOOM = 1.1;

/**
 * Screen px a zoomed-in page must be pulled past its edge (the
 * rubber-banded stretch: about 230 px of finger on an iPad) for letting go
 * to turn to the page beside it, as Goodnotes does (Joost's recording,
 * 2026-10-21). Less, and it springs back.
 */
export const ROW_EDGE_TURN_PX = 110;

/**
 * On letting go of a zoomed-in row held to its page: -1 to turn back, 1 to
 * turn on, 0 to spring back. `x` is the scroll position, stretched past the
 * page's range `minX`..`maxX` by the finger.
 */
export function rowEdgeTurn(x: number, minX: number, maxX: number): -1 | 0 | 1 {
  if (x - maxX >= ROW_EDGE_TURN_PX) return 1;
  if (minX - x >= ROW_EDGE_TURN_PX) return -1;
  return 0;
}

/**
 * Finger px of a plainly sideways swipe that turns a page held still ("Lock
 * fit to width"): the page does not follow the finger, so there is no stretch
 * to measure and nothing to pull far.
 */
export const ROW_HELD_TURN_PX = 80;

/**
 * On letting go of a swipe over a row's page held still: -1 to turn back, 1
 * to turn on, 0 to stay. `dx` and `dy` are the finger's travel in the
 * scroller's sense (positive `dx`: the finger went left, towards later pages).
 */
export function rowHeldTurn(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < ROW_HELD_TURN_PX || Math.abs(dx) < 2 * Math.abs(dy)) return 0;
  return dx > 0 ? 1 : -1;
}

/** Whether a row of pages turns pages at `zoom`, given the zoom floor. */
export function rowTurnsPages(zoom: number, floor: number): boolean {
  return zoom <= floor * ROW_PAGING_ZOOM;
}

/**
 * Screen px of desk a zoomed-in page may rest past its edge: none, as in
 * Goodnotes (Joost's recording, 2026-11-03). A pull past the edge stretches
 * the row and springs back flush; no strip of desk stays beside the page.
 */
export const ROW_PAGE_EDGE_PX = 0;

/**
 * The scroll x range (screen px) that keeps a zoomed-in row on page `index`:
 * its left edge can come to the pane's left, its right edge to the pane's
 * right, each with {@link ROW_PAGE_EDGE_PX} of desk, and no further. A page
 * narrower than the pane stays centred.
 */
export function rowPageScrollRange(
  layout: DocumentLayout,
  index: number,
  scale: number,
  paneWidth: number,
): { min: number; max: number } {
  const box = layout.boxes[Math.max(0, Math.min(layout.boxes.length - 1, index))];
  if (!box) return { min: 0, max: 0 };
  const min = box.x * scale - ROW_PAGE_EDGE_PX;
  const max = (box.x + box.width) * scale - paneWidth + ROW_PAGE_EDGE_PX;
  if (max < min) {
    const centred = rowScrollXForPage(layout, index, scale, paneWidth);
    return { min: centred, max: centred };
  }
  return { min, max };
}

/**
 * The scroll y range (screen px) of a zoomed-in row held to page `index`,
 * the up-and-down twin of {@link rowPageScrollRange}: never more desk above
 * or below the page than shows beside it. Filled to the pane's width, its
 * top and foot stop on the pane's edges (FineNotes#449). A row's pages are
 * centred on its tallest, so the row's own top lies well above a shorter
 * page; held to the row's range instead, a page half as tall as the
 * tallest showed a third of the screen of grey above it. A page shorter
 * than the pane stays centred.
 */
export function rowPageScrollRangeY(
  layout: DocumentLayout,
  index: number,
  scale: number,
  paneWidth: number,
  paneHeight: number,
): { min: number; max: number } {
  const box = layout.boxes[Math.max(0, Math.min(layout.boxes.length - 1, index))];
  if (!box || !(scale > 0) || !(paneHeight > 0)) return { min: 0, max: 0 };
  const top = box.y * scale;
  const foot = (box.y + box.height) * scale;
  const side = Math.max(0, (paneWidth - box.width * scale) / 2);
  const min = top - Math.min(top, side);
  const max = foot + Math.min(Math.max(0, layout.height * scale - foot), side) - paneHeight;
  if (max >= min) return { min, max };
  const centred = (top + foot) / 2 - paneHeight / 2;
  return { min: centred, max: centred };
}

/**
 * Where a zoomed-in row held to page `index` comes to rest from `at`: moved
 * into the page's x range ({@link rowPageScrollRange}) and its y range
 * ({@link rowPageScrollRangeY}); with `freeY` ("Free page edges") y stays.
 */
export function heldPageRest(
  layout: DocumentLayout,
  index: number,
  view: { scale: number; width: number; height: number },
  at: { x: number; y: number },
  freeY: boolean,
): { x: number; y: number } {
  const { scale, width, height } = view;
  const into = (v: number, r: { min: number; max: number }): number =>
    Math.min(r.max, Math.max(r.min, v));
  const x = into(at.x, rowPageScrollRange(layout, index, scale, width));
  if (freeY) return { x, y: at.y };
  return { x, y: into(at.y, rowPageScrollRangeY(layout, index, scale, width, height)) };
}

/**
 * The scroll y that shows page `to` of a row as far down as `y` shows page
 * `from`: pages of another height sit higher or lower in the row.
 */
export function rowTurnY(
  layout: DocumentLayout,
  from: number,
  to: number,
  scale: number,
  y: number,
): number {
  const a = layout.boxes[from];
  const b = layout.boxes[to];
  return a && b ? y + (b.y - a.y) * scale : y;
}

/** Whether a scroll range leaves no room to scroll up or down (under a px). */
export function noRoomY(bounds: { minY: number; maxY: number }): boolean {
  return bounds.maxY - bounds.minY <= 1;
}

/**
 * The scroll x range (screen px, as the scroller counts it) of pages that
 * run down, at `scale` screen px per layout px in a pane `paneWidth` wide.
 * While the widest page fits the pane (at fit-to-width, after the double tap
 * that fills the width with the page, or anywhere below), the column is held
 * centred: `min` equals `max`, and a sideways pull only stretches and springs
 * back, as Goodnotes holds a page to the window (discussion #43). Wider, it
 * pans from the pages' left edge to their right edge, never onto the desk
 * beside them (the layout's side margins). Half a px of rounding still fits.
 */
export function columnScrollRangeX(
  layout: DocumentLayout,
  scale: number,
  paneWidth: number,
): { min: number; max: number } {
  let left = Infinity;
  let right = -Infinity;
  for (const box of shownBoxes(layout)) {
    left = Math.min(left, box.x);
    right = Math.max(right, box.x + box.width);
  }
  if (!(right > left)) {
    left = 0;
    right = layout.width;
  }
  const span = (right - left) * scale;
  if (span <= paneWidth + 0.5) {
    const centred = ((left + right) / 2) * scale - paneWidth / 2;
    return { min: centred, max: centred };
  }
  return { min: left * scale, max: right * scale - paneWidth };
}

/**
 * The vertical scroll range of a column (pages down) at `scale`, in scroll
 * px (screen = -position + layout * scale), when the desk above the first
 * page and below the last must shrink: never more of it shows there than
 * shows beside the pages. Zoomed in until the pages fill the pane's width (a
 * double tap's fill), none does, so the first page's top and the last
 * page's foot stop on the pane's edges, as in Goodnotes (discussion #43:
 * "I can still see the top grey"). Zoomed out to the whole page, the desk
 * beside it is wider than {@link PAGE_MARGIN_Y}, so the margins stay and
 * this is undefined: the range is the content's, as it always was. The gap
 * between pages is left alone ("Join pages" closes it).
 *
 * Pages shorter than the pane once trimmed rest as far towards centred as
 * the margin is trimmed: top-aligned with the whole margin, as before,
 * centred with none, where a double tap's fill centres a short page.
 */
export function columnScrollRangeY(
  layout: DocumentLayout,
  scale: number,
  paneWidth: number,
  paneHeight: number,
): { min: number; max: number } | undefined {
  // A board among the pages is parked far away (`layoutNotebook`): only the pages count.
  const boxes = shownBoxes(layout);
  if (boxes.length === 0 || !(scale > 0) || !(paneWidth > 0) || !(paneHeight > 0)) {
    return undefined;
  }
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const box of boxes) {
    left = Math.min(left, box.x);
    right = Math.max(right, box.x + box.width);
    top = Math.min(top, box.y);
    bottom = Math.max(bottom, box.y + box.height);
  }
  const marginTop = top * scale;
  const marginBottom = Math.max(0, layout.height - bottom) * scale;
  const side = Math.max(0, (paneWidth - (right - left) * scale) / 2);
  const above = Math.min(marginTop, side);
  const below = Math.min(marginBottom, side);
  if (above >= marginTop - 0.5 && below >= marginBottom - 0.5) return undefined;
  const min = marginTop - above;
  const max = bottom * scale + below - paneHeight;
  if (max >= min) return { min, max };
  const trimmed = marginTop > 0 ? 1 - above / marginTop : 1;
  const centred = ((top + bottom) / 2) * scale - paneHeight / 2;
  const rest = min + (centred - min) * trimmed;
  return { min: rest, max: rest };
}

/** A release faster than this (px/ms) turns the page even if it moved less than half. */
export const PAGE_FLICK_SPEED = 0.3;

/**
 * Where a horizontal swipe settles: the page whose centred position is
 * nearest the release position, or — for a flick — the next page in the
 * direction of travel. Never more than one page from `fromIndex` (the page
 * the swipe started on), as paging on iOS works. `velocity` is the
 * scroller's, px/ms: positive means the content moves left, towards later
 * pages.
 */
export function pageSnapIndex(
  layout: DocumentLayout,
  position: number,
  velocity: number,
  fromIndex: number,
  scale: number,
  paneWidth: number,
): number {
  // Positions among the pages shown: a parked board is stepped over.
  const shown = shownBoxes(layout);
  const n = shown.length;
  if (n === 0) return 0;
  let from = shown.findIndex((box) => box.index >= fromIndex);
  if (from < 0) from = n - 1;
  let target = from;
  if (Math.abs(velocity) >= PAGE_FLICK_SPEED) {
    target = from + (velocity > 0 ? 1 : -1);
  } else {
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.abs(rowScrollXForPage(layout, shown[i].index, scale, paneWidth) - position);
      if (d < bestDist) {
        bestDist = d;
        target = i;
      }
    }
  }
  const oneAway = Math.max(from - 1, Math.min(from + 1, target));
  return shown[Math.max(0, Math.min(n - 1, oneAway))].index;
}

/** How far past the last page (screen px) a pull must stretch to add a page. */
export const PULL_ADD_PAGE_PX = 110;

/**
 * The same with pages running across: a longer, deliberate pull (about
 * 340 px of finger on an iPad), so a pan or a pinch near the last page's
 * edge never adds one (Joost, 2026-10-21: "do not make it that sensitive").
 */
export const ROW_PULL_ADD_PX = 150;

/** A pull must run along the pages at least this many times as far as across them. */
export const PULL_ADD_STRAIGHTNESS = 2;

/** What a finger gesture has done, for {@link pullAddAllowed}. */
export interface PullGesture {
  /** A second finger came down at some point: a pinch, never a pull. */
  pinched: boolean;
  /** Screen px the gesture has moved, along the pages and across them. */
  along: number;
  across: number;
}

/**
 * Whether a finger gesture may pull a new page in at all (show the ring,
 * add a page on release), as Goodnotes allows it, at any zoom: one finger
 * dragged deliberately along the pages, never a pinch (a pinch on the last
 * page stretches it too, and read as a pull).
 */
export function pullAddAllowed(g: PullGesture): boolean {
  if (g.pinched) return false;
  return Math.abs(g.along) >= PULL_ADD_STRAIGHTNESS * Math.abs(g.across);
}

/**
 * Progress of "pull past the end to add a page", 0..1, from how far the
 * content is stretched past its end (screen px; positive past the end).
 * 1 means letting go adds the page.
 */
export function pullAddProgress(overscroll: number, threshold = PULL_ADD_PAGE_PX): number {
  if (!(overscroll > 0) || !(threshold > 0)) return 0;
  return Math.min(1, overscroll / threshold);
}

/**
 * Wheel px (a mouse notch is about 100) a wheel or touchpad must keep
 * scrolling past the last page to add one: four notches, so a scroll that
 * merely reaches the end never does (FineNotes#111).
 */
export const WHEEL_PULL_ADD_PX = 400;

/** A wheel quiet this long has let go: a full pull adds its page, any pull starts over. */
export const WHEEL_PULL_PAUSE_MS = 250;

/** One wheel event counts at most this far, so a single big jump is never a pull. */
export const WHEEL_PULL_STEP_MAX_PX = 100;

/**
 * A wheel or touchpad pull past the last page (`wheelPullStep`): how far it
 * has pulled, when its last event came, and whether this burst of events may
 * pull at all.
 */
export interface WheelPull {
  total: number;
  lastT: number;
  armed: boolean;
}

export const WHEEL_PULL_REST: WheelPull = { total: 0, lastT: -Infinity, armed: false };

/** One wheel event, for {@link wheelPullStep}. */
export interface WheelPullEvent {
  t: number;
  /** Wheel px along the pages (positive towards the end) and across them. */
  along: number;
  across: number;
  /** The view already sat at the last page's end before this event. */
  atEnd: boolean;
}

/**
 * Fold one wheel event into a pull past the last page, the wheel's version
 * of the finger's pull (`pullAddAllowed`). Only a burst of events that began
 * at the end counts: a flick or a touchpad's momentum that runs into the end
 * started away from it, so it adds nothing however long it coasts on. Any
 * event that scrolls back, leaves the end, or runs across the pages ends the
 * pull for the rest of its burst; a pause starts a new burst.
 */
export function wheelPullStep(pull: WheelPull, e: WheelPullEvent): WheelPull {
  const fresh = e.t - pull.lastT >= WHEEL_PULL_PAUSE_MS;
  const armed = fresh ? e.atEnd : pull.armed;
  if (e.along === 0 && e.across === 0) return { ...pull, armed, lastT: e.t };
  const straight = Math.abs(e.along) >= PULL_ADD_STRAIGHTNESS * Math.abs(e.across);
  if (!armed || !e.atEnd || e.along < 0 || !straight) {
    return { total: 0, lastT: e.t, armed: false };
  }
  return {
    total: pull.total + Math.min(e.along, WHEEL_PULL_STEP_MAX_PX),
    lastT: e.t,
    armed: true,
  };
}

/** How far a wheel pull is to adding a page, 0..1; 1 means the pause adds it. */
export function wheelPullProgress(pull: WheelPull): number {
  return pull.armed ? pullAddProgress(pull.total, WHEEL_PULL_ADD_PX) : 0;
}

/** Layout-space y that puts page `index`'s top edge at the top of the viewport. */
export function scrollTopForPage(layout: DocumentLayout, index: number): number {
  const box = layout.boxes[Math.max(0, Math.min(layout.boxes.length - 1, index))];
  if (!box) return 0;
  return Math.max(0, box.y - PAGE_MARGIN_Y);
}

// --- Endless boards (FineNotes#46) ----------------------------------------------

/**
 * An endless board's layout: its one page at the origin, layout px equal to
 * page px, with no desk around it. A board has no width to fit; the view's
 * scale comes from the writing size (`WRITING_SCALE`) and the zoom.
 */
export function layoutBoard(page: Page): DocumentLayout {
  return layoutBoards([page], 0);
}

/**
 * Where a board file's other boards wait (discussion #160), layout px: below
 * the board being shown, further than the largest board reaches (60 blocks,
 * 67 200 px) and its rubber band, so no view, band or hit test finds them.
 */
export const BOARD_PARKED_Y = 1e7;

/**
 * A board file's layout (discussion #160): board `current` at the origin as
 * {@link layoutBoard} lays a lone board out, and every other board parked
 * below {@link BOARD_PARKED_Y}, one after another, so each page keeps its
 * box at its own index (`boxes[i]` is `pages[i]`, as every caller expects)
 * without ever showing. The layout's size is the current board's.
 */
export function layoutBoards(pages: readonly Page[], current: number): DocumentLayout {
  const at = Math.max(0, Math.min(pages.length - 1, Math.trunc(current) || 0));
  const shown = pages[at];
  const width = shown?.geometry.width ?? 0;
  const height = shown?.geometry.height ?? 0;
  const park = parker();
  const boxes = pages.map((page, index): PageBox => {
    const { width: w, height: h } = page.geometry;
    if (index === at) return { index, id: page.id, x: 0, y: 0, width: w, height: h };
    return park(page, index);
  });
  return { boxes, width, height, direction: "vertical", fitWidth: width };
}

/** Parks boxes one after another below {@link BOARD_PARKED_Y}, and far right of every page. */
function parker(): (page: Page, index: number) => PageBox {
  let y = BOARD_PARKED_Y;
  return (page, index) => {
    const { width, height } = page.geometry;
    const box: PageBox = { index, id: page.id, x: BOARD_PARKED_Y, y, width, height, parked: true };
    y += height + PAGE_GAP;
    return box;
  };
}

/**
 * A notebook's pages laid out as {@link layoutPages} does, with any board
 * among them (`Page.board`, discussion #160) left out of the column or row
 * and parked, its box still at its index. A notebook of boards only lays out
 * its first board ({@link layoutBoards}); the view shows a board on its own.
 */
export function layoutNotebook(
  pages: readonly Page[],
  options: LayoutOptions = {},
): DocumentLayout {
  if (!pages.some((page) => page.board === true)) return layoutPages(pages, options);
  const column = pages.filter((page) => page.board !== true);
  if (column.length === 0) return layoutBoards(pages, 0);
  const laid = layoutPages(column, options);
  const place = new Map(column.map((page, i) => [page, laid.boxes[i]]));
  const park = parker();
  const boxes = pages.map((page, index): PageBox => {
    const box = place.get(page);
    return box ? { ...box, index } : park(page, index);
  });
  return { ...laid, boxes };
}

/** The middle of what is drawn on a board, or of the page when nothing is, page px. */
export function boardCentre(
  geometry: PageGeometry,
  drawn: Bounds | null,
): { x: number; y: number } {
  if (!drawn) return { x: geometry.width / 2, y: geometry.height / 2 };
  return { x: (drawn.minX + drawn.maxX) / 2, y: (drawn.minY + drawn.maxY) / 2 };
}

/**
 * The scroll range of a board, screen px as the scroller counts them (`x`
 * and `y` are the view's top-left corner times `scale`): free in both
 * directions until a screen of empty paper lies past the drawing, where the
 * rubber band starts — and never off the paper, which grows ahead of the
 * drawing (`model/board.ts`). With nothing drawn, a screen around the
 * page's middle. A page smaller than the pane sits centred in it.
 */
export function boardScrollRange(
  geometry: PageGeometry,
  drawn: Bounds | null,
  scale: number,
  paneWidth: number,
  paneHeight: number,
): { minX: number; maxX: number; minY: number; maxY: number } {
  const s = scale > 0 && Number.isFinite(scale) ? scale : 1;
  const centre = boardCentre(geometry, drawn);
  const axis = (lo: number, hi: number, length: number, pane: number): [number, number] => {
    const screen = pane / s;
    if (length <= screen) {
      const centred = ((length - screen) / 2) * s;
      return [centred, centred];
    }
    const min = Math.max(0, lo - screen);
    const max = Math.min(length - screen, hi);
    // Ink off the paper on both sides of the view (it never is once the
    // board has grown): anywhere on the paper.
    return max < min ? [0, (length - screen) * s] : [min * s, max * s];
  };
  const [minX, maxX] = axis(
    drawn?.minX ?? centre.x,
    drawn?.maxX ?? centre.x,
    geometry.width,
    paneWidth,
  );
  const [minY, maxY] = axis(
    drawn?.minY ?? centre.y,
    drawn?.maxY ?? centre.y,
    geometry.height,
    paneHeight,
  );
  return { minX, maxX, minY, maxY };
}

/**
 * The scroll position (screen px) that puts the page point `at` in the
 * middle of the pane: where a board opens (the middle of its drawing) and
 * where a fit of the whole drawing lands.
 */
export function boardScrollToCentre(
  at: { x: number; y: number },
  scale: number,
  paneWidth: number,
  paneHeight: number,
): { x: number; y: number } {
  return { x: at.x * scale - paneWidth / 2, y: at.y * scale - paneHeight / 2 };
}

/**
 * The page-local y (layout px) at the middle of the pane, clamped to the page
 * `[0, boxHeight]`, so re-fitting the view (such as changing a page's margins,
 * even on the last page) keeps that page centred instead of drifting onto a
 * neighbouring page.
 */
export function readingAnchorY(
  scrollY: number,
  paneHeight: number,
  scale: number,
  boxY: number,
  boxHeight: number,
): number {
  const mid = (scrollY + paneHeight / 2) / scale - boxY;
  return Math.min(boxHeight, Math.max(0, mid));
}

/** The scroll y (screen px) that puts `anchorY` on a page at `boxY` back in the middle of the pane. */
export function scrollForReadingAnchor(
  boxY: number,
  anchorY: number,
  scale: number,
  paneHeight: number,
): number {
  return (boxY + anchorY) * scale - paneHeight / 2;
}

/** The index of the row box nearest layout x `x` (inside one, or the closer edge). */
export function nearestRowBox(boxes: readonly PageBox[], x: number): number {
  let best = -1;
  let bestAway = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (box.parked) continue;
    const away = x < box.x ? box.x - x : x > box.x + box.width ? x - box.x - box.width : 0;
    if (away < bestAway) {
      bestAway = away;
      best = i;
    }
  }
  return best;
}
