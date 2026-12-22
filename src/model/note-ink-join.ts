/**
 * Lines and arrows that hold on to a shape in a text note's drawing: an end
 * drawn at a shape's outline lands on it, and goes along when the shape is
 * moved or sized. Nothing about it is kept in the file: an end that lies on
 * an outline is joined to it, so it works for every drawing made before, and
 * a line pulled away is simply free again. PURE.
 */

import { arrowPoints, isClosedKind } from "../ink/shape-geometry";
import type { Pt } from "../ink/shape-side-resize";
import { POINT_STRIDE, strokeBounds, type Stroke } from "./document";
import { INK_MAX_HEIGHT, INK_WIDTH } from "./text-note";

type Strokes = readonly Stroke[];

/** How near an outline an end is pulled onto it, and how near it counts as joined, section units. */
const LAND_REACH = 10;
const JOIN_REACH = 12;

const round2 = (v: number): number => Math.round(v * 100) / 100;

function isLine(stroke: Stroke): boolean {
  if (stroke.shape === "arrow") return stroke.pts.length >= 2 * POINT_STRIDE;
  return stroke.shape === "line" && stroke.pts.length === 2 * POINT_STRIDE;
}

/** A line's two ends: an arrow's are its tail and its tip. */
function endsOf(pts: readonly number[]): [Pt, Pt] {
  return [
    { x: pts[0], y: pts[1] },
    { x: pts[POINT_STRIDE], y: pts[POINT_STRIDE + 1] },
  ];
}

function withEnds(stroke: Stroke, [from, to]: readonly [Pt, Pt]): Stroke {
  // Two ends in one place are no line: it stays as it was.
  if (Math.hypot(from.x - to.x, from.y - to.y) < 4) return stroke;
  const points = stroke.shape === "arrow" ? arrowPoints(from, to) : [from, to];
  const pressure = stroke.pts[2] ?? 0.5;
  return { ...stroke, pts: points.flatMap((p) => [round2(p.x), round2(p.y), pressure]) };
}

/** The point of a closed shape's outline nearest to `p`, and how far it is. */
function nearestOn(shape: Stroke, p: Pt): { at: Pt; far: number } {
  const { pts } = shape;
  const count = Math.floor(pts.length / POINT_STRIDE);
  let at = p;
  let far = Infinity;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const ax = pts[i * POINT_STRIDE];
    const ay = pts[i * POINT_STRIDE + 1];
    const dx = pts[j * POINT_STRIDE] - ax;
    const dy = pts[j * POINT_STRIDE + 1] - ay;
    const span = dx * dx + dy * dy;
    const t = span > 0 ? ((p.x - ax) * dx + (p.y - ay) * dy) / span : 0;
    const k = Math.max(0, Math.min(1, t));
    const x = ax + dx * k;
    const y = ay + dy * k;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < far) {
      far = d;
      at = { x, y };
    }
  }
  return { at, far };
}

/** The closed shape whose outline is nearest to `p`, within `reach`. */
function shapeAt(strokes: Strokes, p: Pt, reach: number): { shape: Stroke; at: Pt } | null {
  let best: { shape: Stroke; at: Pt } | null = null;
  let least = reach;
  for (const shape of strokes) {
    if (!shape.shape || !isClosedKind(shape.shape)) continue;
    const near = nearestOn(shape, p);
    if (near.far > least) continue;
    least = near.far;
    best = { shape, at: near.at };
  }
  return best;
}

/** A line or an arrow with its ends (or the one given) on the outlines they come close to. */
export function landed(strokes: Strokes, line: Stroke, only?: 0 | 1): Stroke {
  if (!isLine(line)) return line;
  const ends = endsOf(line.pts);
  const on = ends.map((p, i) =>
    only === undefined || only === i ? shapeAt(strokes, p, LAND_REACH) : null,
  );
  if (!on[0] && !on[1]) return line;
  return withEnds(line, [on[0]?.at ?? ends[0], on[1]?.at ?? ends[1]]);
}

/** The lines with an end on one of the picked shapes, and which shape holds each end. */
export type Joins = ReadonlyMap<string, readonly [string | null, string | null]>;

export function joinsTo(strokes: Strokes, ids: ReadonlySet<string>): Joins {
  const out = new Map<string, readonly [string | null, string | null]>();
  for (const line of strokes) {
    // A line that is picked itself goes as it is told to.
    if (ids.has(line.id) || !isLine(line)) continue;
    const [from, to] = endsOf(line.pts).map((p) => {
      const id = shapeAt(strokes, p, JOIN_REACH)?.shape.id;
      return id !== undefined && ids.has(id) ? id : null;
    });
    if (from !== null || to !== null) out.set(line.id, [from, to]);
  }
  return out;
}

/** `after` with the joined ends where they were on their shapes, as the shapes lie now. */
export function followed(before: Strokes, after: Strokes, joins: Joins): Stroke[] {
  if (joins.size === 0) return after.slice();
  const was = new Map(before.map((s) => [s.id, s]));
  const now = new Map(after.map((s) => [s.id, s]));
  const carried = (p: Pt, id: string | null): Pt => {
    const from = id === null ? null : strokeBounds(was.get(id) as Stroke);
    const to = id === null ? null : strokeBounds(now.get(id) as Stroke);
    if (!from || !to) return p;
    const along = (v: number, a: number, b: number, c: number, d: number): number =>
      b - a > 0.01 ? c + ((v - a) * (d - c)) / (b - a) : v - a + c;
    const x = along(p.x, from.minX, from.maxX, to.minX, to.maxX);
    const y = along(p.y, from.minY, from.maxY, to.minY, to.maxY);
    return {
      x: Math.max(0, Math.min(INK_WIDTH, x)),
      y: Math.max(0, Math.min(INK_MAX_HEIGHT, y)),
    };
  };
  return after.map((line) => {
    const held = joins.get(line.id);
    if (!held) return line;
    const [from, to] = endsOf(line.pts);
    return withEnds(line, [carried(from, held[0]), carried(to, held[1])]);
  });
}
