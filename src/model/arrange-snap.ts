/**
 * The arrange editor's pull (`view/arrange-modal.ts`): as a turn snaps to its
 * angles, a sheet edge, the frame being moved and the frame being resized are
 * pulled onto a guide when within a threshold of it, and are free outside it.
 *
 *   1. equal margins, centred, or against a sheet edge;
 *   2. the sheet's shape: A4 or Letter, portrait or landscape;
 *   3. the lines of the room's paper, where they continue the page's.
 *
 * A guide of an earlier kind beats a later one, even a farther one. All
 * distances are page px: the view turns its CSS px into them.
 *
 * PURE: no DOM.
 */

import type { Box, Size } from "./page-arrange";
import { MAX_SHEET } from "./page-arrange";
import type { PageMargin } from "./page-margin";
import { PAGE_SIZES } from "./templates";

/** The sheet and the frame on it, page px, the frame inside the sheet. */
export interface Layout {
  sheet: Size;
  frame: Box;
}

export type Edge = "left" | "right" | "top" | "bottom";
export type Handle = "nw" | "ne" | "sw" | "se";

/**
 * The lines of the room's paper, for the pull. Where the page is paper, the
 * rules ride with the frame (`rides`), the first at (`offsetX`, `offsetY`)
 * inside it; on a PDF the room beside and above is ruled from the sheet's top
 * left and the room below and right of it from the frame's foot.
 */
export interface ArrangeLines {
  pitchY?: number;
  pitchX?: number;
  rides: boolean;
  offsetX: number;
  offsetY: number;
}

export interface ArrangeLimits {
  /** The narrowest each margin may be: what is written in it. */
  floor: PageMargin;
  /** The smallest sheet: what lies across the frame is kept whole on it. */
  minSheet?: { width: number; height: number };
  /** Whether the frame may be resized: a PDF page's. */
  resizable: boolean;
  /** The frame's width / height. */
  aspect: number;
  /** The frame's narrowest width as a share of the sheet's. */
  minShare: number;
  /** How far the frame may be scaled from its size when the drag began; null: any. */
  scale: { min: number; max: number } | null;
  lines: ArrangeLines | null;
}

export type GuideKind = "equal" | "centre" | "edge" | "shape" | "lines";

export interface SnapGuide {
  kind: GuideKind;
  /** The sheet shape's name where `kind` is "shape": "A4", "Letter". */
  label?: string;
  /** For a frame against the sheet: which side. */
  side?: "start" | "end";
}

const PRIORITY: Record<GuideKind, number> = { equal: 0, centre: 0, edge: 0, shape: 1, lines: 2 };

interface Candidate {
  value: number;
  guide: SnapGuide;
}

/** The nearest candidate within `threshold` of `value`, the earlier kind first. */
export function pickSnap(
  value: number,
  candidates: readonly Candidate[],
  threshold: number,
  lo = -Infinity,
  hi = Infinity,
): { value: number; guide?: SnapGuide } {
  let best: Candidate | null = null;
  for (const c of candidates) {
    if (!Number.isFinite(c.value) || c.value < lo - 1e-6 || c.value > hi + 1e-6) continue;
    if (Math.abs(c.value - value) > threshold) continue;
    if (
      !best ||
      PRIORITY[c.guide.kind] < PRIORITY[best.guide.kind] ||
      (PRIORITY[c.guide.kind] === PRIORITY[best.guide.kind] &&
        Math.abs(c.value - value) < Math.abs(best.value - value))
    )
      best = c;
  }
  return best ? { value: best.value, guide: best.guide } : { value };
}

/** The sheet shapes the pull offers: A4 and Letter, portrait and landscape (width / height). */
export const SHEET_SHAPES: ReadonlyArray<{ label: string; ratio: number }> = (() => {
  const shapes: Array<{ label: string; ratio: number }> = [];
  for (const [id, label] of [
    ["standard", "A4"],
    ["letter", "Letter"],
  ] as const) {
    const size = PAGE_SIZES.find((s) => s.id === id);
    if (!size) continue;
    shapes.push({ label, ratio: size.width / size.height });
    shapes.push({ label, ratio: size.height / size.width });
  }
  return shapes;
})();

/** Each margin of a layout, page px. */
export function marginsOf(layout: Layout): PageMargin {
  const { sheet, frame } = layout;
  return {
    left: frame.x,
    top: frame.y,
    right: sheet.width - frame.x - frame.width,
    bottom: sheet.height - frame.y - frame.height,
  };
}

const OPPOSITE: Record<Edge, Edge> = { left: "right", right: "left", top: "bottom", bottom: "top" };

/** The largest sheet the editor makes: A3, either way up (Joost, 2026-12-06: "maximum of the page sizes"). */
const A3 = PAGE_SIZES.find((size) => size.id === "a3") ?? { width: 1448, height: 2048 };
export const ARRANGE_SHEET_LONG = Math.max(A3.width, A3.height);
export const ARRANGE_SHEET_SHORT = Math.min(A3.width, A3.height);

/**
 * How far the sheet may reach along one side, page px, given its size the
 * other way (`across`): it fits on A3 either way up, so a side over A3's
 * short side leaves the other at most that short side. Never below MIN, and
 * never above {@link MAX_SHEET}.
 */
export function sheetReach(across: number): number {
  const reach = across > ARRANGE_SHEET_SHORT + 0.5 ? ARRANGE_SHEET_SHORT : ARRANGE_SHEET_LONG;
  return Math.min(MAX_SHEET, reach);
}

/**
 * The margins' range for `edge`: the ink's floor up to the largest sheet
 * ({@link sheetReach}); a page whose own content is larger keeps its size.
 */
export function marginRange(
  layout: Layout,
  edge: Edge,
  limits: ArrangeLimits,
): { lo: number; hi: number } {
  const m = marginsOf(layout);
  const horizontal = edge === "left" || edge === "right";
  const used = horizontal
    ? layout.frame.width + m[OPPOSITE[edge]]
    : layout.frame.height + m[OPPOSITE[edge]];
  const across = horizontal ? limits.minSheet?.width : limits.minSheet?.height;
  const extent = horizontal ? layout.frame.width : layout.frame.height;
  const lo = Math.max(0, limits.floor[edge], (across ?? 0) - extent - m[OPPOSITE[edge]]);
  const reach = sheetReach(horizontal ? layout.sheet.height : layout.sheet.width);
  return { lo, hi: Math.max(lo, reach - used) };
}

/** Margin values where a ruled room's lines meet the sheet's `edge`, as candidates. */
function lineMargins(layout: Layout, edge: Edge, lines: ArrangeLines, near: number): number[] {
  const { frame } = layout;
  const horizontal = edge === "left" || edge === "right";
  const pitch = horizontal ? lines.pitchX : lines.pitchY;
  if (!(typeof pitch === "number" && pitch > 0)) return [];
  const nearest = (c: number): number => c + Math.round((near - c) / pitch) * pitch;
  if (edge === "right" || edge === "bottom") {
    // The margin at which the edge lies on a rule: paper's rules run from inside
    // the frame, a PDF's room is ruled from the frame's foot.
    const extent = horizontal ? frame.width : frame.height;
    const offset = horizontal ? lines.offsetX : lines.offsetY;
    return [nearest(lines.rides ? offset - extent : 0)];
  }
  // Left and above: the room is ruled from the sheet's corner, so only a PDF's
  // frame has a place on that grid; paper's rules ride with the frame.
  return lines.rides ? [] : [nearest(0)];
}

/**
 * Pull the margin on `edge`, asked for at `margin` page px, onto a guide: the
 * opposite margin (equal margins), a sheet shape, or the room's lines. The
 * result is inside the margin's range.
 */
export function snapSheetEdge(
  start: Layout,
  edge: Edge,
  margin: number,
  limits: ArrangeLimits,
  threshold: number,
  /** Whether a sheet shape may pull: not while the other edge of a corner is still to move. */
  shapes = true,
): { margin: number; guide?: SnapGuide } {
  const { lo, hi } = marginRange(start, edge, limits);
  const asked = Math.min(hi, Math.max(lo, margin));
  const m = marginsOf(start);
  const other = m[OPPOSITE[edge]];
  const horizontal = edge === "left" || edge === "right";
  const candidates: Candidate[] = [{ value: other, guide: { kind: "equal" } }];
  for (const shape of shapes ? SHEET_SHAPES : []) {
    const target = horizontal
      ? shape.ratio * start.sheet.height - start.frame.width - other
      : start.sheet.width / shape.ratio - start.frame.height - other;
    candidates.push({ value: target, guide: { kind: "shape", label: shape.label } });
  }
  if (limits.lines) {
    for (const value of lineMargins(start, edge, limits.lines, asked)) {
      candidates.push({ value, guide: { kind: "lines" } });
    }
  }
  const picked = pickSnap(asked, candidates, threshold, lo, hi);
  return { margin: picked.value, ...(picked.guide ? { guide: picked.guide } : {}) };
}

/** Where a frame may lie along one axis: its margins' floors to the sheet's far end. */
function moveRange(
  sheetExtent: number,
  frameExtent: number,
  floorStart: number,
  floorEnd: number,
): { lo: number; hi: number } {
  const lo = Math.max(0, floorStart);
  return { lo, hi: Math.max(lo, sheetExtent - frameExtent - Math.max(0, floorEnd)) };
}

/**
 * Pull the frame, asked for at (`x`, `y`) on the sheet, onto the sheet's
 * middle or either edge, and (on a PDF, whose lines the sheet fixes) its top
 * or foot onto a rule. Each axis on its own; the frame stays on the sheet and
 * off what is written beside it.
 */
export function snapFrameMove(
  start: Layout,
  x: number,
  y: number,
  limits: ArrangeLimits,
  threshold: number,
): { x: number; y: number; guides: { x?: SnapGuide; y?: SnapGuide } } {
  const { sheet, frame } = start;
  const axis = (
    value: number,
    sheetExtent: number,
    frameExtent: number,
    floorStart: number,
    floorEnd: number,
    pitch: number | undefined,
  ): { value: number; guide?: SnapGuide } => {
    const { lo, hi } = moveRange(sheetExtent, frameExtent, floorStart, floorEnd);
    const asked = Math.min(hi, Math.max(lo, value));
    const candidates: Candidate[] = [
      { value: (sheetExtent - frameExtent) / 2, guide: { kind: "centre" } },
      { value: lo, guide: { kind: "edge", side: "start" } },
      { value: hi, guide: { kind: "edge", side: "end" } },
    ];
    if (limits.lines && !limits.lines.rides && typeof pitch === "number" && pitch > 0) {
      candidates.push({
        value: Math.round(asked / pitch) * pitch,
        guide: { kind: "lines" },
      });
      candidates.push({
        value: Math.round((asked + frameExtent) / pitch) * pitch - frameExtent,
        guide: { kind: "lines" },
      });
    }
    const picked = pickSnap(asked, candidates, threshold, lo, hi);
    return picked.guide ? { value: picked.value, guide: picked.guide } : { value: picked.value };
  };
  const px = axis(
    x,
    sheet.width,
    frame.width,
    limits.floor.left,
    limits.floor.right,
    limits.lines?.pitchX,
  );
  const py = axis(
    y,
    sheet.height,
    frame.height,
    limits.floor.top,
    limits.floor.bottom,
    limits.lines?.pitchY,
  );
  return {
    x: px.value,
    y: py.value,
    guides: {
      ...(px.guide ? { x: px.guide } : {}),
      ...(py.guide ? { y: py.guide } : {}),
    },
  };
}

/** The corner of the frame that stays where it is while `handle` is pulled. */
export function anchorOf(frame: Box, handle: Handle): { x: number; y: number } {
  return {
    x: handle === "nw" || handle === "sw" ? frame.x + frame.width : frame.x,
    y: handle === "nw" || handle === "ne" ? frame.y + frame.height : frame.y,
  };
}

/** The frame a pull to `width` makes, the corner opposite `handle` fixed. */
export function frameAt(start: Box, handle: Handle, width: number): Box {
  const aspect = start.width / start.height;
  const height = width / aspect;
  const anchor = anchorOf(start, handle);
  const west = handle === "nw" || handle === "sw";
  const north = handle === "nw" || handle === "ne";
  return {
    x: west ? anchor.x - width : anchor.x,
    y: north ? anchor.y - height : anchor.y,
    width,
    height,
  };
}

/** The widest and narrowest the frame may be when pulled by `handle`. */
export function resizeRange(
  start: Layout,
  handle: Handle,
  limits: ArrangeLimits,
): { lo: number; hi: number } {
  const { sheet, frame } = start;
  const anchor = anchorOf(frame, handle);
  const west = handle === "nw" || handle === "sw";
  const north = handle === "nw" || handle === "ne";
  const aspect = frame.width / frame.height;
  const roomX = west ? anchor.x - limits.floor.left : sheet.width - limits.floor.right - anchor.x;
  const roomY = north ? anchor.y - limits.floor.top : sheet.height - limits.floor.bottom - anchor.y;
  let hi = Math.min(roomX, roomY * aspect, sheet.width, sheet.height * aspect);
  let lo = limits.minShare * sheet.width;
  if (limits.scale) {
    hi = Math.min(hi, frame.width * limits.scale.max);
    lo = Math.max(lo, frame.width * limits.scale.min);
  }
  return { lo: Math.min(lo, hi), hi };
}

/**
 * Pull the frame's width, asked for at `width`, onto the sheet's full width,
 * the width that makes its margins equal, or (on a PDF) a foot on a rule. The
 * corner opposite the one pulled stays; the aspect is kept.
 */
export function snapFrameResize(
  start: Layout,
  handle: Handle,
  width: number,
  limits: ArrangeLimits,
  threshold: number,
): { width: number; guide?: SnapGuide } {
  const { sheet, frame } = start;
  const { lo, hi } = resizeRange(start, handle, limits);
  const asked = Math.min(hi, Math.max(lo, width));
  const anchor = anchorOf(frame, handle);
  const west = handle === "nw" || handle === "sw";
  const candidates: Candidate[] = [
    { value: sheet.width, guide: { kind: "edge" } },
    // Equal margins left and right, the far edge being the one that moves.
    {
      value: west ? 2 * anchor.x - sheet.width : sheet.width - 2 * anchor.x,
      guide: { kind: "equal" },
    },
  ];
  const pitch = limits.lines?.pitchY;
  if (limits.lines && !limits.lines.rides && typeof pitch === "number" && pitch > 0) {
    const aspect = frame.width / frame.height;
    if (handle === "se" || handle === "sw") {
      // The foot at a rule: foot = anchor.y + width / aspect.
      const foot = Math.round((anchor.y + asked / aspect) / pitch) * pitch;
      candidates.push({ value: (foot - anchor.y) * aspect, guide: { kind: "lines" } });
    }
  }
  const picked = pickSnap(asked, candidates, threshold, lo, hi);
  return { width: picked.value, ...(picked.guide ? { guide: picked.guide } : {}) };
}
