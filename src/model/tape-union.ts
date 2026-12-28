/**
 * The outline round several cover tapes that touch, or round one that runs
 * over itself (discussion #612): the closed loops round everything they
 * cover, with no line where one lies on another.
 *
 * Read off a grid of distances to the tapes (marching squares), so it holds
 * for any mix of strips and freehand bands: each loop is closed, none cross,
 * and a point is covered when an odd number of loops go round it. Straight
 * edges come out exact; a corner is cut by less than a grid step.
 *
 * PURE: no DOM, no Obsidian.
 */

import { type TapePt, isFreehandTape, simplifyPath, tapeEnds, tapePath } from "./cover-tape";
import type { Stroke } from "./document";

/** What of a tape its shape is made of. */
export type TapeGeometry = Pick<Stroke, "pts" | "size">;

/** An area, page px. */
export interface TapeBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Tapes this near each other touch, page px (0.4 mm): a hair of paper between two strips is no gap. */
export const TAPE_TOUCH_GAP = 2;

/** How far the loops stand outside the tapes, so a gap of {@link TAPE_TOUCH_GAP} closes. */
const GROWN = 1.25;

/** The grid's finest and coarsest step, page px. */
const STEP = 2;
const MAX_STEP = 8;

/** The most grid points one outline takes; past it the step grows. */
const MAX_CELLS = 450_000;

/** How far a loop may stray from the grid's own outline when its points are thinned, page px. */
const THIN = 0.15;

/** One stretch of a tape's band: from `a` to `b`, `half` either side, cut square at the tape's own ends. */
interface Stretch {
  ax: number;
  ay: number;
  ux: number;
  uy: number;
  length: number;
  half: number;
  first: boolean;
  last: boolean;
}

function stretchesOf(tape: TapeGeometry): Stretch[] {
  const half = tape.size / 2;
  if (!(half > 0)) return [];
  let path = tapePath(tape.pts);
  if (!path) {
    const ends = tapeEnds(tape.pts);
    if (!ends) return [];
    const { a, b } = ends;
    // Both ends on one spot: the level square `tapeCorners` draws.
    path =
      Math.hypot(b.x - a.x, b.y - a.y) < 1e-6
        ? [
            { x: a.x - half, y: a.y },
            { x: a.x + half, y: a.y },
          ]
        : [a, b];
  }
  const out: Stretch[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i];
    const b = path[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    out.push({
      ax: a.x,
      ay: a.y,
      ux: (b.x - a.x) / length,
      uy: (b.y - a.y) / length,
      length,
      half,
      first: i === 0,
      last: i + 2 === path.length,
    });
  }
  return out;
}

/** How far (`x`, `y`) is outside a stretch, page px; negative inside it. */
function outsideBy(s: Stretch, x: number, y: number): number {
  const dx = x - s.ax;
  const dy = y - s.ay;
  const along = dx * s.ux + dy * s.uy;
  const across = Math.abs(dy * s.ux - dx * s.uy);
  const past = along < 0 ? -along : along > s.length ? along - s.length : 0;
  // Round where the band bends, square where the tape ends.
  let d = (past === 0 ? across : Math.hypot(across, past)) - s.half;
  if (s.first) d = Math.max(d, -along);
  if (s.last) d = Math.max(d, along - s.length);
  return d;
}

function boxOf(s: Stretch, by: number): TapeBox {
  const bx = s.ax + s.ux * s.length;
  const y = s.ay + s.uy * s.length;
  const r = s.half + by;
  return {
    minX: Math.min(s.ax, bx) - r,
    minY: Math.min(s.ay, y) - r,
    maxX: Math.max(s.ax, bx) + r,
    maxY: Math.max(s.ay, y) + r,
  };
}

/**
 * The loops round everything `tapes` cover, page px, within `region` when
 * one is given (a loop then runs along its edge). Fill or clip them
 * even-odd. Null when the area is too large for a fine enough grid; the
 * tapes are then drawn one by one.
 */
export function tapeOutline(tapes: readonly TapeGeometry[], region?: TapeBox): TapePt[][] | null {
  const stretches = tapes.flatMap(stretchesOf);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of stretches) {
    const b = boxOf(s, GROWN);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  if (region) {
    minX = Math.max(minX, region.minX);
    minY = Math.max(minY, region.minY);
    maxX = Math.min(maxX, region.maxX);
    maxY = Math.min(maxY, region.maxY);
  }
  if (!Number.isFinite(maxX - minX) || !(maxX > minX) || !(maxY > minY)) return [];
  const step = Math.max(STEP, Math.sqrt(((maxX - minX) * (maxY - minY)) / MAX_CELLS));
  if (step > MAX_STEP) return null;

  // One ring of points round it all stays outside, so every loop closes.
  const cols = Math.ceil((maxX - minX) / step) + 3;
  const rows = Math.ceil((maxY - minY) / step) + 3;
  const x0 = minX - step;
  const y0 = minY - step;
  const far = step * 2;
  const field = new Float32Array(cols * rows).fill(far);
  for (const s of stretches) {
    const b = boxOf(s, GROWN + far);
    const c0 = Math.max(1, Math.ceil((b.minX - x0) / step));
    const c1 = Math.min(cols - 2, Math.floor((b.maxX - x0) / step));
    const r0 = Math.max(1, Math.ceil((b.minY - y0) / step));
    const r1 = Math.min(rows - 2, Math.floor((b.maxY - y0) / step));
    for (let r = r0; r <= r1; r++) {
      const y = y0 + r * step;
      for (let c = c0; c <= c1; c++) {
        const d = outsideBy(s, x0 + c * step, y) - GROWN;
        const at = r * cols + c;
        if (d < field[at]) field[at] = d;
      }
    }
  }
  return trace(field, cols, rows)
    .map((loop) => loop.map((p) => ({ x: x0 + p.x * step, y: y0 + p.y * step })))
    .map(thinned);
}

/** A closed loop with the points it can do without left out. */
function thinned(loop: TapePt[]): TapePt[] {
  // Cut in two at the point furthest from the first: a loop has no ends to hold on to.
  let cut = 0;
  let best = -1;
  loop.forEach((p, i) => {
    const d = Math.hypot(p.x - loop[0].x, p.y - loop[0].y);
    if (d > best) {
      best = d;
      cut = i;
    }
  });
  const there = simplifyPath(loop.slice(0, cut + 1), THIN);
  const back = simplifyPath([...loop.slice(cut), loop[0]], THIN);
  return [...there, ...back.slice(1, -1)];
}

/**
 * The closed loops where `field` crosses zero, in grid units. Each crossing
 * is a grid edge, named by the point it starts at and whether it runs down;
 * each cell joins the crossings on its sides, the inside always on the same
 * hand, so following them from any crossing comes back to it.
 */
function trace(field: Float32Array, cols: number, rows: number): TapePt[][] {
  const across = (c: number, r: number): number => (r * cols + c) * 2;
  const down = (c: number, r: number): number => (r * cols + c) * 2 + 1;
  const next = new Map<number, number>();
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < cols; c++) {
      const i = r * cols + c;
      const tl = field[i] < 0;
      const tr = field[i + 1] < 0;
      const bl = field[i + cols] < 0;
      const br = field[i + cols + 1] < 0;
      if (tl === tr && tl === bl && tl === br) continue;
      const top = across(c, r);
      const bottom = across(c, r + 1);
      const left = down(c, r);
      const right = down(c + 1, r);
      // Walk the cell's sides clockwise: the outline enters where the walk
      // goes from outside to inside, and leaves where it goes back out.
      const walk: [boolean, boolean, number][] = [
        [tl, tr, top],
        [tr, br, right],
        [br, bl, bottom],
        [bl, tl, left],
      ];
      for (let k = 0; k < 4; k++) {
        const [from, to, side] = walk[k];
        if (from || !to) continue;
        for (let n = 1; n < 4; n++) {
          const [f, t, out] = walk[(k + n) % 4];
          if (f && !t) {
            next.set(out, side);
            break;
          }
        }
      }
    }
  }
  const at = (edge: number): TapePt => {
    const i = edge >> 1;
    const c = i % cols;
    const r = (i - c) / cols;
    const a = field[i];
    const b = field[(edge & 1) === 1 ? i + cols : i + 1];
    const t = a / (a - b);
    return (edge & 1) === 1 ? { x: c, y: r + t } : { x: c + t, y: r };
  };
  const loops: TapePt[][] = [];
  for (const start of next.keys()) {
    if (!next.has(start)) continue;
    const loop: TapePt[] = [];
    let edge: number | undefined = start;
    while (edge !== undefined) {
      loop.push(at(edge));
      const following: number | undefined = next.get(edge);
      next.delete(edge);
      edge = following !== undefined && next.has(following) ? following : undefined;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

/** How far along itself a tape must run before lying near itself is an overlap, in heights. */
const LOOP_BACK = 1.2;
/** How near its own middle line it must then come, in heights. */
const LOOP_NEAR = 0.95;

const selfOver = new WeakMap<readonly number[], { size: number; over: boolean }>();

/** Whether a freehand tape runs over itself: a rubbed area, a closed ring, a filled circle. */
export function tapeRunsOverItself(tape: TapeGeometry): boolean {
  if (!isFreehandTape(tape.pts)) return false;
  const known = selfOver.get(tape.pts);
  if (known && known.size === tape.size) return known.over;
  const path = tapePath(tape.pts) ?? [];
  const at: number[] = [0];
  for (let i = 1; i < path.length; i++) {
    at.push(at[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  }
  const over = path.some((p, i) => {
    for (let j = i + 2; j < path.length; j++) {
      if (at[j - 1] - at[i] < tape.size * LOOP_BACK) continue;
      if (toStretch(p, path[j - 1], path[j]) < tape.size * LOOP_NEAR) return true;
    }
    return false;
  });
  selfOver.set(tape.pts, { size: tape.size, over });
  return over;
}

function toStretch(p: TapePt, a: TapePt, b: TapePt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/** A stretch's four corners, and its two round ends where the band bends. */
interface Solid {
  corners: TapePt[];
  box: TapeBox;
}

const solids = new WeakMap<readonly number[], { size: number; list: Solid[]; box: TapeBox }>();

/** Sides of the ring standing in for a bend's round corner. */
const BEND_SIDES = 12;

function solidsOf(tape: TapeGeometry): { list: Solid[]; box: TapeBox } {
  const known = solids.get(tape.pts);
  if (known && known.size === tape.size) return known;
  const list: Solid[] = [];
  const box: TapeBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (corners: TapePt[]): void => {
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    const own = {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
    };
    list.push({ corners, box: own });
    box.minX = Math.min(box.minX, own.minX);
    box.minY = Math.min(box.minY, own.minY);
    box.maxX = Math.max(box.maxX, own.maxX);
    box.maxY = Math.max(box.maxY, own.maxY);
  };
  for (const s of stretchesOf(tape)) {
    const bx = s.ax + s.ux * s.length;
    const by = s.ay + s.uy * s.length;
    const nx = -s.uy * s.half;
    const ny = s.ux * s.half;
    add([
      { x: s.ax - nx, y: s.ay - ny },
      { x: bx - nx, y: by - ny },
      { x: bx + nx, y: by + ny },
      { x: s.ax + nx, y: s.ay + ny },
    ]);
    if (s.last) continue;
    add(
      Array.from({ length: BEND_SIDES }, (_, i) => {
        const angle = (i / BEND_SIDES) * 2 * Math.PI;
        return { x: bx + s.half * Math.cos(angle), y: by + s.half * Math.sin(angle) };
      }),
    );
  }
  const found = { size: tape.size, list, box };
  solids.set(tape.pts, found);
  return found;
}

/** The area a tape covers, page px; empty (`minX` past `maxX`) for a tape that covers none. */
export function tapeCoverBox(tape: TapeGeometry): TapeBox {
  return solidsOf(tape).box;
}

function near(a: TapeBox, b: TapeBox, gap: number): boolean {
  return (
    a.minX <= b.maxX + gap &&
    b.minX <= a.maxX + gap &&
    a.minY <= b.maxY + gap &&
    b.minY <= a.maxY + gap
  );
}

/** Whether a line parallel to a side of `a` keeps the two more than `gap` apart. */
function parted(a: readonly TapePt[], b: readonly TapePt[], gap: number): boolean {
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = a[(i + 1) % a.length];
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length < 1e-9) continue;
    const nx = (q.y - p.y) / length;
    const ny = -(q.x - p.x) / length;
    let aMax = -Infinity;
    let aMin = Infinity;
    let bMax = -Infinity;
    let bMin = Infinity;
    for (const c of a) {
      const d = c.x * nx + c.y * ny;
      aMax = Math.max(aMax, d);
      aMin = Math.min(aMin, d);
    }
    for (const c of b) {
      const d = c.x * nx + c.y * ny;
      bMax = Math.max(bMax, d);
      bMin = Math.min(bMin, d);
    }
    if (bMin - aMax > gap || aMin - bMax > gap) return true;
  }
  return false;
}

/** Whether two tapes touch: they overlap, or come within {@link TAPE_TOUCH_GAP}. */
export function tapesTouch(a: TapeGeometry, b: TapeGeometry): boolean {
  const one = solidsOf(a);
  const two = solidsOf(b);
  const gap = TAPE_TOUCH_GAP;
  if (!near(one.box, two.box, gap)) return false;
  for (const p of one.list) {
    if (!near(p.box, two.box, gap)) continue;
    for (const q of two.list) {
      if (!near(p.box, q.box, gap)) continue;
      if (!parted(p.corners, q.corners, gap) && !parted(q.corners, p.corners, gap)) return true;
    }
  }
  return false;
}
