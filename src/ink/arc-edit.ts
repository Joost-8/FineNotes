/**
 * Editing an open curve (an arc drawn and held) by three points, as
 * Goodnotes does (FineNotes#556): a ring on each end and one in the middle.
 *
 * Dragging a ring carries the whole curve with it: the curve is mapped by
 * the one affine map that takes the three rings to where they are now. So a
 * curve stays one smooth curve, and one whose middle is as far from both
 * ends is the same on both sides, which a graph needs and which bending a
 * stretch at a time could not give.
 *
 * A small dot half way along each side adds a bend: the curve becomes a
 * `path` through five bend points (`ink/connector-edit`), each on its own.
 *
 * PURE: no DOM. Outputs are fresh arrays.
 */

import { POINT_STRIDE } from "../model/document";
import { type HandleLook, type Pt, splinePoints } from "./connector-edit";

/** The handles of an open curve, in order along it: end, dot, middle, dot, end. */
export const ARC_LOOKS: readonly HandleLook[] = ["ring", "dot", "ring", "dot", "ring"];
const FIRST = 0;
const MIDDLE = 2;
const LAST = 4;

/**
 * The rings' triangle is never flatter than this, page px: from a flat one
 * there is no way back to a curve.
 */
const MIN_HEIGHT = 4;

/**
 * No point of the curve moves more than this many times as far as the ring
 * dragged. A drawn arc stays under 1.5; a nearly closed one, its ends side by
 * side, would fling its far side off the page.
 */
const MAX_WEIGHT = 2.5;

/** This near the spot that makes both sides the same, a ring goes there: screen px. */
const EVEN_PX = 8;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Where the five handles of the open curve `pts` sit (x, y, …): evenly by
 * sample, between two samples where it falls there, so the middle of a curve
 * with an even number of samples is its middle. Null when three points cannot
 * carry the curve: it is too flat, or its ends nearly meet.
 */
export function arcHandlesAt(pts: readonly number[]): number[] | null {
  const last = Math.floor(pts.length / POINT_STRIDE) - 1;
  if (last < 4) return null;
  const at: number[] = [];
  for (let k = 0; k < ARC_LOOKS.length; k++) {
    const t = (k * last) / (ARC_LOOKS.length - 1);
    const i = Math.min(last - 1, Math.floor(t));
    const f = t - i;
    for (const axis of [0, 1]) {
      const a = pts[i * POINT_STRIDE + axis];
      at.push(a + (pts[(i + 1) * POINT_STRIDE + axis] - a) * f);
    }
  }
  if (!at.every(Number.isFinite)) return null;
  const rings = ringsOf(at);
  if (height(rings) < MIN_HEIGHT) return null;
  for (let i = 0; i + 1 < pts.length; i += POINT_STRIDE) {
    const weights = weightsOf(rings, { x: pts[i], y: pts[i + 1] });
    if (weights.some((w) => Math.abs(w) > MAX_WEIGHT)) return null;
  }
  return at;
}

/** How much of each ring's move `p` takes: its barycentric weights in their triangle. */
function weightsOf([a, m, b]: [Pt, Pt, Pt], p: Pt): [number, number, number] {
  const area = cross(a, m, b);
  const wb = cross(a, m, p) / area;
  const wm = cross(a, p, b) / area;
  return [1 - wb - wm, wm, wb];
}

function pointAt(at: readonly number[], handle: number): Pt {
  return { x: at[handle * 2], y: at[handle * 2 + 1] };
}

function ringsOf(at: readonly number[]): [Pt, Pt, Pt] {
  return [pointAt(at, FIRST), pointAt(at, MIDDLE), pointAt(at, LAST)];
}

/** Twice the signed area of the triangle `a`, `m`, `b`. */
function cross(a: Pt, m: Pt, b: Pt): number {
  return (m.x - a.x) * (b.y - a.y) - (m.y - a.y) * (b.x - a.x);
}

/** The least height of the triangle: 0 when its points are in line, or two are one. */
function height([a, m, b]: [Pt, Pt, Pt]): number {
  const longest = Math.max(
    Math.hypot(m.x - a.x, m.y - a.y),
    Math.hypot(b.x - m.x, b.y - m.y),
    Math.hypot(b.x - a.x, b.y - a.y),
  );
  return longest > 0 ? Math.abs(cross(a, m, b)) / longest : 0;
}

/**
 * The curve `pts` with handle `handle` of `at` moved to `to`, and whether it
 * is still the `arc` it was or a `path` with a bend of its own. Null when
 * the three rings would come to lie in line.
 */
export function dragArc(
  pts: readonly number[],
  at: readonly number[],
  handle: number,
  to: Pt,
): { pts: number[]; bent: boolean } | null {
  if (handle !== FIRST && handle !== MIDDLE && handle !== LAST) {
    const knots = ARC_LOOKS.map((_, h) => (h === handle ? to : pointAt(at, h))).map((p) => ({
      x: round2(p.x),
      y: round2(p.y),
    }));
    return { pts: splinePoints(knots, pts[2] ?? 0.5), bent: true };
  }
  const old = ringsOf(at);
  const now: [Pt, Pt, Pt] = [...old];
  now[handle / 2] = to;
  if (height(old) === 0 || height(now) < MIN_HEIGHT) return null;
  const out = pts.slice();
  for (let i = 0; i + 1 < pts.length; i += POINT_STRIDE) {
    const p = { x: pts[i], y: pts[i + 1] };
    const w = weightsOf(old, p)[handle / 2];
    // The other two rings stay to the last digit.
    if (Math.abs(w) < 1e-9) continue;
    out[i] = round2(p.x + (to.x - old[handle / 2].x) * w);
    out[i + 1] = round2(p.y + (to.y - old[handle / 2].y) * w);
  }
  return { pts: out, bent: false };
}

/**
 * Where a ring dragged to `p` makes the curve the same on both sides, when
 * that is near (`unit` is one screen px, in page px): the middle as far from both ends, or an
 * end straight across from the other, level or upright. Null when it is not
 * near, or for a dot.
 */
export function evenSpot(at: readonly number[], handle: number, p: Pt, unit: number): Pt | null {
  const [a, m, b] = ringsOf(at);
  const spots: Pt[] = [];
  if (handle === MIDDLE) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    if (length2 === 0) return null;
    const off = ((p.x - (a.x + b.x) / 2) * dx + (p.y - (a.y + b.y) / 2) * dy) / length2;
    spots.push({ x: p.x - off * dx, y: p.y - off * dy });
  } else if (handle === FIRST || handle === LAST) {
    const other = handle === FIRST ? b : a;
    spots.push({ x: other.x, y: 2 * m.y - other.y }, { x: 2 * m.x - other.x, y: other.y });
  }
  let best: Pt | null = null;
  let near = EVEN_PX * unit;
  for (const spot of spots) {
    const d = Math.hypot(spot.x - p.x, spot.y - p.y);
    if (d <= near) {
      best = spot;
      near = d;
    }
  }
  return best;
}
