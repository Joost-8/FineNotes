/**
 * Dashed and dotted handwriting (discussion #604): where along a stroke the
 * ink shows. The stroke itself is ordinary ink with a `dash`; the pattern is
 * laid along the traced line when it is drawn.
 *
 * The pattern is measured in the nib's width, never in the width pressure
 * gives the line at a spot, so a dash that is drawn never moves as the pen
 * goes on. A piece the eraser leaves starts partway through the pattern
 * (`Stroke.dashFrom`), so what is left stays exactly where it was.
 *
 * Shapes have their own dashes (`canvas/shape-decor`), and a highlighter and
 * a cover tape have none.
 *
 * PURE: no DOM, no Obsidian.
 */

import { type ShapeDash, type Stroke, POINT_STRIDE } from "../model/document";
import { type InkDash, tracedLengths } from "./freehand";

/**
 * Ink, then gap, in nib widths, before round caps add half a width at each
 * end. As a dashed shape's, so a dashed pen and a dashed line match; a dot
 * is a very short dash rather than none, since a line drawn in runs of
 * different widths would lose a dot of no length where two runs meet.
 */
const PATTERNS: Readonly<Record<ShapeDash, readonly [number, number]>> = {
  dash: [2, 3],
  dot: [0.05, 2.15],
};

/** One dash and one gap, nib widths. */
export function dashPeriod(dash: ShapeDash): number {
  return PATTERNS[dash][0] + PATTERNS[dash][1];
}

/** What of a stroke or a pen says how it is dashed. */
export interface Dashed {
  size: number;
  tool: Stroke["tool"];
  shape?: unknown;
  dash?: ShapeDash;
  dashFrom?: number;
}

/** The dash ink like this is traced with; undefined for solid ink, and for all that is not a pen's handwriting. */
export function inkDashOf(ink: Dashed): InkDash | undefined {
  if (!ink.dash || ink.tool !== "pen" || (ink.shape !== undefined && ink.shape !== false)) {
    return undefined;
  }
  const w = Math.max(0.5, ink.size);
  const [on, off] = PATTERNS[ink.dash];
  return { pattern: [on * w, off * w], offset: wrap(ink.dashFrom ?? 0, on + off) * w };
}

/** Whether there is ink at the spot a dash is at now. */
export function dashShows(dash: InkDash): boolean {
  const [on, off] = dash.pattern;
  return wrap(dash.offset, on + off) <= on + 1e-6;
}

/** A stored `dashFrom`: a place in a pattern, or undefined for anything else. */
export function readDashFrom(raw: unknown, dash: ShapeDash | undefined): number | undefined {
  if (!dash || typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
  const from = round(wrap(round(raw), dashPeriod(dash)));
  return from > 0 ? from : undefined;
}

/**
 * For each piece cut from a dashed stroke, in order, where in the pattern it
 * starts (nib widths); null for a piece that lies wholly in a gap, which
 * would be ink nobody can see. Undefined when the stroke is not dashed.
 */
export function dashStarts(
  stroke: Stroke,
  pieces: readonly (readonly number[])[],
): Array<number | null> | undefined {
  const { dash } = stroke;
  const drawn = inkDashOf(stroke);
  if (!dash || !drawn || pieces.length === 0) return undefined;
  const w = Math.max(0.5, stroke.size);
  const [on] = PATTERNS[dash];
  const period = dashPeriod(dash);
  const { pts } = stroke;
  const along = tracedLengths(pts);
  let from = 0;
  return pieces.map((piece) => {
    const own = tracedLengths(piece);
    const start = startOf(pts, along, piece, own, from);
    from = start.segment;
    const phase = wrap((drawn.offset + start.at) / w, period);
    const length = own[own.length - 1] / w;
    if (phase > on && phase + length < period) return null;
    // Not rounded: an eraser cuts what it left again at every dab, and equal
    // steps would round the same way each time, sliding the dashes along.
    return phase;
  });
}

/** How far along the traced `pts` the `piece` cut from it starts, and on which segment. */
function startOf(
  pts: readonly number[],
  along: readonly number[],
  piece: readonly number[],
  own: readonly number[],
  from: number,
): { at: number; segment: number } {
  const n = Math.floor(pts.length / POINT_STRIDE);
  const same = (i: number, j: number): boolean =>
    i < n &&
    pts[i * POINT_STRIDE] === piece[j * POINT_STRIDE] &&
    pts[i * POINT_STRIDE + 1] === piece[j * POINT_STRIDE + 1];
  if (from === 0 && same(0, 0)) return { at: 0, segment: 0 };
  // A piece starts where a segment was cut, and goes on through the points
  // after it. From the middle of its second segment it is traced as the whole
  // stroke was, so counting back from there puts every dash after it exactly
  // where it was, whatever the cut did to the curve before.
  if (piece.length >= 3 * POINT_STRIDE) {
    for (let k = from; k + 2 < n; k++) {
      if (same(k + 1, 1) && same(k + 2, 2)) return { at: along[k + 1] - own[1], segment: k };
    }
  }
  // Too short for that: its place on the segment it lies on.
  let best = { at: 0, segment: from };
  let nearest = Infinity;
  for (let k = from; k + 1 < n; k++) {
    const a = k * POINT_STRIDE;
    const dx = pts[a + POINT_STRIDE] - pts[a];
    const dy = pts[a + POINT_STRIDE + 1] - pts[a + 1];
    const length = Math.hypot(dx, dy);
    if (!(length > 0)) continue;
    const t = ((piece[0] - pts[a]) * dx + (piece[1] - pts[a + 1]) * dy) / (length * length);
    const s = Math.min(1, Math.max(0, t));
    const off = Math.hypot(piece[0] - pts[a] - dx * s, piece[1] - pts[a + 1] - dy * s);
    // The first of equals: pieces come in order.
    if (off < nearest - 1e-6) {
      nearest = off;
      best = { at: along[k] + (s - 0.5) * length, segment: k };
    }
  }
  return best;
}

/** `value` brought into 0..`period`. */
function wrap(value: number, period: number): number {
  const rest = value % period;
  return rest < 0 ? rest + period : rest;
}

/** To the hundredth of a nib width a file stores. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}
