/**
 * The arrange editor's geometry (`view/arrange-modal.ts`): where the page
 * lies on the sheet in the preview, which corner a finger is on, and how a
 * drag, a corner pull, a pinch or a key changes a {@link PageArrangement}.
 * Interaction adapted from PR #410 by koltensaccount.
 *
 * Everything is in **paper px**: the sheet at the arrangement's paper size
 * (`sizeGeometry`), the page a rectangle on it. The view scales paper px to
 * CSS px. PURE: no DOM.
 */

import type { ArrangeGuide, PageArrangement } from "./page-arrange";
import {
  ARRANGE_WIDTH_MAX,
  ARRANGE_WIDTH_MIN,
  DEFAULT_ARRANGEMENT,
  arrangedMargin,
  clampArrangement,
} from "./page-arrange";
import { sizeGeometry } from "./templates";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The sheet and the page on it, paper px. */
export interface ArrangeView {
  paper: { width: number; height: number };
  /** Paper px per page px. */
  k: number;
  /** The page's rectangle, as the margins that will be made place it. */
  rect: Box;
}

export type Handle = "nw" | "ne" | "sw" | "se";
export const HANDLES: readonly Handle[] = ["nw", "ne", "sw", "se"];

/** Touch targets are at least this, CSS px. */
export const MIN_HIT_CSS = 44;
/** A pull toward a guide starts this near it, CSS px. */
export const SNAP_CSS = 8;
/** The keys' step: a share of the room left over. */
const NUDGE = 0.02;

/** The page `frame` on the sheet `a` describes. */
export function arrangeView(
  frame: { width: number; height: number },
  a: PageArrangement,
): ArrangeView {
  const c = clampArrangement(a);
  const paper = sizeGeometry(c.size, c.landscape);
  const k = Math.min(
    ((c.widthPercent / 100) * paper.width) / frame.width,
    paper.height / frame.height,
  );
  const m = arrangedMargin(frame, c);
  return {
    paper: { width: paper.width, height: paper.height },
    k,
    rect: { x: m.left * k, y: m.top * k, width: frame.width * k, height: frame.height * k },
  };
}

/** The preview's CSS size for a sheet: as wide as `maxWidth` allows, no taller than `maxHeight`. */
export function previewSize(
  paper: { width: number; height: number },
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  const scale = Math.max(0.01, Math.min(maxWidth / paper.width, maxHeight / paper.height));
  return { width: Math.round(paper.width * scale), height: Math.round(paper.height * scale) };
}

/** Page px that `css` CSS px come to in a preview `cssWidth` wide. */
export function cssToPage(css: number, cssWidth: number, view: ArrangeView): number {
  return css / ((cssWidth / view.paper.width) * view.k);
}

/** The corner of `rect` a point (paper px) is on, within `radius`; the nearest wins. */
export function handleAt(
  rect: Box,
  point: { x: number; y: number },
  radius: number,
): Handle | null {
  let best: { handle: Handle; d: number } | null = null;
  for (const handle of HANDLES) {
    const c = corner(rect, handle);
    const d = Math.hypot(c.x - point.x, c.y - point.y);
    if (d <= radius && (!best || d < best.d)) best = { handle, d };
  }
  return best?.handle ?? null;
}

export function corner(rect: Box, handle: Handle): { x: number; y: number } {
  return {
    x: handle === "nw" || handle === "sw" ? rect.x : rect.x + rect.width,
    y: handle === "nw" || handle === "ne" ? rect.y : rect.y + rect.height,
  };
}

/** Whether a point (paper px) is on the page, its rectangle grown to at least `minSide` each way. */
export function onPage(rect: Box, point: { x: number; y: number }, minSide: number): boolean {
  const padX = Math.max(0, (minSide - rect.width) / 2);
  const padY = Math.max(0, (minSide - rect.height) / 2);
  return (
    point.x >= rect.x - padX &&
    point.x <= rect.x + rect.width + padX &&
    point.y >= rect.y - padY &&
    point.y <= rect.y + rect.height + padY
  );
}

const unit = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * `start` with its page of `widthPaper` (paper px, limited to what fits)
 * placed at (`x`, `y`): the width share and the alignments that make it so.
 */
function place(
  frame: { width: number; height: number },
  start: PageArrangement,
  widthPaper: number,
  x: number,
  y: number,
): PageArrangement {
  const paper = sizeGeometry(start.size, start.landscape);
  const fits = (paper.height / frame.height) * frame.width;
  const wp = Math.min(Math.max(widthPaper, 0), fits, paper.width);
  const widthPercent = Math.min(
    ARRANGE_WIDTH_MAX,
    Math.max(ARRANGE_WIDTH_MIN, (wp / paper.width) * 100),
  );
  const next = clampArrangement({ ...start, widthPercent });
  // Aligned by the page as it will be, not as it was asked for.
  const view = arrangeView(frame, next);
  const roomX = paper.width - view.rect.width;
  const roomY = paper.height - view.rect.height;
  return {
    ...next,
    alignX: roomX > 0.5 ? unit(x / roomX) : next.alignX,
    alignY: roomY > 0.5 ? unit(y / roomY) : next.alignY,
  };
}

/** `start` with the page moved by (`dx`, `dy`) paper px. */
export function moveArrangement(
  frame: { width: number; height: number },
  start: PageArrangement,
  dx: number,
  dy: number,
): PageArrangement {
  const view = arrangeView(frame, start);
  return place(frame, start, view.rect.width, view.rect.x + dx, view.rect.y + dy);
}

/**
 * `start` with the page pulled by one of its corners to `pointer` (paper px):
 * the corner opposite stays where it is, and the width follows the pull along
 * both axes.
 */
export function resizeArrangement(
  frame: { width: number; height: number },
  start: PageArrangement,
  handle: Handle,
  pointer: { x: number; y: number },
): PageArrangement {
  const view = arrangeView(frame, start);
  const west = handle === "nw" || handle === "sw";
  const north = handle === "nw" || handle === "ne";
  const anchorX = west ? view.rect.x + view.rect.width : view.rect.x;
  const anchorY = north ? view.rect.y + view.rect.height : view.rect.y;
  const aspect = frame.width / frame.height;
  const across = Math.abs(pointer.x - anchorX);
  const down = Math.abs(pointer.y - anchorY) * aspect;
  const paper = view.paper;
  const fits = (paper.height / frame.height) * frame.width;
  const width = Math.min((across + down) / 2, fits, paper.width);
  const height = width / aspect;
  return place(
    frame,
    start,
    width,
    Math.max(0, west ? anchorX - width : anchorX),
    Math.max(0, north ? anchorY - height : anchorY),
  );
}

/** `start` with the page scaled by `factor` about the point `centre` (paper px). */
export function scaleArrangement(
  frame: { width: number; height: number },
  start: PageArrangement,
  factor: number,
  centre: { x: number; y: number },
): PageArrangement {
  const view = arrangeView(frame, start);
  const f = Number.isFinite(factor) && factor > 0 ? factor : 1;
  const width = view.rect.width * f;
  const x = centre.x - (centre.x - view.rect.x) * f;
  const y = centre.y - (centre.y - view.rect.y) * f;
  return place(frame, start, width, Math.max(0, x), Math.max(0, y));
}

/** `start` nudged by `steps` along each axis (a key press is one). */
export function nudgeArrangement(
  frame: { width: number; height: number },
  start: PageArrangement,
  stepsX: number,
  stepsY: number,
): PageArrangement {
  const view = arrangeView(frame, start);
  const roomX = view.paper.width - view.rect.width;
  const roomY = view.paper.height - view.rect.height;
  return {
    ...start,
    alignX:
      roomX > 0.5 ? unit(Math.round((start.alignX + stepsX * NUDGE) * 100) / 100) : start.alignX,
    alignY:
      roomY > 0.5 ? unit(Math.round((start.alignY + stepsY * NUDGE) * 100) / 100) : start.alignY,
  };
}

/** Back to where a fresh arrangement puts the page; the size and paper stay. */
export function resetPosition(a: PageArrangement): PageArrangement {
  return { ...a, alignX: DEFAULT_ARRANGEMENT.alignX, alignY: DEFAULT_ARRANGEMENT.alignY };
}

/** The distance between two points: a pinch's measure. */
export function spread(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export interface GuideSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The sheet's middle, drawn dashed. */
  dashed: boolean;
}

/** The lines to draw for the guides that pulled the page, paper px. */
export function guideSegments(
  view: ArrangeView,
  guides: { x?: ArrangeGuide; y?: ArrangeGuide },
): GuideSegment[] {
  const { rect, paper } = view;
  const out: GuideSegment[] = [];
  if (guides.x) {
    const x =
      guides.x === "centre"
        ? rect.x + rect.width / 2
        : guides.x === "end"
          ? rect.x + rect.width
          : rect.x;
    out.push({ x1: x, y1: 0, x2: x, y2: paper.height, dashed: guides.x === "centre" });
  }
  if (guides.y) {
    const y =
      guides.y === "centre"
        ? rect.y + rect.height / 2
        : guides.y === "end"
          ? rect.y + rect.height
          : rect.y;
    out.push({ x1: 0, y1: y, x2: paper.width, y2: y, dashed: guides.y === "centre" });
  }
  return out;
}
