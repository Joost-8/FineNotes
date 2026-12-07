/**
 * Weight-preserving single-axis resize handles placed directly on a lone
 * closed shape's outline (top, right, bottom, left in the shape's own frame).
 *
 * Dragging a side pill stretches only width or height along the shape's own
 * axes with the opposite edge anchored and `stroke.size` untouched. Rounded
 * rectangles regenerate clean corner arcs instead of warping them into ovals,
 * and a circle stretched asymmetrically becomes an ellipse.
 *
 * PURE: no DOM, no Obsidian.
 */

import { type Bounds, type ConnectorSide, POINT_STRIDE, type ShapeKind } from "../model/document";
import { type ShapeFrame, fromFrame, toFrame } from "../canvas/shape-frame";
import { boundsOfPts, sideAnchor } from "./connector-route";
import { isClosedKind, roundRectPoints } from "./shape-geometry";

export interface Pt {
  x: number;
  y: number;
}

export const SHAPE_SIDES: readonly ConnectorSide[] = ["top", "right", "bottom", "left"];

/** Minimum screen span (px) along an edge before its side pill shows, avoiding corner crowding. */
export const MIN_SIDE_SPAN_PX = 48;
/** Minimum screen span (px) across the perpendicular axis so opposite side pills do not touch. */
const MIN_CROSS_SPAN_PX = 22;

/** Minimum resized span along the stretched axis, page px. */
export const MIN_RESIZE_SPAN = 12;

export interface ShapeSideHandle {
  side: ConnectorSide;
  /** Handle position on the shape's outline, page px. */
  at: Pt;
  /** Pill orientation in screen space: horizontal along top/bottom, vertical along left/right. */
  upright: boolean;
}

export interface ShapeSideLayout {
  handles: ShapeSideHandle[];
  /** Rotation of the shape's frame, radians (0 when upright). */
  angle: number;
  /** Local-space bounds of the shape. */
  bounds: Bounds;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function toLocalPts(pts: readonly number[], tilt: ShapeFrame | null): number[] {
  if (!tilt) return pts.slice();
  const out = new Array<number>(pts.length);
  for (let i = 0; i + 2 < pts.length; i += POINT_STRIDE) {
    const p = toFrame(tilt, { x: pts[i], y: pts[i + 1] });
    out[i] = p.x;
    out[i + 1] = p.y;
    out[i + 2] = pts[i + 2];
  }
  return out;
}

function fromLocalPts(localPts: readonly number[], tilt: ShapeFrame | null): number[] {
  const out = new Array<number>(localPts.length);
  for (let i = 0; i + 2 < localPts.length; i += POINT_STRIDE) {
    const p = tilt
      ? fromFrame(tilt, { x: localPts[i], y: localPts[i + 1] })
      : { x: localPts[i], y: localPts[i + 1] };
    out[i] = round2(p.x);
    out[i + 1] = round2(p.y);
    out[i + 2] = localPts[i + 2];
  }
  return out;
}

/**
 * The on-shape side resize pills for a lone closed shape, positioned directly
 * on the shape's outline along its own axes. Returns `null` for non-closed
 * shapes or degenerate geometry.
 */
export function shapeSideHandles(
  kind: ShapeKind | undefined,
  pts: readonly number[],
  tilt: ShapeFrame | null,
  unitScale = 1,
): ShapeSideLayout | null {
  if (!kind || !isClosedKind(kind)) return null;
  const local = toLocalPts(pts, tilt);
  const bounds = boundsOfPts(local);
  if (!bounds) return null;
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  if (!(w > 0) || !(h > 0)) return null;

  const showTopBottom = w * unitScale >= MIN_SIDE_SPAN_PX && h * unitScale >= MIN_CROSS_SPAN_PX;
  const showLeftRight = h * unitScale >= MIN_SIDE_SPAN_PX && w * unitScale >= MIN_CROSS_SPAN_PX;
  const handles: ShapeSideHandle[] = [];
  for (const side of SHAPE_SIDES) {
    const horizontalEdge = side === "top" || side === "bottom";
    if (horizontalEdge && !showTopBottom) continue;
    if (!horizontalEdge && !showLeftRight) continue;
    const anchor = sideAnchor(local, side);
    if (!anchor) continue;
    handles.push({
      side,
      at: tilt ? fromFrame(tilt, anchor) : anchor,
      upright: !horizontalEdge,
    });
  }
  return { handles, angle: tilt?.angle ?? 0, bounds };
}

/**
 * Pick the side handle nearest `from` within `reach` page px, unless one of
 * `corners` (the outer scaling squares) is strictly closer.
 */
export function pickShapeSideHandle(
  handles: readonly ShapeSideHandle[],
  from: Pt,
  reach: number,
  corners: readonly Pt[] = [],
): ShapeSideHandle | null {
  let best: ShapeSideHandle | null = null;
  let bestDist = reach;
  for (const handle of handles) {
    const d = Math.hypot(handle.at.x - from.x, handle.at.y - from.y);
    if (d <= bestDist) {
      best = handle;
      bestDist = d;
    }
  }
  if (!best) return null;
  for (const corner of corners) {
    if (Math.hypot(corner.x - from.x, corner.y - from.y) < bestDist) return null;
  }
  return best;
}

/**
 * Stretch a closed shape along one side (`top` / `right` / `bottom` / `left`)
 * in its own frame so the dragged side moves to `to`, keeping the opposite
 * edge fixed and leaving stroke weight unchanged.
 */
export function resizeShapeSide(
  kind: ShapeKind,
  pts: readonly number[],
  side: ConnectorSide,
  to: Pt,
  tilt: ShapeFrame | null,
  minSpan = MIN_RESIZE_SPAN,
): { pts: number[]; kind: ShapeKind } | null {
  if (!isClosedKind(kind) || !Number.isFinite(to.x + to.y)) return null;
  const local = toLocalPts(pts, tilt);
  const b = boundsOfPts(local);
  if (!b) return null;
  const oldW = b.maxX - b.minX;
  const oldH = b.maxY - b.minY;
  if (!(oldW > 0) || !(oldH > 0)) return null;

  const target = tilt ? toFrame(tilt, to) : to;
  let minX = b.minX;
  let maxX = b.maxX;
  let minY = b.minY;
  let maxY = b.maxY;
  let anchorX = b.minX;
  let anchorY = b.minY;
  let sx = 1;
  let sy = 1;

  switch (side) {
    case "right": {
      const nextW = Math.max(minSpan, target.x - b.minX);
      maxX = b.minX + nextW;
      anchorX = b.minX;
      sx = nextW / oldW;
      break;
    }
    case "left": {
      const nextW = Math.max(minSpan, b.maxX - target.x);
      minX = b.maxX - nextW;
      anchorX = b.maxX;
      sx = nextW / oldW;
      break;
    }
    case "bottom": {
      const nextH = Math.max(minSpan, target.y - b.minY);
      maxY = b.minY + nextH;
      anchorY = b.minY;
      sy = nextH / oldH;
      break;
    }
    case "top": {
      const nextH = Math.max(minSpan, b.maxY - target.y);
      minY = b.maxY - nextH;
      anchorY = b.maxY;
      sy = nextH / oldH;
      break;
    }
  }

  let nextLocal: number[];
  if (kind === "roundrect") {
    const pressure = pts[2] ?? 0.5;
    const rr = roundRectPoints(minX, minY, maxX, maxY);
    nextLocal = [];
    for (const p of rr) nextLocal.push(p.x, p.y, pressure);
  } else {
    nextLocal = new Array<number>(local.length);
    for (let i = 0; i + 2 < local.length; i += POINT_STRIDE) {
      nextLocal[i] = anchorX + (local[i] - anchorX) * sx;
      nextLocal[i + 1] = anchorY + (local[i + 1] - anchorY) * sy;
      nextLocal[i + 2] = local[i + 2];
    }
  }

  const nextW = maxX - minX;
  const nextH = maxY - minY;
  const nextKind: ShapeKind = kind === "circle" && Math.abs(nextW - nextH) > 1 ? "ellipse" : kind;

  return { pts: fromLocalPts(nextLocal, tilt), kind: nextKind };
}

/** Quantized 45-degree CSS resize cursor matching a side pill's actual drag axis on screen. */
export function sideResizeCursor(
  angle: number,
  upright: boolean,
): "ns-resize" | "nesw-resize" | "ew-resize" | "nwse-resize" {
  // Drag axis is perpendicular to the edge: vertical (pi/2) for top/bottom, horizontal (0) for left/right.
  const dragAngle = angle + (upright ? 0 : Math.PI / 2);
  const sector = ((Math.round((dragAngle * 4) / Math.PI) % 4) + 4) % 4;
  switch (sector) {
    case 0:
      return "ew-resize";
    case 1:
      return "nwse-resize";
    case 2:
      return "ns-resize";
    default:
      return "nesw-resize";
  }
}
