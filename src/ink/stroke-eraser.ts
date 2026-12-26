/**
 * The "standard" (partial) eraser: cut the part of a stroke that lies under a
 * circular eraser and keep what is left, possibly as several pieces.
 *
 * Pure: no DOM, no Obsidian. The whole-stroke eraser needs none of this — it
 * only asks {@link strokeHitByPoint} whether a stroke was touched at all.
 *
 * The cut is exact rather than sampled: each polyline segment is clipped
 * against the circle analytically, and the entry/exit points are interpolated
 * (pressure included). Sampling would leave ragged ends on long straight
 * segments, which hold-to-snap produces by construction — a snapped line is
 * two points.
 */

import { type Stroke, POINT_STRIDE } from "../model/document";
import { dashStarts } from "./dash";
import { tiltAlong, widestTiltFactor } from "./tilt";

/**
 * Pieces shorter than this (page px of polyline length) are dropped. A sliver
 * would render as a lone round dot — the cap of a stroke that is not there.
 */
export const MIN_PIECE_LENGTH = 1;

/**
 * What the eraser may touch, kind by kind, as the lasso picks up kinds
 * (`canvas/lasso.ts`; discussion #342). GoodNotes' "Erase highlighter only"
 * is the highlighter alone on; "pen only" is everything but it. A
 * highlighter stroke answers to `highlighter` whatever its shape; other ink
 * by its shape, as the lasso sorts it (a cover tape is handwriting). The
 * eraser never erases images or text boxes.
 */
export interface EraserFilter {
  handwriting: boolean;
  highlighter: boolean;
  /** Snapped shapes, presets and table lines: a `shape` other than an arrow. */
  shapes: boolean;
  arrows: boolean;
}

export const ERASER_FILTER_KEYS: readonly (keyof EraserFilter)[] = [
  "handwriting",
  "highlighter",
  "shapes",
  "arrows",
];

/** Every kind on: the eraser as it ships. */
export const ALL_INK: Readonly<EraserFilter> = {
  handwriting: true,
  highlighter: true,
  shapes: true,
  arrows: true,
};

/**
 * A stored filter, sanitised. Before the four switches the setting was one
 * word (`all`, `highlighter`, `pen`), and those read as they meant. A key
 * missing or not a boolean counts as on, so an odd value never silently
 * stops the eraser erasing a kind.
 */
export function eraserFilterOf(raw: unknown): EraserFilter {
  if (raw === "highlighter") {
    return { handwriting: false, highlighter: true, shapes: false, arrows: false };
  }
  if (raw === "pen") return { ...ALL_INK, highlighter: false };
  const out = { ...ALL_INK };
  if (typeof raw !== "object" || raw === null) return out;
  const stored = raw as Record<string, unknown>;
  for (const key of ERASER_FILTER_KEYS) {
    const value = stored[key];
    if (typeof value === "boolean") out[key] = value;
  }
  // An eraser that erases nothing would fail silently: all off is all on.
  return erasesSomething(out) ? out : { ...ALL_INK };
}

/** Whether a filter lets the eraser erase anything: the popover keeps one switch on. */
export function erasesSomething(filter: EraserFilter): boolean {
  return ERASER_FILTER_KEYS.some((key) => filter[key]);
}

/** What the eraser's button calls a filter: all ink, highlighter only, pen only, or some. */
export type EraserFilterName = "all" | "highlighter" | "pen" | "some";

export function eraserFilterName(filter: EraserFilter): EraserFilterName {
  const { handwriting, highlighter, shapes, arrows } = filter;
  const pen = handwriting && shapes && arrows;
  if (pen) return highlighter ? "all" : "pen";
  if (highlighter && !handwriting && !shapes && !arrows) return "highlighter";
  return "some";
}

/** Whether the eraser, set to `filter`, erases this stroke at all. */
export function eraserTakes(stroke: Pick<Stroke, "tool" | "shape">, filter: EraserFilter): boolean {
  if (stroke.tool === "highlighter") return filter.highlighter;
  if (stroke.shape === undefined) return filter.handwriting;
  return stroke.shape === "arrow" ? filter.arrows : filter.shapes;
}

/**
 * Erase a circle from one stroke.
 *
 * The radius is widened by half the stroke's width. A cut end is drawn with a
 * round cap reaching `size / 2` back past the last point, so clipping the
 * centreline at `radius + size / 2` puts the *visible* edge on the eraser's
 * edge; clipping at `radius` would leave the cap poking into the erased area.
 *
 * @returns `null` when the eraser misses the stroke entirely (so the caller can
 *          keep the original object), otherwise the surviving pieces as flat
 *          `[x, y, p, …]` arrays — an empty array when nothing survives.
 */
export function eraseCircleFromPoints(
  pts: readonly number[],
  strokeSize: number,
  cx: number,
  cy: number,
  radius: number,
): number[][] | null {
  // Iterate whole points only: a ragged array from disk must not read past
  // its end (see CLAUDE.md, "Stride-stepping loops must guard every write").
  const usable = pts.length - (pts.length % POINT_STRIDE);
  const n = usable / POINT_STRIDE;
  if (n === 0) return null;

  const r = radius + Math.max(0, strokeSize) / 2;
  const r2 = r * r;

  if (n === 1) {
    const dx = pts[0] - cx;
    const dy = pts[1] - cy;
    return dx * dx + dy * dy <= r2 ? [] : null;
  }

  // Broad phase: skip the per-segment maths when the circle is nowhere near.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < usable; i += POINT_STRIDE) {
    minX = Math.min(minX, pts[i]);
    maxX = Math.max(maxX, pts[i]);
    minY = Math.min(minY, pts[i + 1]);
    maxY = Math.max(maxY, pts[i + 1]);
  }
  if (cx < minX - r || cx > maxX + r || cy < minY - r || cy > maxY + r) return null;

  const pieces: number[][] = [];
  let current: number[] = [];
  let touched = false;

  const pushPoint = (i: number): void => {
    current.push(pts[i], pts[i + 1], pts[i + 2]);
  };
  const pushLerp = (a: number, b: number, t: number): void => {
    current.push(
      pts[a] + (pts[b] - pts[a]) * t,
      pts[a + 1] + (pts[b + 1] - pts[a + 1]) * t,
      pts[a + 2] + (pts[b + 2] - pts[a + 2]) * t,
    );
  };
  const closePiece = (): void => {
    if (current.length >= 2 * POINT_STRIDE) pieces.push(current);
    current = [];
  };

  {
    const dx = pts[0] - cx;
    const dy = pts[1] - cy;
    if (dx * dx + dy * dy > r2) pushPoint(0);
    else touched = true;
  }

  for (let a = 0; a + POINT_STRIDE < usable; a += POINT_STRIDE) {
    const b = a + POINT_STRIDE;
    // Solve |A + t(B - A) - C|² = r² for t.
    const dx = pts[b] - pts[a];
    const dy = pts[b + 1] - pts[a + 1];
    const fx = pts[a] - cx;
    const fy = pts[a + 1] - cy;
    const qa = dx * dx + dy * dy;
    const qb = 2 * (fx * dx + fy * dy);
    const qc = fx * fx + fy * fy - r2;

    let lo = 1;
    let hi = 0;
    if (qa === 0) {
      // A repeated point: inside iff A is.
      if (qc <= 0) {
        lo = 0;
        hi = 1;
      }
    } else {
      const disc = qb * qb - 4 * qa * qc;
      if (disc > 0) {
        const s = Math.sqrt(disc);
        lo = Math.max(0, (-qb - s) / (2 * qa));
        hi = Math.min(1, (-qb + s) / (2 * qa));
      }
    }

    if (!(lo < hi)) {
      // The segment misses the circle (or only grazes it).
      if (current.length === 0) pushPoint(a);
      pushPoint(b);
      continue;
    }

    touched = true;
    if (lo > 0) pushLerp(a, b, lo);
    closePiece();
    if (hi < 1) {
      pushLerp(a, b, hi);
      pushPoint(b);
    }
  }
  closePiece();

  if (!touched) return null;
  return pieces.filter((piece) => polylineLength(piece) >= MIN_PIECE_LENGTH);
}

/**
 * {@link eraseCircleFromPoints} for a whole stroke. Each surviving piece keeps
 * the stroke's style, `t0` and `shape`, and gets an id from `nextId`.
 *
 * Keeping `shape` is what keeps a piece straight. The pieces of a shape or
 * a table are still clean geometry — a few far-apart vertices — and without
 * the tag the renderer draws them as handwriting, whose streamline pulls
 * each vertex back toward the last: the two arms of a cut rectangle's
 * corner came out as one curve. The kind stays too, so "Select shapes only"
 * still picks up what is left of one. (A piece does not follow its kind's
 * point layout in contracts/api.md; nothing reads the layout off a stored
 * stroke.)
 */
export function eraseCircleFromStroke(
  stroke: Stroke,
  cx: number,
  cy: number,
  radius: number,
  nextId: () => string,
): Stroke[] | null {
  const pieces = eraseCircleFromPoints(stroke.pts, inkWidth(stroke), cx, cy, radius);
  return pieces === null ? null : piecesOf(stroke, pieces, nextId);
}

/** A rectangle the ruled eraser has taken: a stretch of one line's band. */
export interface EraseRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Cut every rectangle in `rects` out of one polyline: what the ruled eraser
 * does to a highlight, a shape or a stroke across several lines, so only the
 * part on the lines it erases goes. The rectangles widen sideways by half
 * the stroke's width, as the circle does, so a cut end's round cap stops at
 * the rectangle's edge. Not up and down: a band's edge is the next line's
 * edge, and a highlight along a rule would be cut from both lines.
 *
 * @returns `null` when no rectangle touches the polyline, otherwise the
 *          surviving pieces, an empty array when nothing survives.
 */
export function eraseRectsFromPoints(
  pts: readonly number[],
  strokeSize: number,
  rects: readonly EraseRect[],
): number[][] | null {
  const usable = pts.length - (pts.length % POINT_STRIDE);
  const n = usable / POINT_STRIDE;
  if (n === 0 || rects.length === 0) return null;
  const pad = Math.max(0, strokeSize) / 2;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < usable; i += POINT_STRIDE) {
    minX = Math.min(minX, pts[i]);
    maxX = Math.max(maxX, pts[i]);
    minY = Math.min(minY, pts[i + 1]);
    maxY = Math.max(maxY, pts[i + 1]);
  }
  // Broad phase: only the rectangles that reach the polyline's bounds.
  const near = rects
    .map((r) => ({ minX: r.minX - pad, maxX: r.maxX + pad, minY: r.minY, maxY: r.maxY }))
    .filter((r) => r.minX <= maxX && r.maxX >= minX && r.minY <= maxY && r.maxY >= minY);
  if (near.length === 0) return null;

  if (n === 1) {
    return near.some((r) => inside(r, pts[0], pts[1])) ? [] : null;
  }

  const pieces: number[][] = [];
  let current: number[] = [];
  let touched = false;
  const push = (a: number, b: number, t: number): void => {
    if (t <= 0) current.push(pts[a], pts[a + 1], pts[a + 2]);
    else if (t >= 1) current.push(pts[b], pts[b + 1], pts[b + 2]);
    else {
      current.push(
        pts[a] + (pts[b] - pts[a]) * t,
        pts[a + 1] + (pts[b + 1] - pts[a + 1]) * t,
        pts[a + 2] + (pts[b + 2] - pts[a + 2]) * t,
      );
    }
  };
  const closePiece = (): void => {
    if (current.length >= 2 * POINT_STRIDE) pieces.push(current);
    current = [];
  };

  for (let a = 0; a + POINT_STRIDE < usable; a += POINT_STRIDE) {
    const b = a + POINT_STRIDE;
    const spans = insideSpans(near, pts[a], pts[a + 1], pts[b], pts[b + 1]);
    if (spans.length === 0) {
      if (current.length === 0) push(a, b, 0);
      push(a, b, 1);
      continue;
    }
    touched = true;
    // `t` walks the segment: outside from `t` to each span's start.
    let t = 0;
    for (const [lo, hi] of spans) {
      if (lo > t) {
        if (current.length === 0) push(a, b, t);
        push(a, b, lo);
      }
      closePiece();
      t = hi;
    }
    if (t < 1) {
      push(a, b, t);
      push(a, b, 1);
    }
  }
  closePiece();

  if (!touched) return null;
  return pieces.filter((piece) => polylineLength(piece) >= MIN_PIECE_LENGTH);
}

/**
 * {@link eraseRectsFromPoints} for a whole stroke, each piece keeping the
 * stroke's style and `shape` as {@link eraseCircleFromStroke}'s do.
 */
export function eraseRectsFromStroke(
  stroke: Stroke,
  rects: readonly EraseRect[],
  nextId: () => string,
): Stroke[] | null {
  const pieces = eraseRectsFromPoints(stroke.pts, inkWidth(stroke), rects);
  return pieces === null ? null : piecesOf(stroke, pieces, nextId);
}

/**
 * How wide a stroke's ink is, for the cut: its nib, or as wide as the
 * Pencil's tilt made it anywhere along it (a shading stroke is cut where its
 * edge is, at the price of a little more off its narrower stretches). The
 * whole-stroke eraser takes a stroke within half of it too.
 */
export function inkWidth(stroke: Stroke): number {
  // Tilt widens neither a shape nor a dashed line (`ink/freehand`).
  const plain = stroke.shape === undefined && stroke.dash === undefined;
  return plain ? stroke.size * widestTiltFactor(stroke.tilt) : stroke.size;
}

/**
 * The surviving pieces of `stroke`, in order. A stroke that keeps the
 * Pencil's tilt hands each piece the altitudes along it, so a shading stroke
 * cut in two stays as wide as it was; a piece whose points cannot be placed
 * on the stroke (never, as the eraser cuts) is drawn upright.
 */
function piecesOf(stroke: Stroke, pieces: number[][], nextId: () => string): Stroke[] {
  const tilt = stroke.tilt;
  const tilted =
    tilt !== undefined && tilt.length * POINT_STRIDE === stroke.pts.length && !stroke.shape;
  let segment = 0;
  // A dashed stroke's pieces keep their dashes where they were; one that lies
  // wholly in a gap would be ink nobody can see.
  const starts = dashStarts(stroke, pieces);
  const kept = starts ? pieces.filter((_, i) => starts[i] !== null) : pieces;
  const from = starts?.filter((start) => start !== null);
  return kept.map((pts, i) => {
    const piece = pieceOf(stroke, pts, nextId);
    const along = tilted ? tiltAlong(stroke.pts, tilt, pts, segment) : null;
    if (along) {
      piece.tilt = along.tilt;
      segment = along.segment;
    }
    const start = from?.[i];
    if (start) piece.dashFrom = start;
    return piece;
  });
}

/** A surviving piece of `stroke`, drawn as it was. */
function pieceOf(stroke: Stroke, pts: number[], nextId: () => string): Stroke {
  const piece: Stroke = {
    id: nextId(),
    color: stroke.color,
    size: stroke.size,
    tool: stroke.tool,
    pts,
  };
  if (stroke.t0 !== undefined) piece.t0 = stroke.t0;
  if (stroke.shape !== undefined) piece.shape = stroke.shape;
  // A piece is drawn as its shape was: dashed, its corners as round. Not
  // filled (a piece is open) and without heads (its ends are new).
  if (stroke.dash !== undefined) piece.dash = stroke.dash;
  if (stroke.radius !== undefined) piece.radius = stroke.radius;
  // A piece of a note's ink stays on the note, and a board's on its layer.
  if (stroke.onSticky !== undefined) piece.onSticky = stroke.onSticky;
  if (stroke.layer !== undefined) piece.layer = stroke.layer;
  // A piece of calligraphy keeps its flat nib. A shape is drawn at one width.
  if (stroke.nib !== undefined && stroke.shape === undefined) piece.nib = stroke.nib;
  // A piece of a chisel highlight keeps its flat tip.
  if (stroke.tip !== undefined) piece.tip = stroke.tip;
  return piece;
}

function inside(r: EraseRect, x: number, y: number): boolean {
  return x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY;
}

/**
 * Where segment A→B lies inside any of the rectangles, as sorted, merged
 * spans of its parameter t in [0, 1] (Liang-Barsky per rectangle). A span
 * that only grazes a corner (zero length) counts as outside, as the circle's
 * graze does; a segment of zero length is inside wholly or not at all.
 */
export function insideSpans(
  rects: readonly EraseRect[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
): Array<[number, number]> {
  const dx = bx - ax;
  const dy = by - ay;
  const spans: Array<[number, number]> = [];
  for (const r of rects) {
    if (dx === 0 && dy === 0) {
      if (inside(r, ax, ay)) return [[0, 1]];
      continue;
    }
    let lo = 0;
    let hi = 1;
    for (const [d, from, min, max] of [
      [dx, ax, r.minX, r.maxX],
      [dy, ay, r.minY, r.maxY],
    ]) {
      if (d === 0) {
        if (from < min || from > max) hi = -1;
        continue;
      }
      const t1 = (min - from) / d;
      const t2 = (max - from) / d;
      lo = Math.max(lo, Math.min(t1, t2));
      hi = Math.min(hi, Math.max(t1, t2));
    }
    if (lo < hi) spans.push([lo, hi]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  const merged: Array<[number, number]> = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

function polylineLength(pts: readonly number[]): number {
  let length = 0;
  for (let i = POINT_STRIDE; i + 1 < pts.length; i += POINT_STRIDE) {
    length += Math.hypot(pts[i] - pts[i - POINT_STRIDE], pts[i + 1] - pts[i + 1 - POINT_STRIDE]);
  }
  return length;
}
