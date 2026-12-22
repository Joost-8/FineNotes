/**
 * Editing an open curve (an arc drawn and held) by three points, as in
 * Goodnotes (FineNotes#556): a ring on each end and one in the middle.
 *
 * - **An end** bends its own side. The middle, the other side and the other
 *   end stay exactly where they are, so a graph's two halves are set one at
 *   a time.
 * - **The middle** carries both sides, the ends staying.
 * - **A small dot** half way along a side makes both sides fuller or flatter
 *   together, the other moving as its mirror image: the three rings stay.
 *
 * Every move is added in proportion to how far along its side a point is,
 * squared, so the curve never gets a corner at the middle and a parabola's
 * sides stay parabolas.
 *
 * When the middle is as far from one end as from the other, the curve is
 * made its own mirror image: a dragged end's side takes after the other, which
 * still does not move; the middle's meet half way. {@link evenSpot} pulls a
 * ring to such a place when it is dropped near one.
 *
 * PURE: no DOM. Outputs are fresh arrays.
 */

import { POINT_STRIDE } from "../model/document";
import { evenSides, mirrorImage } from "./bow-fit";
import type { HandleLook, Pt } from "./connector-edit";

/** The handles of an open curve, in order along it: end, dot, middle, dot, end. */
export const ARC_LOOKS: readonly HandleLook[] = ["ring", "dot", "ring", "dot", "ring"];
const FIRST = 0;
const MIDDLE = 2;
const LAST = 4;

/** This near the spot that makes both sides the same, a ring goes there: screen px. */
const EVEN_PX = 8;
/** The middle is as far from both ends when the distances differ by no more than rounding, page px. */
const SAME_PX = 0.03;
/** Ends nearer each other than this say nothing about which way the curve faces, page px. */
const MIN_CHORD = 1;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Where the five handles of the open curve `pts` sit (x, y, …): evenly by
 * sample, between two samples where it falls there, so the middle of a curve
 * with an even number of samples is its middle. Null when it has too few.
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
  return at.every(Number.isFinite) ? at : null;
}

function pointAt(at: readonly number[], handle: number): Pt {
  return { x: at[handle * 2], y: at[handle * 2 + 1] };
}

function ringsOf(at: readonly number[]): [Pt, Pt, Pt] {
  return [pointAt(at, FIRST), pointAt(at, MIDDLE), pointAt(at, LAST)];
}

/** The middle as far from one end as from the other, and the ends apart. */
function isEven([a, m, b]: readonly [Pt, Pt, Pt]): boolean {
  const difference = Math.hypot(m.x - a.x, m.y - a.y) - Math.hypot(m.x - b.x, m.y - b.y);
  return Math.abs(difference) <= SAME_PX && Math.hypot(b.x - a.x, b.y - a.y) >= MIN_CHORD;
}

/** The way the curve runs through its middle: along its ends when even, else as its samples there do. */
function throughMiddle(pts: readonly number[], rings: readonly [Pt, Pt, Pt]): Pt {
  const [a, , b] = rings;
  const last = pts.length / POINT_STRIDE - 1;
  const [i, j] = [
    (Math.ceil(last / 2) - 1) * POINT_STRIDE,
    (Math.floor(last / 2) + 1) * POINT_STRIDE,
  ];
  const d = isEven(rings)
    ? { x: b.x - a.x, y: b.y - a.y }
    : { x: pts[j] - pts[i], y: pts[j + 1] - pts[i + 1] };
  const len = Math.hypot(d.x, d.y);
  return len > 0 ? { x: d.x / len, y: d.y / len } : { x: 1, y: 0 };
}

/**
 * How much of handle `handle`'s move a point takes, `along` its curve from
 * -1 at the first end through 0 at the middle to 1 at the last; and whether
 * it takes the move's mirror image (the side across from a dot).
 */
function share(handle: number, along: number): { weight: number; mirrored: boolean } {
  const far = Math.abs(along);
  if (handle === MIDDLE) return { weight: 1 - far * far, mirrored: false };
  const own = handle < MIDDLE ? along < 0 : along > 0;
  if (handle === FIRST || handle === LAST) return { weight: own ? far * far : 0, mirrored: false };
  // 1 at the dot, none at the middle or the end.
  return { weight: 8 * far * far * (1 - far), mirrored: !own };
}

/** The curve `pts` with handle `handle` of `at` moved to `to`. */
export function dragArc(
  pts: readonly number[],
  at: readonly number[],
  handle: number,
  to: Pt,
): number[] {
  const count = Math.floor(pts.length / POINT_STRIDE);
  const last = count - 1;
  const from = pointAt(at, handle);
  const move = { x: to.x - from.x, y: to.y - from.y };
  const through = throughMiddle(pts, ringsOf(at));
  const back = 2 * (move.x * through.x + move.y * through.y);
  const mirror = { x: move.x - back * through.x, y: move.y - back * through.y };
  const out = pts.slice();
  for (let i = 0; i < count; i++) {
    const { weight, mirrored } = share(handle, (2 * i) / last - 1);
    // What does not move stays to the last digit.
    if (weight === 0) continue;
    const d = mirrored ? mirror : move;
    out[i * POINT_STRIDE] = round2(pts[i * POINT_STRIDE] + d.x * weight);
    out[i * POINT_STRIDE + 1] = round2(pts[i * POINT_STRIDE + 1] + d.y * weight);
  }
  const now = arcHandlesAt(out);
  if (!now || !isEven(ringsOf(now))) return out;
  const points: Pt[] = [];
  for (let i = 0; i < count; i++) {
    points.push({ x: out[i * POINT_STRIDE], y: out[i * POINT_STRIDE + 1] });
  }
  const image = handle === FIRST || handle === LAST ? mirrorImage(points) : evenSides(points);
  image.forEach((p, i) => {
    if ((handle === FIRST && 2 * i >= last) || (handle === LAST && 2 * i <= last)) return;
    out[i * POINT_STRIDE] = round2(p.x);
    out[i * POINT_STRIDE + 1] = round2(p.y);
  });
  return out;
}

/**
 * Where a ring dragged to `p` makes the curve the same on both sides, when
 * that is near (`unit` is one screen px, in page px): the middle as far from both ends, or an
 * end straight across from the other, level or upright. Null when it is not
 * near, or for a dot (which keeps both sides alike wherever it goes).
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
