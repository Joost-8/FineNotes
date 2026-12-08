/**
 * Goodnotes shapes as FineNotes shape strokes (FineNotes#442). Pure.
 *
 * What Goodnotes' shape recognition and its Shapes tool make is still a
 * stroke (kind 7), but its point data is empty: the shape is the stroke's
 * field 9, in Goodnotes units, before the stroke's lasso offset (field 6),
 * which moves it as it moves handwriting. Read from real notebooks and
 * checked against what Goodnotes drew of them (2026-12-08,
 * `tests/import/fixtures/README.md`):
 *
 * - `1`: a polyline, its points as repeated `{1: x, 2: y}`. Two points are a
 *   line; a closed one (its last point on its first) a triangle, a star or
 *   another polygon; an open one with corners an elbow.
 * - `2`: a quadratic curve, `{1: start, 2: control point, 3: end}`; further
 *   control and end points continue it.
 * - `3`: a rectangle, `{1: centre, 2: size}`, and a turn in radians (`3`)
 *   when it has one (assumed like the ellipse's; none seen turned).
 * - `4`: an ellipse, `{1: centre, 2: radii, 3: turn}`, the turn in radians
 *   with y down (a negative turn lifts the right end).
 * - `15`: the line's full width. `5` (`{2: 1}` on every shape seen) is not
 *   read.
 *
 * A field 9 with a shape this reader cannot read is reported as an
 * unreadable stroke ({@link hasShapeGeometry}).
 *
 * Every shape comes over in the layout `contracts/api.md` §2 gives its kind,
 * so it is a FineNotes shape like any drawn here: its points can be edited
 * and a closed one filled.
 */

import type { ShapeKind, Stroke } from "../model/document";
import { ELLIPSE_SEGMENTS, ellipsePoints } from "../ink/shape-geometry";
import { round2 } from "./import-types";
import { Message } from "./protobuf";

export interface GnPoint {
  x: number;
  y: number;
}

/** A shape in Goodnotes units: its kind, its outline and its line width. */
export interface GoodnotesShape {
  kind: ShapeKind;
  points: GnPoint[];
  /** The line's full width, when the shape records one. */
  width?: number;
}

/** A closed polyline's last point is its first, to within this (units). */
const CLOSED_GAP = 0.5;

/** Segments per piece of a curve: a `path` curve has at least 25 points. */
const CURVE_SEGMENTS = 32;

/** The shape a stroke's field 9 holds, or null when it holds none (a plain stroke). */
export function readShape(geometry: Message | undefined): GoodnotesShape | null {
  if (!geometry) return null;
  const shape =
    polyline(geometry.message(1)) ??
    curve(geometry.message(2)) ??
    rectangle(geometry.message(3)) ??
    ellipse(geometry.message(4));
  if (!shape) return null;
  const width = num(geometry, 15);
  if (width !== undefined && Number.isFinite(width) && width > 0) shape.width = width;
  return shape;
}

/**
 * Whether a stroke's field 9 holds a shape at all: a plain stroke's is
 * empty. One that does but that {@link readShape} cannot read is a shape this
 * reader does not know, to be reported, never dropped in silence.
 */
export function hasShapeGeometry(geometry: Message | undefined): boolean {
  return geometry?.fields.some((f) => f.field !== 5 && f.field !== 15) ?? false;
}

/** Every `{1: x, 2: y}` point among a message's fields, in order; null if any is unreadable. */
function points(message: Message | undefined): GnPoint[] | null {
  if (!message) return null;
  const out: GnPoint[] = [];
  for (const field of message.fields) {
    if (field.wire !== 2 || !field.bytes) return null;
    const point = pointOf(field.bytes);
    if (!point) return null;
    out.push(point);
  }
  return out;
}

/** A `{1: x, 2: y}` point, or null. */
function pointOf(bytes: Uint8Array): GnPoint | null {
  let parsed: Message;
  try {
    parsed = Message.parse(bytes);
  } catch {
    return null;
  }
  // A coordinate of 0 is left out of the file, as the offset's are.
  const x = num(parsed, 1) ?? 0;
  const y = num(parsed, 2) ?? 0;
  return Number.isFinite(x + y) ? { x, y } : null;
}

function polyline(message: Message | undefined): GoodnotesShape | null {
  const pts = points(message);
  if (!pts || pts.length < 2) return null;
  if (pts.length === 2) return { kind: "line", points: pts };
  const first = pts[0];
  const last = pts[pts.length - 1];
  const closed = pts.length >= 4 && Math.hypot(last.x - first.x, last.y - first.y) <= CLOSED_GAP;
  if (!closed) return { kind: "path", points: pts };
  // The layout repeats the first point exactly.
  const ring = [...pts.slice(0, -1), { ...first }];
  return { kind: ring.length === 4 ? "triangle" : "polygon", points: ring };
}

function curve(message: Message | undefined): GoodnotesShape | null {
  const pts = points(message);
  if (!pts || pts.length < 3 || pts.length % 2 === 0) return null;
  const out: GnPoint[] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i += 2) {
    const [from, control, to] = [pts[i - 1], pts[i], pts[i + 1]];
    for (let s = 1; s <= CURVE_SEGMENTS; s++) {
      const t = s / CURVE_SEGMENTS;
      const u = 1 - t;
      out.push({
        x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
        y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
      });
    }
  }
  return { kind: "path", points: out };
}

/** A centre, a size or radii, and a turn: `{1: centre, 2: size, 3: turn}`. */
function frame(
  message: Message | undefined,
): { cx: number; cy: number; w: number; h: number; turn: number } | null {
  if (!message) return null;
  // A centre on the page's edge leaves its 0 out; a size of 0 is no shape.
  const centre = message.message(1);
  const size = message.message(2);
  const cx = num(centre, 1) ?? 0;
  const cy = num(centre, 2) ?? 0;
  const w = num(size, 1) ?? 0;
  const h = num(size, 2) ?? 0;
  if (!Number.isFinite(cx + cy) || !(w > 0 && h > 0 && Number.isFinite(w + h))) return null;
  const turn = num(message, 3);
  return { cx, cy, w, h, turn: turn !== undefined && Number.isFinite(turn) ? turn : 0 };
}

function rectangle(message: Message | undefined): GoodnotesShape | null {
  const f = frame(message);
  if (!f) return null;
  const cos = Math.cos(f.turn);
  const sin = Math.sin(f.turn);
  // From the top-left corner, clockwise, closed: as the Shape tool lays one out.
  const corners: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ];
  const pts = corners.map(([sx, sy]) => {
    const u = (sx * f.w) / 2;
    const v = (sy * f.h) / 2;
    return { x: f.cx + u * cos - v * sin, y: f.cy + u * sin + v * cos };
  });
  return { kind: "rect", points: pts };
}

function ellipse(message: Message | undefined): GoodnotesShape | null {
  const f = frame(message);
  if (!f) return null;
  // From the top, clockwise, like the Shape tool's ellipse.
  const pts = ellipsePoints(f.cx, f.cy, f.w, f.h, f.turn, -Math.PI / 2, 1, ELLIPSE_SEGMENTS);
  return { kind: "ellipse", points: pts };
}

/** How a shape is placed: page px per unit, the lasso offset, and the stroke's own look. */
export interface ShapePlacement {
  id: string;
  /** Page px per Goodnotes unit. */
  k: number;
  dx: number;
  dy: number;
  color: string;
  tool: "pen" | "highlighter";
  /** The width to draw at when the shape records none, in units. */
  fallbackWidth: number;
}

/** A shape as one FineNotes shape stroke, in page px. */
export function shapeStroke(shape: GoodnotesShape, at: ShapePlacement): Stroke {
  const pts: number[] = [];
  for (const p of shape.points) {
    pts.push(round2((p.x + at.dx) * at.k), round2((p.y + at.dy) * at.k), SHAPE_PRESSURE);
  }
  return {
    id: at.id,
    color: at.color,
    size: round2(Math.max(0.1, (shape.width ?? at.fallbackWidth) * at.k)),
    tool: at.tool,
    pts,
    shape: shape.kind,
  };
}

/** A shape has no pressure; this draws it at its full width. */
const SHAPE_PRESSURE = 0.5;

/** A number stored either as a float or as a varint. */
function num(message: Message | undefined, field: number): number | undefined {
  return message?.float(field) ?? message?.double(field) ?? message?.int(field);
}
