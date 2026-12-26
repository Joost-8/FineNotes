/**
 * How ink looks, as polylines the canvas strokes with round caps and joins.
 * Pure: numbers in, {@link InkRun}s out; the renderer makes the `Path2D`s.
 *
 * Handwriting is traced by {@link InkTracer}: the pen's points are smoothed
 * by a quadratic curve through the midpoints between them, and the curve is
 * drawn as a line of the pen's width. The tracer only ever appends: a point
 * the pen adds settles the curve up to halfway to it, and nothing before that
 * moves again. That is what writing in Goodnotes feels like, and what the old
 * outline (perfect-freehand) could not do: it re-derived the whole tail on
 * every frame (a lagging streamline, the last 3 px skipped, one point of
 * look-ahead, a start cap that turned as the stroke grew), so ink already on
 * the page bent into new curves while the pen went on. Against Goodnotes it
 * redrew 38% of what it drew, where Goodnotes redraws 1.5% (Joost's
 * recordings, 2026-09-30).
 *
 * The canvas's own stroke draws the line, which is one shape however the
 * line crosses itself. Tracing the outline here instead, as a union of
 * overlapping pieces, left hairline cracks where the browser's anti-aliasing
 * met the pieces' edges (4-10x the old outline's count, measured). A pen
 * with pressure draws in runs, each of one width: a new run starts where the
 * width has moved {@link WIDTH_STEP} from its run's.
 *
 * A clean shape is not smoothed: it is its exact centreline at the nib's width.
 */

import { type InkTip, POINT_STRIDE } from "../model/document";
import { chiselPolygons, flatBands } from "./chisel";
import { tiltFactor } from "./tilt";

/** How a pen draws. */
export interface PenOptions {
  /** The nib's width in page px: the line's width at pressure 0.5. */
  size: number;
  /** How far pressure thins or thickens the line, 0..1; 0 keeps one width. */
  thinning: number;
  /**
   * A flat nib's angle, radians from the x axis: the line is full width
   * moving across the nib and a hairline moving along it, as a broad-edged
   * calligraphy pen writes. Absent: a round nib, the same in every direction.
   */
  nib?: number;
  /**
   * A highlighter's flat chisel tip: each run is swept by an upright
   * rectangle as tall as the line is wide (`ink/chisel.ts`), not a disc.
   */
  chisel?: boolean;
  /**
   * The ink is broken into dashes or dots (`ink/dash.ts`). Tilt does not
   * widen such a line: laid flat, its dots would run together.
   */
  dash?: InkDash;
}

/** Dashes along a line: ink and gap in page px, and how far into them it starts. */
export interface InkDash {
  pattern: readonly [number, number];
  offset: number;
}

/** The narrowest a flat nib writes, as a share of its full width (moving along its edge). */
export const NIB_HAIRLINE = 0.18;

/**
 * How wide a flat nib at `nib` radians writes moving in direction `dx, dy`,
 * as a share of its full width: 1 across the nib, {@link NIB_HAIRLINE}
 * along it. Depends only on the segment just drawn, so a stroke's width at
 * a point is known when the point arrives and never changes after.
 */
export function nibFactor(nib: number, dx: number, dy: number): number {
  const length = Math.hypot(dx, dy);
  if (!(length > 0) || !Number.isFinite(nib)) return 1;
  const across = Math.abs(Math.sin(Math.atan2(dy, dx) - nib));
  return NIB_HAIRLINE + (1 - NIB_HAIRLINE) * across;
}

/**
 * The pen at nib width `size`. With pressure the line is
 * `size × (1 − 0.6 × (1 − 2p))` wide: 0.4 of the nib at no pressure, the
 * nib at 0.5, 1.6 of it at full. Without, one width. (These are the widths
 * notes have been drawn at since the first release.)
 */
export function penOptions(
  size: number,
  pressure: boolean,
  nibDegrees?: number,
  tip?: InkTip,
  dash?: InkDash,
): PenOptions {
  const pen: PenOptions = { size, thinning: pressure ? 0.6 : 0 };
  if (typeof nibDegrees === "number" && Number.isFinite(nibDegrees)) {
    pen.nib = (nibDegrees * Math.PI) / 180;
  }
  if (tip === "chisel") pen.chisel = true;
  if (dash) pen.dash = dash;
  return pen;
}

/** Half the line's width at `pressure` (0..1; anything else reads as 0.5). */
export function radiusAt(pressure: number, pen: PenOptions): number {
  const p = Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : 0.5;
  return Math.max(0.01, pen.size * (0.5 - pen.thinning * (0.5 - p)));
}

/**
 * A stretch of ink drawn at one width: a polyline the canvas strokes with
 * round caps and joins. One point draws a round dot.
 */
export interface InkRun {
  /** Line width, page px. */
  width: number;
  /** The polyline, flat `[x, y, …]`. */
  pts: number[];
  /** Join the end back to the start (a closed shape's first corner). */
  closed?: boolean;
  /**
   * Swept by a flat chisel tip instead of a round one: filled as the
   * polygons `chiselPolygons` makes of the polyline, `width` tall.
   */
  chisel?: boolean;
  /** With `chisel`, a straight line: its ends stand square to it (`flatBands`). */
  straight?: boolean;
  /** Drawn dashed, from this far into the pattern at the run's first point. */
  dash?: InkDash;
}

/**
 * A stored stroke as runs: handwriting traced as it was written, a shape
 * (`shape`) along its exact centreline at the nib's width, a straight
 * highlight with the tip it was drawn with. `tilt`, the pen's
 * altitude at each point (`Stroke.tilt`), widens it where the pen lay flat;
 * one that does not match the points is ignored. Empty for no points.
 */
export function inkRuns(
  pts: readonly number[],
  pen: PenOptions,
  shape = false,
  tilt?: readonly number[],
): InkRun[] {
  if (shape) return centrelineRuns(pts, pen.size, pen.chisel === true);
  const tracer = new InkTracer(pen);
  const tilted = tilt !== undefined && tilt.length * POINT_STRIDE === pts.length;
  for (let i = 0, k = 0; i + POINT_STRIDE <= pts.length; i += POINT_STRIDE, k++) {
    tracer.push(pts[i], pts[i + 1], pts[i + 2], tilted ? tiltFactor(tilt[k]) : 1);
  }
  return tracer.runs();
}

/**
 * The pen's points as runs, built as the pen moves. `push` adds a kept point
 * and settles whatever it can; `runs` returns the settled runs followed by
 * the part still waiting for the next point, the straight half segment to
 * the last point. Nothing settled ever changes, and pushing every point
 * then calling `runs()` gives the stroke exactly as it was drawn wet.
 *
 * Nothing is drawn ahead of the pen. WebKit's predicted samples reach
 * 40-50 screen px ahead and are wrong at every turn: drawn, they made the
 * tip swing into hooks and needles and take them back a frame later. Even
 * cut to 3 screen px along the pen's heading they left 6% of the ink
 * redrawn, against 1.7% without them and Goodnotes' 1.5% (measured on
 * synthetic handwriting, 2026-09-30). The one exception is opt-in and off
 * by default: "Draw ahead of the pen" (FineNotes#287, an Android
 * experiment) adds a short tail to the wet layer's copy of the open run
 * (`predicted-tail.ts`); the tracer never sees it.
 */
export class InkTracer {
  private pushed = 0;
  private prev: Dab | null = null;
  private last: Dab | null = null;
  private readonly chain: RunChain;

  constructor(private readonly pen: PenOptions) {
    this.chain = new RunChain(pen.chisel === true, pen.dash);
  }

  /** How long the settled line is, page px. */
  get traced(): number {
    return this.chain.length;
  }

  /** How many points have been pushed. */
  get length(): number {
    return this.pushed;
  }

  /**
   * Add a point. `widen` multiplies the line's width there (Pencil tilt,
   * `ink/tilt` tiltFactor); like pressure it is the point's own, fixed when
   * the point arrives.
   */
  push(x: number, y: number, pressure: number, widen = 1): void {
    this.pushed++;
    [this.prev, this.last] = traceStep(
      this.pen,
      this.chain,
      this.prev,
      this.last,
      x,
      y,
      pressure,
      widen,
    );
  }

  /**
   * The runs as they stand: the settled ones, then the straight half segment
   * to the last point. Settled runs are shared, not copied: read them, keep
   * nothing.
   */
  runs(): InkRun[] {
    if (!this.last) return [];
    const chain = this.chain.copy();
    if (this.prev) chain.add(this.last);
    return chain.runs;
  }

  /**
   * The runs as they stand, followed by provisional `tail` points
   * (`[x, y, pressure, altitude]` each) traced through the same curve and
   * width rules without changing what this tracer has settled.
   */
  runsWithTail(tail: readonly (readonly number[])[]): InkRun[] {
    if (tail.length === 0) return this.runs();
    const chain = this.chain.copy();
    let prev = this.prev;
    let last = this.last;
    for (const tip of tail) {
      [prev, last] = traceStep(
        this.pen,
        chain,
        prev,
        last,
        tip[0],
        tip[1],
        tip[2],
        tiltFactor(tip[3]),
      );
    }
    if (!last) return [];
    if (prev) chain.add(last);
    return chain.runs;
  }

  /**
   * Where the settled runs end now: how many there are, and how many numbers
   * the last holds. They only grow, so the ink before this place is the same
   * on every later call of {@link runs}.
   */
  mark(): { runs: number; open: number } {
    const { runs } = this.chain;
    const last = runs[runs.length - 1];
    return { runs: runs.length, open: last ? last.pts.length : 0 };
  }

  /** The settled runs alone, copied: what no later point can change. */
  settled(): InkRun[] {
    return this.chain.runs.map((run) => ({ ...run, pts: [...run.pts] }));
  }
}

/** Advance a tracer cursor (`prev`, `last`) and append settled pieces to `chain`. */
function traceStep(
  pen: PenOptions,
  chain: RunChain,
  prev: Dab | null,
  last: Dab | null,
  x: number,
  y: number,
  pressure: number,
  widen: number,
): [Dab | null, Dab | null] {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return [prev, last];
  let r = radiusAt(pressure, pen);
  if (!pen.dash && Number.isFinite(widen) && widen > 0) r *= widen;
  // A flat nib: as wide as the direction it arrived from allows. The first
  // point has no direction yet and starts at the nib's middle width.
  if (pen.nib !== undefined) {
    r *= last ? nibFactor(pen.nib, x - last.x, y - last.y) : (1 + NIB_HAIRLINE) / 2;
  }
  const dab: Dab = { x, y, r };
  if (last && Math.hypot(x - last.x, y - last.y) < SAME_POINT) {
    // The pen pressed harder where it stood: a wider dot there, and the
    // line goes on from the wider point.
    if (dab.r > last.r) {
      chain.add(dab);
      return [prev, dab];
    }
    return [prev, last];
  }
  if (!last) {
    chain.add(dab);
  } else if (!prev) {
    // The first half segment, from the first point to the midpoint, is straight.
    chain.add(midpoint(last, dab));
  } else {
    traceCurve(chain, midpoint(prev, last), last, midpoint(last, dab));
  }
  return [last, dab];
}

/**
 * The quadratic from `a` bending at `c` to `b`, cut into as few straight
 * pieces as keep the line within {@link TOLERANCE} of the curve: a piece
 * strays by a quarter of the curve's bow over the pieces squared.
 */
function traceCurve(chain: RunChain, a: Dab, c: Dab, b: Dab): void {
  const bow = Math.hypot(c.x - (a.x + b.x) / 2, c.y - (a.y + b.y) / 2) / 2;
  const pieces = Math.min(MAX_PIECES, Math.max(1, Math.ceil(Math.sqrt(bow / TOLERANCE))));
  for (let i = 1; i <= pieces; i++) {
    const t = i / pieces;
    const u = 1 - t;
    const wa = u * u;
    const wc = 2 * u * t;
    const wb = t * t;
    chain.add({
      x: wa * a.x + wc * c.x + wb * b.x,
      y: wa * a.y + wc * c.y + wb * b.y,
      r: wa * a.r + wc * c.r + wb * b.r,
    });
  }
}

/** How far the traced line may stray from the smoothed curve, page px: 0.1 screen px at 5x. */
export const TOLERANCE = 0.02;

/**
 * A run of a pressure pen keeps its width while the true width stays within
 * this fraction of it (and at least {@link WIDTH_STEP_MIN} page px): a step
 * of a few hundredths of a px where one run meets the next, which is not to
 * be seen at any zoom the page allows.
 */
export const WIDTH_STEP = 0.02;
const WIDTH_STEP_MIN = 0.01;

/**
 * At most this many pieces for one curve between two points: enough to keep
 * the tolerance for a bow of 80 px, which no two samples of a pen make.
 */
const MAX_PIECES = 64;

/** Two points closer than this (page px) are one. */
const SAME_POINT = 1e-6;

/** A point of the smoothed centreline, with the line's half width there. */
interface Dab {
  x: number;
  y: number;
  r: number;
}

/** The centreline so far, cut into runs of one width. The last run is open. */
class RunChain {
  runs: InkRun[] = [];

  /** The line's length so far. */
  length = 0;

  /**
   * `chisel`: every run is drawn by a flat chisel tip (`InkRun.chisel`).
   * `dash`: the line is dashed, each run from where the one before left off.
   */
  constructor(
    private readonly chisel = false,
    private readonly dash?: InkDash,
  ) {}
  /** The open run's half width. */
  private r = 0;
  /** The last point added, and the half width the line had there. */
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastR = 0;

  /** A chain that shares the settled runs and has its own copy of the open one. */
  copy(): RunChain {
    const copy = new RunChain(this.chisel, this.dash);
    const open = this.runs[this.runs.length - 1];
    copy.runs = open ? [...this.runs.slice(0, -1), { ...open, pts: [...open.pts] }] : [];
    copy.length = this.length;
    copy.r = this.r;
    copy.lastX = this.lastX;
    copy.lastY = this.lastY;
    copy.lastR = this.lastR;
    return copy;
  }

  add({ x, y, r }: Dab): void {
    const open = this.runs[this.runs.length - 1];
    if (!open) {
      this.runs.push(this.run(2 * r, [x, y]));
      this.r = r;
    } else if (Math.hypot(x - this.lastX, y - this.lastY) < SAME_POINT) {
      // Wider where it stands: a dot of the new width; narrower: nothing to add.
      if (r > this.r + this.step()) {
        this.runs.push(this.run(2 * r, [x, y]));
        this.r = r;
        this.lastR = r;
      }
      return;
    } else {
      // Where the width moves more than a step, the segment is cut where it
      // crosses each step, so no two runs differ by much more than one.
      const cuts = Math.min(64, Math.max(1, Math.ceil(Math.abs(r - this.lastR) / this.step())));
      let fromX = this.lastX;
      let fromY = this.lastY;
      for (let i = 1; i <= cuts; i++) {
        const t = i / cuts;
        const px = this.lastX + (x - this.lastX) * t;
        const py = this.lastY + (y - this.lastY) * t;
        const pr = this.lastR + (r - this.lastR) * t;
        if (Math.abs(pr - this.r) <= this.step()) {
          this.runs[this.runs.length - 1].pts.push(px, py);
        } else {
          // A new width starts where the last run ends, so the two join (round caps).
          this.runs.push(this.run(2 * pr, [fromX, fromY, px, py]));
          this.r = pr;
        }
        this.length += Math.hypot(px - fromX, py - fromY);
        fromX = px;
        fromY = py;
      }
    }
    this.lastX = x;
    this.lastY = y;
    this.lastR = r;
  }

  /** A new run of this chain's tip, starting where the line ends now. */
  private run(width: number, pts: number[]): InkRun {
    if (this.dash) {
      const { pattern, offset } = this.dash;
      return { width, pts, dash: { pattern, offset: offset + this.length } };
    }
    return this.chisel ? { width, pts, chisel: true } : { width, pts };
  }

  /** How far the width may drift from the open run's before a new run starts (half widths). */
  private step(): number {
    return Math.max(WIDTH_STEP_MIN, WIDTH_STEP * this.r);
  }
}

/**
 * For each point of handwriting, how long the traced line is once it has
 * arrived there, page px: up to halfway to the next point, which is as far as
 * the curve is settled by it; the last is the whole line.
 */
export function tracedLengths(pts: readonly number[]): number[] {
  const tracer = new InkTracer({ size: 1, thinning: 0 });
  const out: number[] = [];
  const n = Math.floor(pts.length / POINT_STRIDE);
  for (let i = 0; i < n; i++) {
    tracer.push(pts[i * POINT_STRIDE], pts[i * POINT_STRIDE + 1], 0.5);
    if (i > 0) out.push(tracer.traced);
  }
  if (n > 0) {
    // What the line still has to go: from the last midpoint to its end. A lift
    // where the last move ended repeats that point, which the tracer skips.
    const end = (n - 1) * POINT_STRIDE;
    let last = 0;
    for (let a = end - POINT_STRIDE; a >= 0 && last < SAME_POINT / 2; a -= POINT_STRIDE) {
      last = Math.hypot(pts[end] - pts[a], pts[end + 1] - pts[a + 1]) / 2;
    }
    out.push(tracer.traced + last);
  }
  return out;
}

function midpoint(a: Dab, b: Dab): Dab {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: (a.r + b.r) / 2 };
}

/**
 * A shape's centreline as one run at `width`, closed when it ends where it
 * began (so a rectangle's first corner is joined, not capped twice). Empty
 * for no points.
 */
function centrelineRuns(pts: readonly number[], width: number, chisel: boolean): InkRun[] {
  const n = Math.floor(pts.length / POINT_STRIDE);
  if (n === 0) return [];
  const xy: number[] = [];
  for (let i = 0; i < n; i++) xy.push(pts[i * 3], pts[i * 3 + 1]);
  if (chisel) return [{ width, pts: xy, chisel, straight: true }];
  const closed =
    n > 2 &&
    Math.abs(pts[0] - pts[(n - 1) * 3]) < 1e-6 &&
    Math.abs(pts[1] - pts[(n - 1) * 3 + 1]) < 1e-6;
  return [closed ? { width, pts: xy, closed } : { width, pts: xy }];
}

/** Where a path goes: `Path2D` has these three, and so does {@link SvgPath}. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
}

/**
 * Trace a run's polyline into `sink`. A single point traces a zero-length
 * line, which a round cap draws as a dot. A chisel run traces the polygons
 * its tip sweeps (`chiselPolygons`), to be filled rather than stroked.
 */
export function traceRun(sink: PathSink, run: InkRun): void {
  const { pts } = run;
  if (run.chisel) {
    const polygons = run.straight ? flatBands(pts, run.width) : chiselPolygons(pts, run.width);
    for (const polygon of polygons) {
      sink.moveTo(polygon[0], polygon[1]);
      for (let i = 2; i + 1 < polygon.length; i += 2) sink.lineTo(polygon[i], polygon[i + 1]);
      sink.closePath();
    }
    return;
  }
  if (pts.length < 2) return;
  sink.moveTo(pts[0], pts[1]);
  for (let i = 2; i + 1 < pts.length; i += 2) sink.lineTo(pts[i], pts[i + 1]);
  if (pts.length < 4) sink.lineTo(pts[0], pts[1]);
  if (run.closed) sink.closePath();
}

/** A {@link PathSink} that writes SVG path data, two decimals a number. */
export class SvgPath implements PathSink {
  private readonly parts: string[] = [];

  moveTo(x: number, y: number): void {
    this.parts.push(`M ${x.toFixed(2)} ${y.toFixed(2)}`);
  }

  lineTo(x: number, y: number): void {
    this.parts.push(`L ${x.toFixed(2)} ${y.toFixed(2)}`);
  }

  closePath(): void {
    this.parts.push("Z");
  }

  toString(): string {
    return this.parts.join(" ");
  }
}

/** A shape's centreline as SVG path data; empty for no points. */
export function centrelinePath(pts: readonly number[]): string {
  const svg = new SvgPath();
  for (const run of centrelineRuns(pts, 1, false)) traceRun(svg, run);
  return svg.toString();
}
