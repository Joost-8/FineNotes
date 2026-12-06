/**
 * The arrange editor's geometry (`view/arrange-modal.ts`): what dragging a
 * sheet edge, a corner of the sheet, the frame, or a corner of the frame does
 * to a {@link Layout}, where each lies in the preview, and what a finger is on.
 *
 * Everything is in **page px** (the page's own units: the sheet is the page's
 * geometry); a {@link PreviewView} turns them into CSS px. The pull itself is
 * `arrange-snap.ts`. PURE: no DOM.
 */

import type { PageArrangement, ScaleRange, Size } from "./page-arrange";
import { placeFrame } from "./page-arrange";
import type { PageMargin } from "./page-margin";
import {
  type ArrangeLimits,
  type Edge,
  type Handle,
  type Layout,
  type SnapGuide,
  anchorOf,
  frameAt,
  marginsOf,
  resizeRange,
  snapFrameMove,
  snapFrameResize,
  snapSheetEdge,
} from "./arrange-snap";

export type { ArrangeLimits, Edge, Handle, Layout, SnapGuide } from "./arrange-snap";
export const HANDLES: readonly Handle[] = ["nw", "ne", "sw", "se"];

/** Touch targets are at least this, CSS px. */
export const MIN_HIT_CSS = 44;
/** A pull toward a guide starts this near it, CSS px. */
export const SNAP_CSS = 8;
/** A sheet edge's pill, CSS px: along the edge and across it. */
export const PILL_LENGTH_CSS = 36;
export const PILL_THICKNESS_CSS = 10;

/** The layout `arrangement` makes of a frame of `content` (its size now) on its sheet. */
export function layoutOf(
  content: Size,
  arrangement: PageArrangement,
  options: {
    resizable: boolean;
    floor?: PageMargin;
    range?: ScaleRange | null;
    minSheet?: Size;
  },
): Layout {
  const placed = placeFrame(content, arrangement, options);
  return { sheet: placed.sheet, frame: placed.frame };
}

/** A layout from the margins on each side of a frame of `size`. */
export function layoutFromMargins(size: Size, margins: PageMargin): Layout {
  return {
    sheet: {
      width: margins.left + size.width + margins.right,
      height: margins.top + size.height + margins.bottom,
    },
    frame: { x: margins.left, y: margins.top, width: size.width, height: size.height },
  };
}

/** What dragging sheet edges made: the layout, and the guide that pulled each edge. */
export interface SheetDrag {
  layout: Layout;
  guides: Partial<Record<Edge, SnapGuide>>;
}

/**
 * `start` with the sheet's `edges` dragged to `pointer` (page px in the sheet
 * as it was when the drag began, its top left the origin). The frame stays
 * where it is; the margins on the dragged sides follow the pointer, stopping
 * at the ink in them and at the largest sheet.
 */
export function dragSheet(
  start: Layout,
  edges: readonly Edge[],
  pointer: { x: number; y: number },
  limits: ArrangeLimits,
  threshold: number,
): SheetDrag {
  const base = marginsOf(start);
  const margins = { ...base };
  const frame = start.frame;
  const guides: Partial<Record<Edge, SnapGuide>> = {};
  let current = start;
  edges.forEach((edge, at) => {
    const asked =
      edge === "left"
        ? base.left - pointer.x
        : edge === "right"
          ? pointer.x - (frame.x + frame.width)
          : edge === "top"
            ? base.top - pointer.y
            : pointer.y - (frame.y + frame.height);
    // The last edge to move reads the sheet as the others left it, so a shape
    // it is pulled to is the shape the sheet ends with.
    const result = snapSheetEdge(current, edge, asked, limits, threshold, at === edges.length - 1);
    margins[edge] = result.margin;
    if (result.guide) guides[edge] = result.guide;
    current = layoutFromMargins(frame, margins);
  });
  return { layout: layoutFromMargins(frame, margins), guides };
}

/** `start` with the frame moved by (`dx`, `dy`), pulled onto the guides; the sheet is unchanged. */
export function moveFrame(
  start: Layout,
  dx: number,
  dy: number,
  limits: ArrangeLimits,
  threshold: number,
): { layout: Layout; guides: { x?: SnapGuide; y?: SnapGuide } } {
  const moved = snapFrameMove(start, start.frame.x + dx, start.frame.y + dy, limits, threshold);
  return {
    layout: { sheet: start.sheet, frame: { ...start.frame, x: moved.x, y: moved.y } },
    guides: moved.guides,
  };
}

/** `start` with the frame in the middle of the sheet's room, or only along `axes`. */
export function centreFrame(
  start: Layout,
  limits: ArrangeLimits,
  axes: { x: boolean; y: boolean } = { x: true, y: true },
): Layout {
  const { sheet, frame } = start;
  const m = (floorStart: number, floorEnd: number, room: number): number =>
    Math.max(floorStart, Math.min(room - floorEnd, room / 2));
  return {
    sheet,
    frame: {
      ...frame,
      x: axes.x ? m(limits.floor.left, limits.floor.right, sheet.width - frame.width) : frame.x,
      y: axes.y ? m(limits.floor.top, limits.floor.bottom, sheet.height - frame.height) : frame.y,
    },
  };
}

/** `start` with the frame nudged by `steps` along each axis (a key press is one), no pull. */
export function nudgeFrame(
  start: Layout,
  stepsX: number,
  stepsY: number,
  limits: ArrangeLimits,
): Layout {
  const { sheet, frame } = start;
  const stepX = Math.max(1, Math.round(sheet.width / 100));
  const stepY = Math.max(1, Math.round(sheet.height / 100));
  const clampTo = (v: number, floorStart: number, floorEnd: number, room: number): number =>
    Math.max(floorStart, Math.min(Math.max(floorStart, room - floorEnd), v));
  return {
    sheet,
    frame: {
      ...frame,
      x: clampTo(
        frame.x + stepsX * stepX,
        limits.floor.left,
        limits.floor.right,
        sheet.width - frame.width,
      ),
      y: clampTo(
        frame.y + stepsY * stepY,
        limits.floor.top,
        limits.floor.bottom,
        sheet.height - frame.height,
      ),
    },
  };
}

/**
 * `start` with the frame pulled by its corner `handle` to `pointer` (page px
 * in the sheet): the corner opposite stays, the aspect is kept, the width
 * follows the pull along both axes. Not smaller than a quarter of the sheet,
 * never past the sheet or the ink beside it. Unchanged where the frame cannot
 * be resized (a paper page's).
 */
export function resizeFrame(
  start: Layout,
  handle: Handle,
  pointer: { x: number; y: number },
  limits: ArrangeLimits,
  threshold: number,
): { layout: Layout; guide?: SnapGuide } {
  if (!limits.resizable || !(start.frame.width > 0) || !(start.frame.height > 0)) {
    return { layout: start };
  }
  const anchor = anchorOf(start.frame, handle);
  const aspect = start.frame.width / start.frame.height;
  const across = Math.abs(pointer.x - anchor.x);
  const down = Math.abs(pointer.y - anchor.y) * aspect;
  const asked = (across + down) / 2;
  const snapped = snapFrameResize(start, handle, asked, limits, threshold);
  const { lo, hi } = resizeRange(start, handle, limits);
  const width = Math.min(hi, Math.max(lo, snapped.width));
  return {
    layout: { sheet: start.sheet, frame: frameAt(start.frame, handle, width) },
    ...(snapped.guide ? { guide: snapped.guide } : {}),
  };
}

// --- The preview ------------------------------------------------------------

/** Where the sheet lies in the preview: CSS px per page px, and the sheet's top left in CSS px. */
export interface PreviewView {
  k: number;
  ox: number;
  oy: number;
}

/** The view that fits `sheet` in a `stage`, centred, leaving `pad` CSS px of room round it. */
export function fitView(sheet: Size, stage: Size, pad: number): PreviewView {
  const k = Math.max(
    0.0001,
    Math.min((stage.width - 2 * pad) / sheet.width, (stage.height - 2 * pad) / sheet.height),
  );
  return {
    k,
    ox: (stage.width - sheet.width * k) / 2,
    oy: (stage.height - sheet.height * k) / 2,
  };
}

/** Page px (in the sheet) of a point in CSS px. */
export function toPage(view: PreviewView, css: { x: number; y: number }): { x: number; y: number } {
  return { x: (css.x - view.ox) / view.k, y: (css.y - view.oy) / view.k };
}

/** CSS px of a point in page px. */
export function toCss(view: PreviewView, page: { x: number; y: number }): { x: number; y: number } {
  return { x: view.ox + page.x * view.k, y: view.oy + page.y * view.k };
}

/** The most pixels one page-scale pass of the preview draws: iOS limits a canvas, and a frame is repainted often. */
export const PASS_PIXELS = 4_000_000;

/**
 * How much of page scale the preview's paper and ink passes are drawn at: 1
 * (a page px is a canvas px) unless the sheet would need more than
 * {@link PASS_PIXELS}, then the share that fits.
 */
export function passScale(sheet: Size, maxPixels = PASS_PIXELS): number {
  const area = sheet.width * sheet.height;
  return area > maxPixels && area > 0 ? Math.sqrt(maxPixels / area) : 1;
}

/** The preview's stage size, CSS px: as wide as `maxWidth` allows, no taller than `maxHeight`. */
export function stageSize(maxWidth: number, maxHeight: number): Size {
  return {
    width: Math.round(Math.max(120, maxWidth)),
    height: Math.round(Math.max(160, maxHeight)),
  };
}

/** What a finger is on in the preview. */
export type Hit =
  | { kind: "corner"; edges: [Edge, Edge] }
  | { kind: "edge"; edges: [Edge] }
  | { kind: "handle"; handle: Handle }
  | { kind: "frame" };

const CORNER_EDGES: Record<Handle, [Edge, Edge]> = {
  nw: ["left", "top"],
  ne: ["right", "top"],
  sw: ["left", "bottom"],
  se: ["right", "bottom"],
};

/** The sheet's corners and edge middles, CSS px. */
export function sheetPoints(
  layout: Layout,
  view: PreviewView,
): {
  corners: Array<{ handle: Handle; x: number; y: number }>;
  mids: Array<{ edge: Edge; x: number; y: number }>;
} {
  const { sheet } = layout;
  const c = (x: number, y: number): { x: number; y: number } => toCss(view, { x, y });
  return {
    corners: [
      { handle: "nw", ...c(0, 0) },
      { handle: "ne", ...c(sheet.width, 0) },
      { handle: "sw", ...c(0, sheet.height) },
      { handle: "se", ...c(sheet.width, sheet.height) },
    ],
    mids: [
      { edge: "left", ...c(0, sheet.height / 2) },
      { edge: "right", ...c(sheet.width, sheet.height / 2) },
      { edge: "top", ...c(sheet.width / 2, 0) },
      { edge: "bottom", ...c(sheet.width / 2, sheet.height) },
    ],
  };
}

/** The frame's corners, CSS px. */
export function frameCorners(
  layout: Layout,
  view: PreviewView,
): Array<{ handle: Handle; x: number; y: number }> {
  const f = layout.frame;
  const c = (x: number, y: number): { x: number; y: number } => toCss(view, { x, y });
  return [
    { handle: "nw", ...c(f.x, f.y) },
    { handle: "ne", ...c(f.x + f.width, f.y) },
    { handle: "sw", ...c(f.x, f.y + f.height) },
    { handle: "se", ...c(f.x + f.width, f.y + f.height) },
  ];
}

/**
 * What a point in the preview (CSS px) is on: a sheet corner or edge pill
 * (each with a 44 px target), a corner of the frame (a PDF's only), the frame
 * (its box grown to at least 44 px each way), or nothing. Of several, the
 * nearest to the point wins, the sheet's before the frame's on a tie.
 */
export function hitTest(
  layout: Layout,
  view: PreviewView,
  point: { x: number; y: number },
  resizable: boolean,
): Hit | null {
  const half = MIN_HIT_CSS / 2;
  let best: { hit: Hit; d: number } | null = null;
  const take = (hit: Hit, d: number): void => {
    if (!best || d < best.d - 1e-9) best = { hit, d };
  };
  const points = sheetPoints(layout, view);
  for (const corner of points.corners) {
    const d = Math.hypot(corner.x - point.x, corner.y - point.y);
    if (d <= half) take({ kind: "corner", edges: CORNER_EDGES[corner.handle] }, d);
  }
  for (const mid of points.mids) {
    const dx = Math.abs(mid.x - point.x);
    const dy = Math.abs(mid.y - point.y);
    if (dx <= half && dy <= half) take({ kind: "edge", edges: [mid.edge] }, Math.hypot(dx, dy));
  }
  if (resizable) {
    for (const corner of frameCorners(layout, view)) {
      const d = Math.hypot(corner.x - point.x, corner.y - point.y);
      // A hair worse than a sheet point at the same distance.
      if (d <= half) take({ kind: "handle", handle: corner.handle }, d + 1e-6);
    }
  }
  if (best) return (best as { hit: Hit }).hit;
  const f = layout.frame;
  const topLeft = toCss(view, { x: f.x, y: f.y });
  const w = f.width * view.k;
  const h = f.height * view.k;
  const padX = Math.max(0, (MIN_HIT_CSS - w) / 2);
  const padY = Math.max(0, (MIN_HIT_CSS - h) / 2);
  if (
    point.x >= topLeft.x - padX &&
    point.x <= topLeft.x + w + padX &&
    point.y >= topLeft.y - padY &&
    point.y <= topLeft.y + h + padY
  )
    return { kind: "frame" };
  return null;
}

/** One guide to draw, page px in the sheet. */
export interface GuideSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The frame's middle, drawn dashed. */
  dashed: boolean;
  /** A shape's name, drawn small beside the guide. */
  label?: string;
}

/** The lines to draw for the guides that pulled a frame move: the frame's middle, edge or rule. */
export function moveGuideSegments(
  layout: Layout,
  guides: { x?: SnapGuide; y?: SnapGuide },
): GuideSegment[] {
  const { sheet, frame } = layout;
  const out: GuideSegment[] = [];
  const line = (guide: SnapGuide, start: number, extent: number, vertical: boolean): void => {
    const at =
      guide.kind === "centre"
        ? start + extent / 2
        : guide.kind === "edge" && guide.side === "end"
          ? start + extent
          : start;
    out.push(
      vertical
        ? { x1: at, y1: 0, x2: at, y2: sheet.height, dashed: guide.kind === "centre" }
        : { x1: 0, y1: at, x2: sheet.width, y2: at, dashed: guide.kind === "centre" },
    );
  };
  if (guides.x) line(guides.x, frame.x, frame.width, true);
  if (guides.y) line(guides.y, frame.y, frame.height, false);
  return out;
}

/** The lines to draw for the guides that pulled sheet edges: along each such edge, named for a shape. */
export function edgeGuideSegments(
  layout: Layout,
  guides: Partial<Record<Edge, SnapGuide>>,
): GuideSegment[] {
  const { sheet } = layout;
  const out: GuideSegment[] = [];
  for (const edge of ["left", "right", "top", "bottom"] as const) {
    const guide = guides[edge];
    if (!guide) continue;
    const label = guide.kind === "shape" ? guide.label : undefined;
    const base = { dashed: false, ...(label ? { label } : {}) };
    if (edge === "left") out.push({ x1: 0, y1: 0, x2: 0, y2: sheet.height, ...base });
    else if (edge === "right")
      out.push({ x1: sheet.width, y1: 0, x2: sheet.width, y2: sheet.height, ...base });
    else if (edge === "top") out.push({ x1: 0, y1: 0, x2: sheet.width, y2: 0, ...base });
    else out.push({ x1: 0, y1: sheet.height, x2: sheet.width, y2: sheet.height, ...base });
  }
  return out;
}

/** The lines for the guide that pulled a frame resize: the sheet's side the frame reaches, or a rule. */
export function resizeGuideSegments(layout: Layout, guide: SnapGuide | undefined): GuideSegment[] {
  if (!guide) return [];
  const { sheet, frame } = layout;
  if (guide.kind === "lines") {
    const y = frame.y + frame.height;
    return [{ x1: 0, y1: y, x2: sheet.width, y2: y, dashed: false }];
  }
  if (guide.kind === "equal" || guide.kind === "centre") {
    const x = frame.x + frame.width / 2;
    return [{ x1: x, y1: 0, x2: x, y2: sheet.height, dashed: true }];
  }
  return [
    { x1: frame.x, y1: 0, x2: frame.x, y2: sheet.height, dashed: false },
    {
      x1: frame.x + frame.width,
      y1: 0,
      x2: frame.x + frame.width,
      y2: sheet.height,
      dashed: false,
    },
  ];
}
