/**
 * How a cover tape (`model/cover-tape`) is painted, in whatever space `ctx`
 * is in (page space everywhere it is used).
 *
 * Covered, it is a strip of masking tape: opaque in its colour, with faint
 * fibres along it and torn ends, so it reads as something laid on the page
 * and not as ink. Revealed (in the view only, never in a file or an export),
 * it is a faint wash of its colour inside a dashed outline: what is under it
 * shows, and so does where the tape is, to tap it covered again. A freehand
 * tape is the same strip bent along its path: the canvas strokes it with
 * square ends and round joins, and its torn teeth reach past each end.
 * Tapes that touch are one piece (`model/tape-groups`): one fill, one wash
 * and one outline, with level fibres and no line between them.
 *
 * Draws with canvas calls only (no `Path2D`), so the tests' stand-in context
 * records it.
 */

import {
  TOOTH_DEPTH,
  isTape,
  offsetPath,
  tapeCorners,
  tapePath,
  tapePolygon,
} from "../model/cover-tape";
import type { Stroke } from "../model/document";
import {
  type GroupedTape,
  groupBox,
  groupOutline,
  paintedGroups,
  tapeGroups,
} from "../model/tape-groups";
import { nightColor } from "./night";

/** Teeth along each torn end, at least; a tall tape gets more. */
const MIN_TEETH = 5;
/** The fibres' spacing across the tape, as a share of its height. */
const FIBRE_STEP = 0.22;
/** The most a tape's teeth, fibres and dashes grow with its height, page px: the thickest preset. */
const MAX_GRAIN = 72;
/** A revealed tape's wash, 0..1. */
const REVEALED_WASH = 0.16;

export interface TapeLook {
  /** Shown through (this session's view only). */
  revealed?: boolean;
  /** On a night page (`./night`): the colour is shown as the night shows ink. */
  night?: boolean;
  /** Times the outline's width, so it stays a hairline at any zoom: page px per device px. */
  hairline?: number;
}

/** The height a tape's teeth, fibres and dashes are measured by, so a filled box looks like a circle. */
function grainOf(size: number): number {
  return Math.min(MAX_GRAIN, size);
}

/** A point, page px. */
interface P {
  x: number;
  y: number;
}

function lerp(a: P, b: P, t: number): P {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/**
 * The tape's outline, its two long edges straight and its ends torn: the
 * points round it, from the first corner. `corners` is `tapeCorners`' order
 * (a-left, b-left, b-right, a-right).
 */
export function tornOutline(corners: readonly P[], size: number): P[] {
  const [al, bl, br, ar] = corners;
  const teeth = Math.max(MIN_TEETH, Math.round(size / 8));
  const depth = grainOf(size) * TOOTH_DEPTH;
  // Inward along the tape, at each end.
  const length = Math.hypot(bl.x - al.x, bl.y - al.y) || 1;
  const ux = (bl.x - al.x) / length;
  const uy = (bl.y - al.y) / length;
  const bite = Math.min(depth, length / 4);
  const torn = (from: P, to: P, inward: number): P[] => {
    const out: P[] = [];
    for (let i = 1; i < teeth * 2; i++) {
      const p = lerp(from, to, i / (teeth * 2));
      const d = i % 2 === 1 ? bite * inward : 0;
      out.push({ x: p.x + ux * d, y: p.y + uy * d });
    }
    return out;
  };
  return [al, bl, ...torn(bl, br, -1), br, ar, ...torn(ar, al, 1)];
}

function tracePolygon(ctx: CanvasRenderingContext2D, points: readonly P[]): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

/**
 * Paint a tape from its stored points (first and last: the middles of its
 * ends) and height `size`, in `color`. Nothing for a tape with no points or
 * no height.
 */
export function paintTape(
  ctx: CanvasRenderingContext2D,
  pts: readonly number[],
  size: number,
  color: string,
  look: TapeLook = {},
): void {
  const path = tapePath(pts);
  if (path) {
    if (size > 0) paintFreehand(ctx, path, size, color, look);
    return;
  }
  const corners = tapeCorners(pts, size);
  if (!corners) return;
  const fill = look.night ? nightColor(color) : color;
  const outline = tornOutline(corners, size);
  const grain = grainOf(size);
  ctx.save();
  if (look.revealed) {
    tracePolygon(ctx, corners);
    ctx.globalAlpha *= REVEALED_WASH;
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.globalAlpha /= REVEALED_WASH;
    ctx.strokeStyle = fill;
    ctx.lineWidth = Math.max(1.5 * (look.hairline ?? 1), grain * 0.04);
    ctx.setLineDash([grain * 0.18, grain * 0.12]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    return;
  }
  tracePolygon(ctx, outline);
  ctx.fillStyle = fill;
  ctx.fill();
  // Fibres: a few faint lines along the tape, inside it.
  ctx.clip();
  ctx.strokeStyle = look.night ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.07)";
  ctx.lineWidth = Math.max(0.5, grain * 0.03);
  const [al, bl, br, ar] = corners;
  ctx.beginPath();
  const step = (FIBRE_STEP * grain) / size;
  for (let t = step / 2; t < 1; t += step) {
    const from = lerp(al, ar, t);
    const to = lerp(bl, br, t);
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
  }
  ctx.stroke();
  ctx.restore();
}

/** The loops of a group's outline as one path, filled and clipped even-odd. */
function traceLoops(ctx: CanvasRenderingContext2D, loops: readonly (readonly P[])[]): void {
  ctx.beginPath();
  for (const loop of loops) {
    loop.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  }
}

/**
 * Paint tapes that act as one (`model/tape-groups`), all of one colour: one
 * piece of tape, whatever strips and strokes it was laid with. A tape on its
 * own is drawn as {@link paintTape} draws it.
 */
export function paintTapeGroup(
  ctx: CanvasRenderingContext2D,
  group: readonly GroupedTape[],
  look: TapeLook = {},
): void {
  const loops = groupOutline(group);
  if (!loops || loops.length === 0) {
    for (const tape of group) paintTape(ctx, tape.pts, tape.size, tape.color, look);
    return;
  }
  const { color } = group[group.length - 1];
  const fill = look.night ? nightColor(color) : color;
  const grain = Math.min(...group.map((tape) => grainOf(tape.size)));
  ctx.save();
  traceLoops(ctx, loops);
  ctx.fillStyle = fill;
  if (look.revealed) {
    ctx.globalAlpha *= REVEALED_WASH;
    ctx.fill("evenodd");
    ctx.globalAlpha /= REVEALED_WASH;
    ctx.strokeStyle = fill;
    ctx.lineWidth = Math.max(1.5 * (look.hairline ?? 1), grain * 0.04);
    ctx.setLineDash([grain * 0.18, grain * 0.12]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    return;
  }
  ctx.fill("evenodd");
  ctx.clip("evenodd");
  ctx.strokeStyle = look.night ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.07)";
  ctx.lineWidth = Math.max(0.5, grain * 0.03);
  const box = groupBox(group);
  const step = grain * FIBRE_STEP;
  ctx.beginPath();
  // Counted from the page's top, not the group's: a tape that joins moves none of them.
  for (let n = Math.ceil(box.minY / step); n * step < box.maxY; n++) {
    ctx.moveTo(box.minX - 2, n * step);
    ctx.lineTo(box.maxX + 2, n * step);
  }
  ctx.stroke();
  ctx.restore();
}

/** Paint every cover tape among `strokes`, all of them covered, those that touch as one. */
export function paintTapes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly Stroke[],
  look: Omit<TapeLook, "revealed"> = {},
): void {
  const tapes = strokes.filter(isTape);
  if (tapes.length === 0) return;
  for (const group of paintedGroups(tapes, tapeGroups(tapes))) {
    paintTapeGroup(ctx, group, { ...look, revealed: false });
  }
}

function tracePath(ctx: CanvasRenderingContext2D, path: readonly P[]): void {
  ctx.beginPath();
  path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
}

/**
 * The torn end of a freehand tape at `end`, facing away from `next` (the
 * path's neighbouring point): teeth `bite` deep reaching out past the square
 * end, where a straight tape's are bitten in. A polygon, closed along the
 * square end.
 */
export function tornEnd(end: P, next: P, size: number, bite: number): P[] {
  const length = Math.hypot(end.x - next.x, end.y - next.y) || 1;
  const ux = (end.x - next.x) / length;
  const uy = (end.y - next.y) / length;
  const teeth = Math.max(MIN_TEETH, Math.round(size / 8));
  const out: P[] = [];
  for (let i = 0; i <= teeth * 2; i++) {
    const across = -size / 2 + (size * i) / (teeth * 2);
    const d = i % 2 === 1 ? bite : 0;
    out.push({ x: end.x - uy * across + ux * d, y: end.y + ux * across + uy * d });
  }
  return out;
}

/**
 * A freehand tape: the canvas's own stroke of its path, `size` wide with
 * round joins and square ends, torn teeth past each end, and fibres along
 * it; revealed, a wash along the path inside a dashed outline.
 */
function paintFreehand(
  ctx: CanvasRenderingContext2D,
  path: readonly P[],
  size: number,
  color: string,
  look: TapeLook,
): void {
  const fill = look.night ? nightColor(color) : color;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "butt";
  if (look.revealed) {
    ctx.globalAlpha *= REVEALED_WASH;
    ctx.strokeStyle = fill;
    ctx.lineWidth = size;
    tracePath(ctx, path);
    ctx.stroke();
    ctx.globalAlpha /= REVEALED_WASH;
    const outline = tapePolygon(
      path.flatMap((p) => [p.x, p.y, 0.5]),
      size,
    );
    if (outline) {
      tracePolygon(ctx, outline);
      ctx.lineWidth = Math.max(1.5 * (look.hairline ?? 1), size * 0.04);
      ctx.setLineDash([size * 0.18, size * 0.12]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    return;
  }
  ctx.strokeStyle = fill;
  ctx.lineWidth = size;
  tracePath(ctx, path);
  ctx.stroke();
  let length = 0;
  for (let i = 1; i < path.length; i++) {
    length += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  }
  const bite = Math.min(size * TOOTH_DEPTH, length / 4);
  const last = path.length - 1;
  ctx.fillStyle = fill;
  for (const [end, next] of [
    [path[0], path[1]],
    [path[last], path[last - 1]],
  ]) {
    tracePolygon(ctx, tornEnd(end, next, size, bite));
    ctx.fill();
  }
  // Fibres: a few faint lines along the path, each kept inside the band.
  ctx.strokeStyle = look.night ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.07)";
  ctx.lineWidth = Math.max(0.5, size * 0.03);
  ctx.beginPath();
  for (let t = FIBRE_STEP / 2; t < 1; t += FIBRE_STEP) {
    offsetPath(path, (t - 0.5) * size, false).forEach((p, i) =>
      i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y),
    );
  }
  ctx.stroke();
  ctx.restore();
}
