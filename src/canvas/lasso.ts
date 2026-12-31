/**
 * The lasso (0.5): the loop a selection is drawn with, what it picks up, and
 * the geometry of the selection it makes. Pure — no DOM, no canvas, no
 * Obsidian.
 *
 * GoodNotes' lasso is freehand by default, with a rectangular one as an
 * option, and a list of switches for what it includes. Both kinds end as a
 * closed polygon in page space, so one set of hit rules serves both:
 *
 * - a **stroke** is selected when at least half of its length lies inside
 *   (measured at {@link STROKE_SAMPLES} evenly spaced points along it, so a
 *   five-point rectangle is judged by its edges, not by its corners), or,
 *   with the "Lasso takes any part" setting, when any part of it is;
 * - an **image** or a **text box** when its centre lies inside, or more than
 *   half of its (rotated) rectangle does.
 *
 * Point-in-polygon is even–odd, so a loop that crosses itself (a figure
 * eight, a lasso that overshoots its start) still means "inside the lines".
 * Everything here is page space; a lasso stays on the page it started on.
 */

import { type Bounds, type Stroke, type TextBoxElement, POINT_STRIDE } from "../model/document";
import type { ImageTransform } from "../model/commands";
import { isTape, tapeBounds } from "../model/cover-tape";
import {
  type ImageCorner,
  IMAGE_CORNERS,
  fromImageLocal,
  imageBounds,
  imageCentre,
} from "./image-geometry";

export interface Pt {
  x: number;
  y: number;
}

/**
 * GoodNotes' two lasso types, drawn freehand (the default) or dragged out as
 * a rectangle, and `lines`: on lined paper, dragged from one word to another
 * as text is selected (Stylus Labs Write's ruled selection, FineNotes#20).
 * `single` draws no loop: the pen picks up the one thing it lands on and
 * moves it in the same stroke, as a mouse pointer would.
 */
export type LassoMode = "freehand" | "rect" | "lines" | "single";

/** In reverse of the order the lasso popover shows them. */
export const LASSO_MODES: readonly LassoMode[] = ["single", "lines", "freehand", "rect"];

/** A stored lasso mode, or the default when plugin data holds anything else. */
export function lassoModeOf(raw: unknown): LassoMode {
  return raw === "rect" || raw === "lines" || raw === "single" ? raw : "freehand";
}

/**
 * What a by-line lasso does where its pen comes down, most specific first:
 *
 * - `text`: on a PDF's printed text (and no ink but a highlight over it), it
 *   selects that text as a PDF viewer does, from the word it landed on to
 *   the word under the pen, following the lines;
 * - `free-space`: on a board, or paper with no lines, it inserts space
 *   (discussion #276);
 * - `space`: in the margin beside a line, it inserts or removes lines;
 * - `lines`: on a line, it selects ink word by word (FineNotes#20);
 * - `rect`: anywhere else it drags out a rectangle.
 *
 * Ink always wins over text: a pen-down on handwriting over a PDF's words
 * selects the handwriting, as a tap-and-hold there does.
 */
export type ByLineStart = "text" | "free-space" | "space" | "lines" | "rect";

export function byLineStart(at: {
  /** A press here would select PDF text. */
  onText: boolean;
  /** The page inserts space anywhere (a board, unlined paper). */
  freeSpace: boolean;
  /** The pen is in the margin beside a line. */
  inMargin: boolean;
  /** The pen is on a writing line. */
  onLine: boolean;
}): ByLineStart {
  if (at.onText) return "text";
  if (at.freeSpace) return "free-space";
  if (at.inMargin) return "space";
  return at.onLine ? "lines" : "rect";
}

/**
 * What the lasso picks up. GoodNotes' "What to include in the selection",
 * less the elements this plugin does not have.
 */
export interface LassoFilter {
  /** Freehand ink, highlighter included. */
  handwriting: boolean;
  images: boolean;
  /** Strokes with a `shape` other than an arrow — snapped shapes, presets, table lines. */
  shapes: boolean;
  /** Strokes with `shape: "arrow"`. */
  arrows: boolean;
  textBoxes: boolean;
  /** Table elements, taken whole with the ink inside them. */
  tables: boolean;
  /** Graph elements from the calculator. */
  graphs: boolean;
  /** Not a kind: a shape picked up brings along what is written in it (`shape-content.ts`). */
  shapeContent: boolean;
}

export const LASSO_FILTER_KEYS: readonly (keyof LassoFilter)[] = [
  "handwriting",
  "images",
  "shapes",
  "arrows",
  "textBoxes",
  "tables",
  "graphs",
  "shapeContent",
];

/** Everything on, as GoodNotes ships it. */
export const DEFAULT_LASSO_FILTER: Readonly<LassoFilter> = {
  handwriting: true,
  images: true,
  shapes: true,
  arrows: true,
  textBoxes: true,
  tables: true,
  graphs: true,
  shapeContent: true,
};

/**
 * A stored filter, sanitised: plugin data may hold anything, and a key that is
 * missing or not a boolean counts as on, so a filter saved by an older build
 * never silently hides a kind of element it did not know about.
 */
export function lassoFilterOf(raw: unknown): LassoFilter {
  const source = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_LASSO_FILTER };
  for (const key of LASSO_FILTER_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key) && typeof source[key] === "boolean") {
      out[key] = source[key];
    }
  }
  return out;
}

/** Which lasso switch a stroke answers to. */
export type StrokeKind = "handwriting" | "shape" | "arrow";

export function strokeKind(stroke: Pick<Stroke, "shape">): StrokeKind {
  if (stroke.shape === undefined) return "handwriting";
  return stroke.shape === "arrow" ? "arrow" : "shape";
}

/** Whether the lasso may pick up this stroke at all, before any geometry. */
export function lassoTakesStroke(stroke: Pick<Stroke, "shape">, filter: LassoFilter): boolean {
  switch (strokeKind(stroke)) {
    case "handwriting":
      return filter.handwriting;
    case "arrow":
      return filter.arrows;
    default:
      return filter.shapes;
  }
}

// --- The loop ---------------------------------------------------------------

/** Retained lasso points closer than this to the previous one are dropped, page px. */
export const LASSO_MIN_SPACING = 2;
/** Past this many points the loop is thinned by half, so a long lasso stays cheap. */
export const LASSO_MAX_POINTS = 1024;

/**
 * The loop a freehand lasso has drawn so far, as flat `[x, y, …]` pairs in
 * page space. Points are clamped to the page (a lasso stays on the page it
 * started on) and decimated by distance, and a very long loop is thinned
 * rather than allowed to grow without bound: every pointermove redraws it.
 */
export class LassoPath {
  private pts: number[] = [];
  private spacing: number;

  constructor(
    private readonly page: { width: number; height: number },
    spacing = LASSO_MIN_SPACING,
    private readonly maxPoints = LASSO_MAX_POINTS,
    /**
     * Where the loop may go, page px; the page when absent. With the pages
     * joined, every page: a loop may reach over the join.
     */
    private readonly room?: Bounds,
  ) {
    this.spacing = Math.max(0, spacing);
  }

  /** Add a point; returns whether it was kept. */
  add(p: Pt): boolean {
    const room = this.room ?? { minX: 0, minY: 0, maxX: this.page.width, maxY: this.page.height };
    const x = clamp(p.x, room.minX, room.maxX);
    const y = clamp(p.y, room.minY, room.maxY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const n = this.pts.length;
    if (n >= 2 && Math.hypot(x - this.pts[n - 2], y - this.pts[n - 1]) < this.spacing) {
      return false;
    }
    this.pts.push(x, y);
    if (this.pts.length / 2 > this.maxPoints) this.thin();
    return true;
  }

  /** The loop so far, flat `[x, y, …]`. */
  get points(): readonly number[] {
    return this.pts;
  }

  get count(): number {
    return this.pts.length / 2;
  }

  /** Keep every other point (always the first and the newest) and double the spacing. */
  private thin(): void {
    const kept: number[] = [];
    const last = this.pts.length - 2;
    for (let i = 0; i <= last; i += 4) kept.push(this.pts[i], this.pts[i + 1]);
    if (kept[kept.length - 2] !== this.pts[last] || kept[kept.length - 1] !== this.pts[last + 1]) {
      kept.push(this.pts[last], this.pts[last + 1]);
    }
    this.pts = kept;
    this.spacing = Math.max(this.spacing * 2, LASSO_MIN_SPACING);
  }
}

/**
 * The lasso as it is *drawn*: the pen's path with its corners rounded off,
 * by Chaikin's corner cutting, `passes` times (each doubles the points). A
 * rough rectangle comes out a rounded one and a wobbly ellipse stays
 * wobbly: the person's own loop, as Goodnotes draws it, never a hull or a
 * box (research/goodnotes-smoothness §8). Display only: what the lasso
 * takes is still decided on the raw loop. Open: its two ends stay where the
 * pen came down and lifted, so the edge that closes the loop is the straight
 * line between them, as Goodnotes closes it (Joost's recording,
 * 2026-10-30). Fewer than three points come back as they are.
 */
export function smoothPath(path: readonly number[], passes = 2): number[] {
  let pts = path.slice(0, path.length - (path.length % 2));
  if (pts.length < 6) return pts;
  for (let pass = 0; pass < passes; pass++) {
    const n = pts.length / 2;
    const out: number[] = [pts[0], pts[1]];
    for (let i = 0; i + 1 < n; i++) {
      const ax = pts[2 * i];
      const ay = pts[2 * i + 1];
      const bx = pts[2 * i + 2];
      const by = pts[2 * i + 3];
      out.push(0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by);
      out.push(0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by);
    }
    out.push(pts[2 * n - 2], pts[2 * n - 1]);
    pts = out;
  }
  return pts;
}

/** A rectangular lasso from one corner to the other, clamped to the page, as a closed loop. */
export function rectLoop(
  a: Pt,
  b: Pt,
  page: { width: number; height: number },
  /** Where it may go instead of the page (joined pages: every page). */
  room?: Bounds,
): number[] {
  const r = room ?? { minX: 0, minY: 0, maxX: page.width, maxY: page.height };
  const x0 = clamp(Math.min(a.x, b.x), r.minX, r.maxX);
  const x1 = clamp(Math.max(a.x, b.x), r.minX, r.maxX);
  const y0 = clamp(Math.min(a.y, b.y), r.minY, r.maxY);
  const y1 = clamp(Math.max(a.y, b.y), r.minY, r.maxY);
  return [x0, y0, x1, y0, x1, y1, x0, y1];
}

/** A closed polygon, flat `[x, y, …]`, with its bounds for the broad phase. */
export interface Polygon {
  pts: readonly number[];
  bounds: Bounds;
}

/** Wrap a loop for hit-testing; `null` when it has fewer than three vertices. */
export function polygonOf(pts: readonly number[]): Polygon | null {
  const n = pts.length - (pts.length % 2);
  if (n < 6) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i += 2) {
    minX = Math.min(minX, pts[i]);
    maxX = Math.max(maxX, pts[i]);
    minY = Math.min(minY, pts[i + 1]);
    maxY = Math.max(maxY, pts[i + 1]);
  }
  return { pts: pts.slice(0, n), bounds: { minX, minY, maxX, maxY } };
}

/**
 * Even–odd point-in-polygon: count the edges a ray to the right crosses. A
 * self-crossing loop is handled by the same rule, so a region wrapped twice
 * reads as outside, as it does when a fill uses the even–odd rule.
 */
export function pointInPolygon(x: number, y: number, poly: Polygon): boolean {
  const { pts, bounds } = poly;
  if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) return false;
  const n = pts.length;
  let inside = false;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = pts[i];
    const yi = pts[i + 1];
    const xj = pts[j];
    const yj = pts[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// --- What a lasso selects ---------------------------------------------------

/** How many evenly spaced points along a stroke the half-inside rule reads. */
export const STROKE_SAMPLES = 64;
/** Share of a stroke's length that must lie inside the lasso. */
export const STROKE_SHARE = 0.5;

/**
 * The share of a polyline (`[x, y, p, …]`) that lies inside `poly`, read at
 * the midpoints of `samples` equal pieces of its length. A single point, or a
 * stroke that never moves, is all inside or all outside.
 */
export function strokeShareInside(
  pts: readonly number[],
  poly: Polygon,
  samples = STROKE_SAMPLES,
): number {
  // Whole points only: a ragged array from disk must not be read past its end.
  const usable = pts.length - (pts.length % POINT_STRIDE);
  if (usable === 0) return 0;
  let total = 0;
  for (let i = POINT_STRIDE; i < usable; i += POINT_STRIDE) {
    total += Math.hypot(pts[i] - pts[i - POINT_STRIDE], pts[i + 1] - pts[i + 1 - POINT_STRIDE]);
  }
  if (!(total > 0)) return pointInPolygon(pts[0], pts[1], poly) ? 1 : 0;

  const n = Math.max(1, Math.floor(samples));
  let inside = 0;
  let seg = POINT_STRIDE;
  let walked = 0;
  let segLength = Math.hypot(pts[seg] - pts[0], pts[seg + 1] - pts[1]);
  for (let k = 0; k < n; k++) {
    const target = ((k + 0.5) / n) * total;
    // Advance to the segment holding `target`.
    while (walked + segLength < target && seg + POINT_STRIDE < usable) {
      walked += segLength;
      seg += POINT_STRIDE;
      segLength = Math.hypot(
        pts[seg] - pts[seg - POINT_STRIDE],
        pts[seg + 1] - pts[seg + 1 - POINT_STRIDE],
      );
    }
    const t = segLength > 0 ? Math.min(1, (target - walked) / segLength) : 0;
    const ax = pts[seg - POINT_STRIDE];
    const ay = pts[seg + 1 - POINT_STRIDE];
    const x = ax + (pts[seg] - ax) * t;
    const y = ay + (pts[seg + 1] - ay) * t;
    if (pointInPolygon(x, y, poly)) inside++;
  }
  return inside / n;
}

/**
 * The lasso's rule for a stroke: at least half of its length inside, or,
 * with `anyPart` (the "Lasso takes any part" setting, as Notability selects),
 * any part of it ({@link strokeTouchesLasso}).
 */
export function strokeInLasso(
  stroke: Pick<Stroke, "pts">,
  poly: Polygon,
  anyPart = false,
): boolean {
  if (anyPart) return strokeTouchesLasso(stroke.pts, poly);
  return strokeShareInside(stroke.pts, poly) >= STROKE_SHARE;
}

/**
 * Whether any part of a polyline (`[x, y, p, …]`) lies inside `poly` or on
 * its line: a point inside, or a piece that meets the loop's line. A loop
 * drawn across a straight shape without enclosing either of its ends takes
 * it, since the part between the crossings is inside; one that only touches
 * it, at a corner or with an end on its line, takes it too. The centreline
 * is read, not the ink's width.
 */
export function strokeTouchesLasso(pts: readonly number[], poly: Polygon): boolean {
  const usable = pts.length - (pts.length % POINT_STRIDE);
  if (usable === 0) return false;
  const bands = edgeBandsOf(poly);
  for (let i = 0; i < usable; i += POINT_STRIDE) {
    if (insideByBands(pts[i], pts[i + 1], poly, bands)) return true;
  }
  // No point inside: only a piece crossing or touching the loop's line is left.
  const last = Math.max(0, usable - POINT_STRIDE);
  for (let i = 0; i <= last; i += POINT_STRIDE) {
    const j = Math.min(i + POINT_STRIDE, last);
    if (segmentMeetsLoop(pts[i], pts[i + 1], pts[j], pts[j + 1], poly, bands)) return true;
  }
  return false;
}

/**
 * A loop's edges sorted into horizontal bands, so a point or a short piece
 * is tested against the few edges at its height rather than all of them: a
 * freehand loop has up to {@link LASSO_MAX_POINTS} edges, and the any-part
 * rule reads every point of every stroke near it.
 */
interface EdgeBands {
  minY: number;
  height: number;
  /** For each band, the index into `pts` of each edge's first vertex. */
  edges: number[][];
}

const edgeBandCache = new WeakMap<Polygon, EdgeBands>();

function edgeBandsOf(poly: Polygon): EdgeBands {
  const cached = edgeBandCache.get(poly);
  if (cached) return cached;
  const { pts, bounds } = poly;
  const n = pts.length;
  const count = Math.max(1, Math.ceil(Math.sqrt(n / 2)));
  const span = bounds.maxY - bounds.minY;
  const height = span > 0 ? span / count : 1;
  const bands: EdgeBands = { minY: bounds.minY, height, edges: [] };
  for (let b = 0; b < count; b++) bands.edges.push([]);
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const [from, to] = bandRange(
      bands,
      Math.min(pts[i + 1], pts[j + 1]),
      Math.max(pts[i + 1], pts[j + 1]),
    );
    for (let b = from; b <= to; b++) bands.edges[b].push(j);
  }
  edgeBandCache.set(poly, bands);
  return bands;
}

/** The bands a height range covers, clamped to the loop's. */
function bandRange(bands: EdgeBands, y0: number, y1: number): [number, number] {
  const last = bands.edges.length - 1;
  const at = (y: number): number =>
    Math.min(last, Math.max(0, Math.floor((y - bands.minY) / bands.height)));
  return [at(y0), at(y1)];
}

/** {@link pointInPolygon}, reading only the edges at the point's height. */
function insideByBands(x: number, y: number, poly: Polygon, bands: EdgeBands): boolean {
  const { pts, bounds } = poly;
  if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) return false;
  const n = pts.length;
  let inside = false;
  for (const j of bands.edges[bandRange(bands, y, y)[0]]) {
    const i = (j + 2) % n;
    const xi = pts[i];
    const yi = pts[i + 1];
    const xj = pts[j];
    const yj = pts[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether the piece from (ax, ay) to (bx, by) meets any edge of the loop, ends included. */
function segmentMeetsLoop(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  poly: Polygon,
  bands: EdgeBands,
): boolean {
  const { pts, bounds } = poly;
  const minX = Math.min(ax, bx);
  const maxX = Math.max(ax, bx);
  const minY = Math.min(ay, by);
  const maxY = Math.max(ay, by);
  if (maxX < bounds.minX || minX > bounds.maxX || maxY < bounds.minY || minY > bounds.maxY) {
    return false;
  }
  const n = pts.length;
  const [from, to] = bandRange(bands, minY, maxY);
  for (let b = from; b <= to; b++) {
    for (const j of bands.edges[b]) {
      const i = (j + 2) % n;
      if (segmentsMeet(ax, ay, bx, by, pts[j], pts[j + 1], pts[i], pts[i + 1])) return true;
    }
  }
  return false;
}

/** Whether segments ab and cd share a point, touching counted. */
function segmentsMeet(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  if (
    Math.max(ax, bx) < Math.min(cx, dx) ||
    Math.max(cx, dx) < Math.min(ax, bx) ||
    Math.max(ay, by) < Math.min(cy, dy) ||
    Math.max(cy, dy) < Math.min(ay, by)
  ) {
    return false;
  }
  const d1 = cross(cx, cy, dx, dy, ax, ay);
  const d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy);
  const d4 = cross(ax, ay, bx, by, dx, dy);
  // With the boxes overlapping, a zero is a touch along the shared line.
  return d1 * d2 <= 0 && d3 * d4 <= 0;
}

/** The z of (b − a) × (p − a): which side of the line ab the point p is on. */
function cross(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
  return (bx - ax) * (py - ay) - (by - ay) * (px - ax);
}

/** Grid the rectangle rule reads, per side. */
const BOX_GRID = 5;

/**
 * The lasso's rule for a rectangle — an image (possibly rotated) or a text
 * box's frame: its centre inside, or more than half of it (read on a 5 × 5
 * grid of cell centres in its own frame).
 */
export function boxInLasso(box: ImageTransform, poly: Polygon): boolean {
  if (!(box.w > 0) || !(box.h > 0)) return false;
  const centre = imageCentre(box);
  if (pointInPolygon(centre.x, centre.y, poly)) return true;
  const b = imageBounds(box);
  if (
    b.maxX < poly.bounds.minX ||
    b.minX > poly.bounds.maxX ||
    b.maxY < poly.bounds.minY ||
    b.minY > poly.bounds.maxY
  ) {
    return false;
  }
  let inside = 0;
  for (let i = 0; i < BOX_GRID; i++) {
    for (let j = 0; j < BOX_GRID; j++) {
      const p = fromImageLocal(box, {
        x: ((i + 0.5) / BOX_GRID - 0.5) * box.w,
        y: ((j + 0.5) / BOX_GRID - 0.5) * box.h,
      });
      if (pointInPolygon(p.x, p.y, poly)) inside++;
    }
  }
  return inside * 2 > BOX_GRID * BOX_GRID;
}

// --- The selection's geometry -----------------------------------------------

/** A text box's frame with a height: auto-height boxes are measured by the view. */
export interface BoxFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Bounds of everything selected, in page space: strokes as their ink reaches
 * (half the nib past the centreline), images as their rotated rectangles
 * cover, text boxes by their frames. `null` when there is nothing.
 */
export function selectionBounds(
  strokes: readonly Pick<Stroke, "pts" | "size" | "tool">[],
  images: readonly ImageTransform[],
  frames: readonly BoxFrame[],
): Bounds | null {
  let acc: Bounds | null = null;
  const grow = (b: Bounds): void => {
    acc = acc
      ? {
          minX: Math.min(acc.minX, b.minX),
          minY: Math.min(acc.minY, b.minY),
          maxX: Math.max(acc.maxX, b.maxX),
          maxY: Math.max(acc.maxY, b.maxY),
        }
      : b;
  };
  for (const stroke of strokes) {
    // A cover tape is its band, square at its ends.
    const band = isTape(stroke) ? tapeBounds(stroke.pts, stroke.size) : null;
    if (band) {
      grow(band);
      continue;
    }
    const b = pointsBounds(stroke.pts);
    if (!b) continue;
    const pad = Math.max(0, stroke.size) / 2;
    grow({ minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad });
  }
  for (const image of images) grow(imageBounds(image));
  for (const f of frames) grow({ minX: f.x, minY: f.y, maxX: f.x + f.w, maxY: f.y + f.h });
  return acc;
}

/** Bounds of a stroke's whole points, or `null` when it has none. */
function pointsBounds(pts: readonly number[]): Bounds | null {
  const usable = pts.length - (pts.length % POINT_STRIDE);
  if (usable === 0) return null;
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
  return { minX, minY, maxX, maxY };
}

/**
 * Whether a selection is one shape on its own (a stroke with `shape`, and
 * nothing else): it shows its corner handles at once, where any other
 * selection starts without them (discussion #51, Joost), unless a
 * rectangle lasso made it (`startsWithHandles`).
 */
export function isLoneShape(sel: {
  strokes: readonly Stroke[];
  images: readonly unknown[];
  textBoxes: readonly unknown[];
  tables?: readonly unknown[];
  graphs?: readonly unknown[];
}): boolean {
  return (
    sel.strokes.length === 1 &&
    sel.strokes[0].shape !== undefined &&
    sel.images.length === 0 &&
    sel.textBoxes.length === 0 &&
    (sel.tables?.length ?? 0) === 0 &&
    (sel.graphs?.length ?? 0) === 0
  );
}

/**
 * How a new selection came about, as far as its handles care: the lasso
 * type that drew it, and whether it copies a selection whose handles were
 * showing (Duplicate).
 */
export interface HandlesStart {
  mode?: LassoMode;
  kept?: boolean;
}

/**
 * Whether a new selection starts with its resize handles showing. A lone
 * shape or tape does (discussion #51, Joost), and so does whatever a
 * rectangle lasso dragged out: the box the pen drew is already a frame
 * (Oskar, 2026-12-02); a duplicate keeps its original's. A lone connector
 * shows its bend handles instead.
 */
export function startsWithHandles(
  selection: HandlesStart & { lone: boolean; connector: boolean },
): boolean {
  if (selection.connector) return false;
  return selection.lone || selection.mode === "rect" || selection.kept === true;
}

/**
 * Clamp a move of the whole selection so its centre stays on the page — as
 * `moveImage` does for one picture: it may hang off the edge, as ink may, but
 * never so far that nothing is left to grab. A selection whose centre is
 * already off the page may stay where it is, but not go further out.
 */
export function clampGroupDelta(
  bounds: Bounds,
  dx: number,
  dy: number,
  page: { width: number; height: number },
): { dx: number; dy: number } {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const x = clamp(cx + dx, Math.min(0, cx), Math.max(page.width, cx));
  const y = clamp(cy + dy, Math.min(0, cy), Math.max(page.height, cy));
  return { dx: x - cx, dy: y - cy };
}

/** A page's box in layout space (1:1 with page px), as `PageBox` has it. */
export interface DropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The page a dragged selection is dropped on: the one under the pen at
 * layout point `at`, or, between pages or past the last, the nearest one.
 * Ties go to the earlier page. `-1` for no pages.
 */
export function dropPageAt(boxes: readonly DropBox[], at: { x: number; y: number }): number {
  let best = -1;
  let bestDistance = Infinity;
  boxes.forEach((box, index) => {
    const ox = Math.max(box.x - at.x, 0, at.x - (box.x + box.width));
    const oy = Math.max(box.y - at.y, 0, at.y - (box.y + box.height));
    const distance = Math.hypot(ox, oy);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

/**
 * A move of a selection by (dx, dy) in the space of its own page `from`,
 * clamped so it lands on page `to`: on its own page as
 * {@link clampGroupDelta} has it; on another wholly inside that page, or,
 * when it is bigger than the page, covering it from its top-left corner.
 * Half of it hanging past the target's edge would hide in the next page's
 * gap. The answer is still in `from`'s space, where the drag draws it; the
 * drop shifts it by `from - to` into the target's.
 */
export function crossPageDelta(
  bounds: Bounds,
  dx: number,
  dy: number,
  from: DropBox,
  to: DropBox,
): { dx: number; dy: number } {
  if (from === to) return clampGroupDelta(bounds, dx, dy, from);
  // The corner in the target's space, kept on it, and back.
  const left = bounds.minX + dx + from.x - to.x;
  const top = bounds.minY + dy + from.y - to.y;
  const x = within(left, bounds.maxX - bounds.minX, to.width);
  const y = within(top, bounds.maxY - bounds.minY, to.height);
  return { dx: dx + x - left, dy: dy + y - top };
}

/**
 * A move of a selection by (dx, dy) in the space of its own page `from`,
 * with the pages joined: the pages are one sheet of paper (`paper`, their
 * union in layout space), so it is clamped as {@link clampGroupDelta} has
 * it on one page, with its centre kept on the paper. It may lie over a
 * join, as ink may; the page under the pen takes it on the drop.
 */
export function joinedDelta(
  bounds: Bounds,
  dx: number,
  dy: number,
  from: DropBox,
  paper: DropBox,
): { dx: number; dy: number } {
  const ox = from.x - paper.x;
  const oy = from.y - paper.y;
  const onPaper = {
    minX: bounds.minX + ox,
    minY: bounds.minY + oy,
    maxX: bounds.maxX + ox,
    maxY: bounds.maxY + oy,
  };
  return clampGroupDelta(onPaper, dx, dy, paper);
}

/** The box round all of `boxes`, layout space: the paper of joined pages. */
export function paperBox(boxes: readonly DropBox[]): DropBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const box of boxes) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  if (minX > maxX) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** A span of `size` starting at `start`, kept inside [0, room]: the start when it is too big. */
function within(start: number, size: number, room: number): number {
  return size <= room ? clamp(start, 0, room - size) : 0;
}

// --- Resizing a selection by its corners -----------------------------------
//
// The selection frame has a square handle at each corner, as a picture
// does: dragging one scales the whole selection about the opposite corner,
// the aspect kept (`ScaleElements`). The frame is axis-aligned and a scale
// keeps it so, which is why there is no edge stretch: it would shear a
// turned picture and squash handwriting.

/** Signs of each corner: nw is (-1, -1). */
const CORNER_SIGNS: Readonly<Record<ImageCorner, readonly [number, number]>> = {
  nw: [-1, -1],
  ne: [1, -1],
  se: [1, 1],
  sw: [-1, 1],
};

/** One corner of a bounds box. */
export function boundsCorner(b: Bounds, corner: ImageCorner): Pt {
  const [sx, sy] = CORNER_SIGNS[corner];
  return { x: sx < 0 ? b.minX : b.maxX, y: sy < 0 ? b.minY : b.maxY };
}

/** The corner a drag of `corner` scales about: the one across the diagonal. */
export function anchorCorner(b: Bounds, corner: ImageCorner): Pt {
  const [sx, sy] = CORNER_SIGNS[corner];
  return { x: sx < 0 ? b.maxX : b.minX, y: sy < 0 ? b.maxY : b.minY };
}

/**
 * Which corner handle of the frame `frame` a press at `p` grabbed, or
 * `null`. Outside the frame a handle answers across its whole `radius` (a
 * 44 px target, in page px); inside it, only the quarter of the frame
 * nearest to it, so the middle of even a small selection still moves it.
 * Where two targets meet, the nearer corner wins.
 */
export function hitSelectionCorner(frame: Bounds, p: Pt, radius: number): ImageCorner | null {
  const w = frame.maxX - frame.minX;
  const h = frame.maxY - frame.minY;
  const inside = p.x >= frame.minX && p.x <= frame.maxX && p.y >= frame.minY && p.y <= frame.maxY;
  const qx = Math.min(radius, w / 4);
  const qy = Math.min(radius, h / 4);
  let best: ImageCorner | null = null;
  let bestDistance = Infinity;
  for (const corner of IMAGE_CORNERS) {
    const c = boundsCorner(frame, corner);
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d > radius || d >= bestDistance) continue;
    if (inside && (Math.abs(p.x - c.x) > qx || Math.abs(p.y - c.y) > qy)) continue;
    best = corner;
    bestDistance = d;
  }
  return best;
}

/**
 * The scale a drag of `corner` to `pointer` gives the selection `bounds`,
 * about the opposite corner, within [`min`, `max`]. The pointer is
 * projected onto the diagonal, as `resizeImage` does, so the size follows
 * the pen smoothly whichever way it strays, and a drag across the anchor
 * stops at `min` rather than flipping the selection. A box with no extent
 * stays at 1.
 */
export function cornerScale(
  bounds: Bounds,
  corner: ImageCorner,
  pointer: Pt,
  min: number,
  max: number,
): number {
  const [sx, sy] = CORNER_SIGNS[corner];
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  const diagonal = w * w + h * h;
  if (!(diagonal > 0) || !Number.isFinite(diagonal)) return 1;
  const anchor = anchorCorner(bounds, corner);
  const along = ((pointer.x - anchor.x) * sx * w + (pointer.y - anchor.y) * sy * h) / diagonal;
  if (!Number.isFinite(along)) return 1;
  return Math.min(Math.max(along, min), Math.max(min, max));
}

/**
 * The smallest scale that keeps the selection's longer side at least
 * `minSide` long (page px; the caller converts a screen length). Never above
 * 1, so a selection already smaller than that can stay as it is.
 */
export function minScaleForSide(bounds: Bounds, minSide: number): number {
  const longer = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  if (!(longer > 0) || !Number.isFinite(longer)) return 1;
  return Math.min(1, Math.max(0, minSide) / longer);
}

/** `b` scaled by `k` about `anchor`. */
export function scaleBounds(b: Bounds, anchor: Pt, k: number): Bounds {
  const x0 = anchor.x + (b.minX - anchor.x) * k;
  const x1 = anchor.x + (b.maxX - anchor.x) * k;
  const y0 = anchor.y + (b.minY - anchor.y) * k;
  const y1 = anchor.y + (b.maxY - anchor.y) * k;
  return {
    minX: Math.min(x0, x1),
    minY: Math.min(y0, y1),
    maxX: Math.max(x0, x1),
    maxY: Math.max(y0, y1),
  };
}

// --- Turning a selection by its knob ----------------------------------------
//
// Below the frame hangs a rotate knob on a stem, as below a picture: turning
// it turns the whole selection about the middle of its bounds
// (`ReorientElements`), snapping onto quarter turns (`sweptTurn`).

/** The middle of a bounds box: what a selection turns and flips about. */
export function boundsCentre(b: Bounds): Pt {
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

/** Where the rotate knob sits: `offset` page px below the middle of the frame's bottom edge. */
export function selectionKnobPoint(frame: Bounds, offset: number): Pt {
  return { x: (frame.minX + frame.maxX) / 2, y: frame.maxY + offset };
}

/** Whether a press at `p` grabbed the knob of `frame`, answering across `radius` (page px). */
export function hitSelectionKnob(frame: Bounds, p: Pt, offset: number, radius: number): boolean {
  const knob = selectionKnobPoint(frame, offset);
  return Math.hypot(p.x - knob.x, p.y - knob.y) <= radius;
}

/** A text box's frame, given the height the view measured for an auto-height one. */
export function textBoxFrame(box: TextBoxElement, measuredHeight: number): BoxFrame {
  return { x: box.x, y: box.y, w: box.w, h: box.h ?? Math.max(0, measuredHeight) };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Where a lasso was drawn, beside what it picked up (FineNotes#210): the
 * loop's bounds and the bounds of the selection it made, both page space,
 * on page `pageId`.
 */
export interface DrawnArea {
  pageId: string;
  loop: Bounds;
  picked: Bounds;
}

/**
 * The patch of page a selection's picture (Screenshot, Ask AI) takes. While
 * the selection is still the one the lasso made, that is the loop as drawn:
 * ink partly inside is cut at its edge, and does not stretch the picture
 * towards it. After a move the loop goes along; after anything else (a
 * resize, another selection, a page change) it is the selection's bounds
 * `now` with `pad` round them. Null when nothing is selected.
 */
export function selectionPatchBounds(
  area: DrawnArea | null,
  pageId: string,
  now: Bounds | null,
  pad: number,
): Bounds | null {
  if (!now) return null;
  if (area && area.pageId === pageId) {
    const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
    const { picked, loop } = area;
    if (
      same(now.maxX - now.minX, picked.maxX - picked.minX) &&
      same(now.maxY - now.minY, picked.maxY - picked.minY)
    ) {
      const dx = now.minX - picked.minX;
      const dy = now.minY - picked.minY;
      return {
        minX: loop.minX + dx,
        minY: loop.minY + dy,
        maxX: loop.maxX + dx,
        maxY: loop.maxY + dy,
      };
    }
  }
  return { minX: now.minX - pad, minY: now.minY - pad, maxX: now.maxX + pad, maxY: now.maxY + pad };
}
