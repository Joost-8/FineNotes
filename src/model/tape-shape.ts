/**
 * A circle, oval or box drawn with freehand cover tape, made into one tape
 * that covers all of it (discussion #612).
 *
 * The file has no new kind of tape for it. A box is a straight tape along
 * its longer side, as tall as the other. A circle or oval is a freehand tape along a small ring inside
 * it, so tall that its band reaches from the middle to the rim. So a version
 * of FineNotes from before this covers the area too (but its torn ends cut
 * deeper into a large box, and typed text can show in the middle of an oval),
 * and the lasso, the eraser and an export need to know nothing about it.
 *
 * PURE: no DOM, no Obsidian.
 */

import type { TapePt } from "./cover-tape";
import type { ShapeKind } from "./document";

const STRIDE = 3;

/** How far a box's corners may be from square, as the cosine of the angle (about 3 degrees). */
const SQUARE = 0.055;

/** A box's longer side over its shorter one, below which either could be its length. */
const NEAR_SQUARE = 1.2;

/** The band's half height, as a share of the shorter half axis: past half, so the middle is covered. */
const REACH = 0.55;

/** How far the ring may stray from its curve between points, page px. */
const RING_TOLERANCE = 0.2;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The shape's points without the last, which closes it on the first. */
function cornersOf(pts: readonly number[]): TapePt[] {
  const out: TapePt[] = [];
  for (let i = 0; i + 1 < pts.length; i += STRIDE) out.push({ x: pts[i], y: pts[i + 1] });
  const a = out[0];
  const b = out[out.length - 1];
  if (out.length > 1 && Math.hypot(a.x - b.x, a.y - b.y) < 0.5) out.pop();
  return out;
}

/** The tape that covers a box and `round` page px round it; null when its corners are not square. */
function filledBox(corners: readonly TapePt[], round: number): FilledTape | null {
  if (corners.length !== 4) return null;
  const side = (i: number): TapePt => ({
    x: corners[(i + 1) % 4].x - corners[i].x,
    y: corners[(i + 1) % 4].y - corners[i].y,
  });
  let long = side(0);
  let short = side(1);
  const l = Math.hypot(long.x, long.y);
  const s = Math.hypot(short.x, short.y);
  if (!(l > 0) || !(s > 0)) return null;
  for (let i = 0; i < 4; i++) {
    const p = side(i);
    const q = side((i + 1) % 4);
    const cos = (p.x * q.x + p.y * q.y) / (Math.hypot(p.x, p.y) * Math.hypot(q.x, q.y));
    if (!(Math.abs(cos) <= SQUARE)) return null;
  }
  // Laid along its longer side, as a strip is; a box near square along the
  // side nearest level. From left to right, or down.
  let w = l;
  let h = s;
  const square = Math.max(l, s) < NEAR_SQUARE * Math.min(l, s);
  if (square ? Math.abs(short.x) / s > Math.abs(long.x) / l : s > l) {
    [long, short] = [short, long];
    [w, h] = [s, l];
  }
  const turn = (Math.abs(long.x) > w * SQUARE ? long.x : long.y) < 0 ? -1 : 1;
  const ux = (turn * long.x) / w;
  const uy = (turn * long.y) / w;
  const cx = corners.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = corners.reduce((sum, p) => sum + p.y, 0) / 4;
  const reach = w / 2 + round;
  return {
    pts: [
      round2(cx - ux * reach),
      round2(cy - uy * reach),
      0.5,
      round2(cx + ux * reach),
      round2(cy + uy * reach),
      0.5,
    ],
    size: round2(h + 2 * round),
  };
}

/** The tape that covers the oval through `ring` and `round` page px round it. */
function filledOval(ring: readonly TapePt[], round: number): FilledTape | null {
  if (ring.length < 8) return null;
  const n = ring.length;
  const cx = ring.reduce((sum, p) => sum + p.x, 0) / n;
  const cy = ring.reduce((sum, p) => sum + p.y, 0) / n;
  // The points are even in the oval's own angle, so their spread is its axes.
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const p of ring) {
    xx += (p.x - cx) ** 2;
    yy += (p.y - cy) ** 2;
    xy += (p.x - cx) * (p.y - cy);
  }
  const middle = (xx + yy) / n;
  const split = Math.hypot((xx - yy) / n, (2 * xy) / n);
  const a = Math.sqrt(middle + split) + round;
  const b = Math.sqrt(Math.max(0, middle - split)) + round;
  if (!(b > 0) || !Number.isFinite(a)) return null;
  const turn = Math.atan2(2 * xy, xx - yy) / 2;
  const half = b * REACH;
  const steps = Math.min(
    96,
    Math.max(24, Math.ceil(Math.PI / Math.acos(1 - Math.min(0.5, RING_TOLERANCE / (a - half))))),
  );
  const pts: number[] = [];
  // One step past the start, so the band has no cut where it closes.
  for (let i = 0; i <= steps + 1; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const x = (a - half) * Math.cos(t);
    const y = (b - half) * Math.sin(t);
    pts.push(
      round2(cx + x * Math.cos(turn) - y * Math.sin(turn)),
      round2(cy + x * Math.sin(turn) + y * Math.cos(turn)),
      0.5,
    );
  }
  return { pts, size: round2(half * 2) };
}

/** A tape's points and height. */
export interface FilledTape {
  pts: number[];
  size: number;
}

/**
 * The tape that covers the whole of a recognised shape (`kind` and its clean
 * `pts`, page px) drawn with a tape `size` tall: out to where that tape's
 * outer edge ran, so nothing it already covered shows again. Null for every
 * other kind, which stays freehand tape.
 */
export function filledTape(
  kind: ShapeKind,
  pts: readonly number[],
  size: number,
): FilledTape | null {
  if (!pts.every(Number.isFinite) || !(size >= 0)) return null;
  const corners = cornersOf(pts);
  if (kind === "rect") return filledBox(corners, size / 2);
  if (kind === "circle" || kind === "ellipse") return filledOval(corners, size / 2);
  return null;
}
