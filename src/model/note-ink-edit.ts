/**
 * Changing the ink of a text note's drawing after it was drawn: what a lasso
 * takes, and the strokes moved, sized, recoloured, copied or scribbled out.
 * The geometry is the notebooks' own; here it works on a section's plain
 * list of strokes, which is never changed in place. PURE.
 */

import { strokeFillHit, strokeHitByPoint } from "../canvas/hit-test";
import type { ImageCorner } from "../canvas/image-geometry";
import { polygonOf, strokeInLasso } from "../canvas/lasso";
import { shapeFrameOf } from "../canvas/shape-frame";
import {
  SCRIBBLE_COVERAGE,
  detectScribble,
  scribbleCoverage,
  scribbleMayErase,
} from "../ink/scribble";
import { arrowPoints, isClosedKind } from "../ink/shape-geometry";
import { resizeShapeSide, shapeSideHandles, type Pt } from "../ink/shape-side-resize";
import {
  POINT_STRIDE,
  strokeBounds,
  type Bounds,
  type ConnectorSide,
  type Stroke,
} from "./document";
import { fillForColor } from "./shape-style";
import { INK_MAX_HEIGHT, INK_WIDTH } from "./text-note";

type Strokes = readonly Stroke[];
type Ids = ReadonlySet<string>;

/** The strokes a loop holds at least half of. */
export function lassoed(strokes: Strokes, loop: readonly number[]): Set<string> {
  const polygon = polygonOf(loop);
  if (!polygon) return new Set();
  return new Set(strokes.filter((s) => strokeInLasso(s, polygon)).map((s) => s.id));
}

/** The stroke a tap at (x, y) is on, the one on top first. */
export function strokeAt(strokes: Strokes, x: number, y: number, reach: number): string | null {
  // The pen's ink lies over the highlights, whichever came first.
  const marker = (s: Stroke): number => (s.tool === "highlighter" ? 1 : 0);
  const top = [...strokes].reverse().sort((a, b) => marker(a) - marker(b));
  const hit = top.find(
    (s) => strokeHitByPoint(s, x, y, reach + s.size / 2) || strokeFillHit(s, x, y),
  );
  return hit?.id ?? null;
}

/** The box round the picked strokes' ink; null for none. */
export function pickedBounds(strokes: Strokes, ids: Ids): Bounds | null {
  let box: Bounds | null = null;
  for (const stroke of strokes) {
    const b = ids.has(stroke.id) ? strokeBounds(stroke) : null;
    if (!b) continue;
    box = box
      ? {
          minX: Math.min(box.minX, b.minX),
          minY: Math.min(box.minY, b.minY),
          maxX: Math.max(box.maxX, b.maxX),
          maxY: Math.max(box.maxY, b.maxY),
        }
      : { ...b };
  }
  return box;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

function mapped(stroke: Stroke, at: (x: number, y: number) => [number, number]): number[] {
  const pts = stroke.pts.slice();
  for (let i = 0; i + 1 < pts.length; i += POINT_STRIDE) {
    const [x, y] = at(pts[i], pts[i + 1]);
    pts[i] = round2(x);
    pts[i + 1] = round2(y);
  }
  return pts;
}

function changed(strokes: Strokes, ids: Ids, change: (stroke: Stroke) => Stroke): Stroke[] {
  return strokes.map((stroke) => (ids.has(stroke.id) ? change(stroke) : stroke));
}

/**
 * How far a box may really move: it stays on the paper at the sides and the
 * top (a box wider than the paper keeps its left edge there); below there is
 * always more paper, up to a section's greatest height.
 */
export function moveWithin(box: Bounds, dx: number, dy: number): Pt {
  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
  const left = -box.minX;
  const right = INK_WIDTH - box.maxX;
  return {
    x: clamp(dx, Math.min(0, left, right), Math.max(0, left, right)),
    y: clamp(dy, Math.min(0, -box.minY), Math.max(0, INK_MAX_HEIGHT - box.maxY)),
  };
}

export function moved(strokes: Strokes, ids: Ids, by: Pt): Stroke[] {
  return changed(strokes, ids, (s) => ({
    ...s,
    pts: mapped(s, (x, y) => [x + by.x, y + by.y]),
  }));
}

/** Sized by `k` about `anchor`. Handwriting's line grows with it; a shape keeps its line. */
export function scaled(strokes: Strokes, ids: Ids, anchor: Pt, k: number): Stroke[] {
  return changed(strokes, ids, (s) => ({
    ...s,
    pts: mapped(s, (x, y) => [anchor.x + (x - anchor.x) * k, anchor.y + (y - anchor.y) * k]),
    ...(s.shape === undefined ? { size: round2(s.size * k) } : {}),
    ...(s.radius !== undefined ? { radius: round2(s.radius * k) } : {}),
  }));
}

/** The most a box may grow about `anchor` and stay on the paper. */
export function mostScale(box: Bounds, anchor: Pt): number {
  let most = Infinity;
  if (box.maxX > anchor.x) most = Math.min(most, (INK_WIDTH - anchor.x) / (box.maxX - anchor.x));
  if (box.minX < anchor.x) most = Math.min(most, anchor.x / (anchor.x - box.minX));
  if (box.minY < anchor.y) most = Math.min(most, anchor.y / (anchor.y - box.minY));
  const down = box.maxY - anchor.y;
  if (down > 0) most = Math.min(most, (INK_MAX_HEIGHT - anchor.y) / down);
  return Math.max(1, most);
}

export function recoloured(strokes: Strokes, ids: Ids, color: string): Stroke[] {
  return changed(strokes, ids, (s) => {
    const fill = fillForColor(s, color);
    return { ...s, color, ...(fill !== undefined ? { fill } : {}) };
  });
}

export function without(strokes: Strokes, ids: Ids): Stroke[] {
  return strokes.filter((s) => !ids.has(s.id));
}

/** What of the picked ink the palette shows: its one colour, and whether it is all highlighter. */
export function pickedLook(strokes: Strokes, ids: Ids): { color: string | null; marker: boolean } {
  const picked = strokes.filter((s) => ids.has(s.id));
  const color = picked[0]?.color ?? null;
  return {
    color: picked.every((s) => s.color === color) ? color : null,
    marker: picked.length > 0 && picked.every((s) => s.tool === "highlighter"),
  };
}

/** How far a pasted copy lies from what it copies, section units. */
export const PASTE_STEP = 16;

/**
 * Copies to paste among `strokes`: where they were, or a step further for
 * every copy that already lies there, so that none hides another. With `top`
 * (another drawing, or one that is shorter now) they start at that height.
 */
export function pasted(
  strokes: Strokes,
  copied: Strokes,
  newId: () => string,
  top?: number,
): Stroke[] {
  const all = new Set(copied.map((s) => s.id));
  const from = pickedBounds(copied, all);
  if (!from) return [];
  const copies =
    top === undefined ? copied : moved(copied, all, moveWithin(from, 0, top - from.minY));
  const box = pickedBounds(copies, all) ?? from;
  const taken = (at: Stroke): boolean =>
    strokes.some(
      (s) =>
        s.pts.length === at.pts.length &&
        Math.abs(s.pts[0] - at.pts[0]) < 1 &&
        Math.abs(s.pts[1] - at.pts[1]) < 1,
    );
  let out = [...copies];
  for (let step = 1; step < 40 && taken(out[0]); step++) {
    out = moved(copies, all, moveWithin(box, step * PASTE_STEP, step * PASTE_STEP));
  }
  return out.map((s) => ({ ...s, id: newId() }));
}

// -------------------------------------------------------------- a shape's own handles

/** A handle on the frame: a corner of it, a side of a closed shape, or an end of a line. */
export type PickHandle =
  | { kind: "corner"; corner: ImageCorner; at: Pt }
  | { kind: "side"; side: ConnectorSide; at: Pt; upright: boolean; angle: number }
  | { kind: "end"; end: 0 | 1; at: Pt };

const CORNERS: readonly ImageCorner[] = ["nw", "ne", "se", "sw"];

/**
 * The handles of what is picked. A line or an arrow on its own is held by
 * its two ends; any other shape on its own by its sides as well as the
 * frame's corners; several strokes by the corners. `zoom` is CSS px per unit.
 */
export function pickHandles(strokes: Strokes, ids: Ids, frame: Bounds, zoom: number): PickHandle[] {
  const picked = strokes.filter((s) => ids.has(s.id));
  const [lone] = picked;
  if (picked.length === 1 && (lone.shape === "line" || lone.shape === "arrow")) {
    const { pts } = lone;
    if (pts.length < 2 * POINT_STRIDE) return [];
    return [
      { kind: "end", end: 0, at: { x: pts[0], y: pts[1] } },
      { kind: "end", end: 1, at: { x: pts[POINT_STRIDE], y: pts[POINT_STRIDE + 1] } },
    ];
  }
  const corners = CORNERS.map((corner): PickHandle => {
    const x = corner === "nw" || corner === "sw" ? frame.minX : frame.maxX;
    const y = corner === "nw" || corner === "ne" ? frame.minY : frame.maxY;
    return { kind: "corner", corner, at: { x, y } };
  });
  if (picked.length !== 1 || !lone.shape || !isClosedKind(lone.shape)) return corners;
  const sides = shapeSideHandles(lone.shape, lone.pts, shapeFrameOf(lone.shape, lone.pts), zoom);
  return [
    ...corners,
    ...(sides?.handles ?? []).map(({ side, at, upright }): PickHandle => ({
      kind: "side",
      side,
      at,
      upright,
      angle: sides?.angle ?? 0,
    })),
  ];
}

/** A shape with one of its own handles (an end, a side) dragged to `to`; null when it cannot be. */
export function reshaped(stroke: Stroke, handle: PickHandle, to: Pt): Stroke | null {
  const x = Math.max(0, Math.min(INK_WIDTH, to.x));
  const y = Math.max(0, Math.min(INK_MAX_HEIGHT, to.y));
  const { shape, pts } = stroke;
  if (!shape) return null;
  if (handle.kind === "side") {
    const frame = shapeFrameOf(shape, pts);
    const next = resizeShapeSide(shape, pts, handle.side, { x, y }, frame);
    return next && { ...stroke, pts: next.pts, shape: next.kind };
  }
  if (handle.kind !== "end") return null;
  const still = handle.end === 0 ? POINT_STRIDE : 0;
  const other = { x: pts[still], y: pts[still + 1] };
  if (Math.hypot(other.x - x, other.y - y) < 4) return null;
  const [from, till] = handle.end === 0 ? [{ x, y }, other] : [other, { x, y }];
  const points = shape === "arrow" ? arrowPoints(from, till) : [from, till];
  const pressure = pts[2] ?? 0.5;
  return { ...stroke, pts: points.flatMap((p) => [round2(p.x), round2(p.y), pressure]) };
}

// -------------------------------------------------------------- scribble to erase

/** The smallest scribble that erases, its longer side in CSS px, and the slack round it. */
const SCRIBBLE_MIN_PX = 10;
const SCRIBBLE_MARGIN_PX = 2;

/**
 * The strokes a scribble drawn with `pts` rubs out, or null when it is no
 * scribble or covers nothing: then it is ink like any other. `zoom` is CSS
 * px per unit; `all` takes shapes and highlights too (the notebooks' switch).
 */
export function scribbledOut(
  strokes: Strokes,
  pts: readonly number[],
  pen: { size: number; zoom: number; all: boolean },
): Set<string> | null {
  const scribble = detectScribble(pts, { minSize: SCRIBBLE_MIN_PX / pen.zoom });
  if (!scribble) return null;
  const reach = pen.size / 2 + SCRIBBLE_MARGIN_PX / pen.zoom;
  const { bounds } = scribble;
  const ids = new Set<string>();
  for (const stroke of strokes) {
    if (!scribbleMayErase(stroke, pen.all)) continue;
    const b = strokeBounds(stroke);
    const pad = reach + stroke.size / 2;
    if (!b || b.minX > bounds.maxX + pad || b.maxX < bounds.minX - pad) continue;
    if (b.minY > bounds.maxY + pad || b.maxY < bounds.minY - pad) continue;
    if (scribbleCoverage(scribble, stroke.pts, pad) >= SCRIBBLE_COVERAGE) ids.add(stroke.id);
  }
  return ids.size > 0 ? ids : null;
}
