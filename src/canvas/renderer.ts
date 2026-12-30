/**
 * Paginated wet/dry canvas renderer (DOM).
 *
 * Three stacked, viewport-sized canvases share one transform that maps **layout
 * space** to device pixels: `device = (layout - scrollY) * scale * dpr`. Keeping
 * the canvases the size of the visible viewport (not the whole document) avoids
 * iOS WebKit's max-canvas-dimension limits and keeps fills cheap.
 *
 * - **backdrop**: the desk and the page shadows. Repainted every frame; it is
 *   a fill and a few blits.
 * - **dry**: the pages themselves — paper, rules or PDF, placed images,
 *   committed ink — blitted from cached **tiles** (`./tile-grid`). A scroll frame draws only
 *   bitmaps; nothing is re-outlined. Tiles are rasterised at the settled zoom
 *   (a *level*), scaled while a pinch is in flight, and rasterised afresh
 *   once it settles. A missing tile is rasterised inside the frame when the
 *   frame's budget allows, or drawn from the last level's tiles or the
 *   page's low-resolution preview until it does; with neither, it is
 *   rasterised anyway — the dry layer never shows a hole where a page is.
 *   What changes on a page is painted again in place on the tiles over it
 *   (`invalidateRegion`), and while the view stays, the dry layer draws only
 *   those px again.
 * - **wet**: the in-progress stroke, drawn synchronously per input sample for
 *   the lowest perceptible latency — and an image while it is being dragged.
 *
 * Tracing a stroke (`ink/freehand.ts`) is work, so each stroke's runs and
 * their `Path2D`s are cached against a fingerprint of its points: a moved or
 * re-pointed stroke is traced again, an untouched one never is.
 *
 * ## The coordinate contract
 *
 * Strokes are stored in **page space** (page-local, fixed intrinsic page size).
 * Each page has a box in **layout space** (`src/canvas/page-layout.ts`), and the
 * view picks the scale that fits layout space into the window. Every tile is
 * therefore rasterised in page space and clipped to the page rectangle — a
 * stroke that ran off the edge stays off the edge, and no viewport dimension
 * is ever written back into a stored coordinate. That one-way street is the
 * cross-device ink-drift fix the whole product rests on.
 */

import { paintWritingGuides } from "./writing-guides";
import type { WritingGuideStyle } from "../model/writing-guides";
import { marginBackdrop, marginStrips } from "../model/page-margin";
import { marginPaper, marginPhase } from "./margin-paper";
import { DEFAULT_HIGHLIGHTER_ALPHA } from "../constants";
import { LIGHT_PAPER, type PaperTheme, deskFor, inkShade, pageLook, shownColor } from "./backdrop";
import { strokeDashed, strokeDashedStretches } from "./dash-paint";
import { erasingLook } from "./erase-look";
import {
  DAY_HIGHLIGHTER_BLEND,
  type InkShade,
  NIGHT_HIGHLIGHTER_BLEND,
  nightColor,
  nightHighlighter,
} from "./night";
import { type InkRun, inkRuns, traceRun } from "../ink/freehand";
import {
  type ShapeDecor,
  type StrokeStyle,
  decorOf,
  penFor,
  pressureFor,
  styleOf,
} from "./stroke-style";
export { type ShapeDecor, type StrokeStyle, decorOf, penFor, styleOf } from "./stroke-style";
import { type RunBox, stretchesWithin } from "../ink/run-window";
import { addDamage, damageArea, grow, rectArea, rectsMeet, staleRect, unite } from "./damage";
import { type PixelRect, boxPixelRect, inkPixelRect } from "./layer-rect";
import { widestTiltFactor } from "../ink/tilt";
import { MAX_TAPE_HEIGHT, isTape, tapesLast } from "../model/cover-tape";
import { tapeCoverBox } from "../model/tape-union";
import { paintTape, paintTapeGroup, paintTapes } from "./tape-paint";
import { TapeSheets } from "./tape-sheets";
import { ownerOf } from "./mirrors";
import { inkBounds, taskBoxRect } from "../model/tasks";
import {
  type Backdrop,
  type Bounds,
  type ImageCrop,
  type ImageElement,
  type InkDocument,
  type InkTask,
  type InkTip,
  type Page,
  type PageGeometry,
  type Stroke,
  type GraphElement,
  type EquationElement,
  type TableElement,
  type TextBoxElement,
  type Tool,
  strokeBounds,
} from "../model/document";
import {
  type CellRef,
  type TableLayout,
  fillRuns,
  cellStyle,
  layoutTable,
  tableLayoutKey,
} from "./table-layout";
import { imageBounds, rotationOf } from "./image-geometry";
import { paintFoldedNote, paintStickyPaper, withinNote } from "./sticky-paper";
import {
  type Affine,
  isNoteInk,
  noteIdsOf,
  noteMove,
  noteOfText,
  noteTextMoved,
  noteTextToPage,
} from "../model/sticky-notes";
import { paintGraph } from "./graph-paint";
import { paintEquation } from "./equation-paint";
import { equationBounds } from "../model/equation";
import { type RoutedConnector, paintConnector, paintConnectors } from "./connector-paint";
import { graphBounds } from "../model/graph-element";
import type { DocumentLayout, PageBox } from "./page-layout";
import { pagesAhead } from "./look-ahead";
import { type GridPhase, gridPhase, joinLines, joinedSides } from "./page-join";
import { relativeLuminance } from "../model/cover";
import { pageOutline, panelGrey } from "./eink-paper";
import {
  baselineOffset,
  canvasFont,
  cornerRadiusOf,
  decorationMetrics,
  layoutTextBox,
  traceBoxPath,
  type TextBoxLayout,
} from "./text-layout";
import type { TextStyle } from "../model/text-style";
import { displayText } from "../model/text-links";
import { layoutMarkdownOn, paintMarkdownText } from "./markdown-paint";
import { normalizeBorder, shownCase } from "../model/text-style";
import { splitFill } from "../model/shape-style";
import { type PageTexts, furnitureText } from "../model/furniture";
import {
  hiddenSignature,
  onShownLayers,
  onTopLayer,
  paintLayers,
  shownInLayers,
  withShownLayers,
} from "../model/layers";
import { pinchDryTransform } from "./dry-pinch";
import { HEAD_MAX, type OutlineOp, dashPattern, shapeGeometry } from "./shape-decor";
import {
  ByteLru,
  TILE_SIZE,
  type TileRect,
  panTileBytes,
  previewScale,
  quantiseLevel,
  rasterSize,
  tileKey,
  tilesCovering,
  tilesForBounds,
} from "./tile-grid";
import {
  SELECTION_RASTER_MIN_STROKES,
  selectionRasterBox,
  selectionRasterDetail,
} from "./selection-raster";
import type { ViewportState } from "./viewport";

/** How strongly ink a playing recording has not reached yet is drawn (2.5). */
const FADED_INK_ALPHA = 0.22;
/** The veil over the part of a picture a crop leaves out. A real colour: canvas ignores `var(--…)`. */
const CROP_VEIL = "rgba(0, 0, 0, 0.55)";
/**
 * The lasso's and the selection box's line: Goodnotes' blue (Joost's
 * recording, 2026-10-30), the same as the kept loop's (`--gob-lasso` in
 * styles.css). A real colour, as above.
 */
const SELECTION_LINE = "#1a6fd6";
/** The class that hides the wet layer while nothing is being drawn on it. */
const WET_HIDDEN = "goodobsidian-wet-hidden";

/** Header and page-number type: a real family list (canvas reads no CSS variables). */
const FURNITURE_FONT = '13px "Helvetica Neue", Helvetica, Arial, sans-serif';
/** How far the header and footer sit from the page's top and bottom edges, page px. */
const FURNITURE_MARGIN = 26;

/**
 * Print a page's header and page number (`model/furniture`) in a quiet
 * grey, in page space: the header top left, the number bottom centre or
 * right. Paper furniture, so it is drawn under the ink.
 */
export function paintFurniture(
  ctx: CanvasRenderingContext2D,
  geometry: PageGeometry,
  texts: PageTexts,
  night: boolean,
): void {
  if (!texts.header && !texts.footer) return;
  ctx.save();
  ctx.font = FURNITURE_FONT;
  ctx.fillStyle = night ? "#8b8f97" : "#9aa0a8";
  ctx.textBaseline = "middle";
  const side = Math.max(24, geometry.width * 0.06);
  if (texts.header) {
    ctx.textAlign = "left";
    ctx.fillText(texts.header, side, FURNITURE_MARGIN, geometry.width - 2 * side);
  }
  if (texts.footer) {
    const right = texts.align === "right";
    ctx.textAlign = right ? "right" : "center";
    ctx.fillText(
      texts.footer,
      right ? geometry.width - side : geometry.width / 2,
      geometry.height - FURNITURE_MARGIN,
    );
  }
  ctx.restore();
}

/** A selection box, together with the page it belongs to. */
export interface PageSelection {
  pageIndex: number;
  bounds: Bounds;
}

/**
 * Synchronous backdrop painting, for the scroll path. Implementations must not
 * block: anything that needs I/O (a PDF raster) draws a placeholder now and
 * asks for a repaint when the bitmap lands.
 *
 * The asynchronous form is `BackdropRenderer` in `./backdrop` — the interface
 * contracts/api.md §4 specifies. `VaultBackdropRenderer` implements both.
 */
/** Where and how a backdrop is painted ({@link BackdropPainter.paint}). */
export interface PaintTarget {
  deviceScale: number;
  region?: Bounds;
  paper?: PaperTheme;
  /** Joined pages: where the page lies in its run, so a grid runs on (`gridPhase`). */
  phase?: GridPhase;
}

export interface BackdropPainter {
  /** Called once per screen paint, never once per ink tile or sidebar thumbnail. */
  prepare?: (
    visible: Array<{ backdrop: Backdrop; geometry: PageGeometry; region: Bounds }>,
    /** The ink tiles' level: device px per page px. */
    deviceScale: number,
    /** The zoom is mid-change: the level is not settled. */
    transient: boolean,
    /** The view is moving (or rested less than `REST_MS` ago). */
    moving?: boolean,
    /**
     * Pages near the view but not on it, those a scroll shows next first
     * (`pagesAhead`), for the painter to have ready before they arrive.
     */
    near?: Array<{ backdrop: Backdrop; geometry: PageGeometry }>,
    /** The paper the view shows its pages on: with dark pages, images are readied dark. */
    paper?: PaperTheme,
  ) => void;
  /** The screen it draws for is `width` x `height` device px (FineNotes#298: caches sized to it). */
  setScreen?: (width: number, height: number) => void;
  /**
   * `weight` thickens synthetic rules for a small thumbnail (default 1).
   * `target.paper` is the paper theme the caller paints the rest of the page
   * in (light or dark pages), so backdrop and ink always agree; without it,
   * the painter's own.
   */
  paint(
    ctx: CanvasRenderingContext2D,
    backdrop: Backdrop,
    geometry: PageGeometry,
    weight?: number,
    target?: PaintTarget,
  ): void;
  /** Whether painting `backdrop` now already has a ready raster cached (thumbnails skip uncached renders while scrolling). */
  isCached?: (backdrop: Backdrop, geometry: PageGeometry, targetScale?: number) => boolean;
  /** What it holds, for the diagnostic HUD. */
  diagnostics?: () => string;
}

/**
 * Synchronous image painting, for the scroll path — the image counterpart of
 * {@link BackdropPainter}. The renderer has already moved `ctx` to the
 * image's top-left corner and applied its rotation, so an implementation
 * draws into the box `(0, 0, image.w, image.h)` in page units. It must not
 * block: a picture not decoded yet draws a stand-in now and asks for a
 * repaint when its bitmap lands.
 *
 * `deviceScale` is how many device pixels one page unit covers where this
 * paint will be seen (a tile's level, a thumbnail's scale), which picks the
 * resolution to decode at.
 */
export interface ImagePainter {
  paintImage(ctx: CanvasRenderingContext2D, image: ImageElement, deviceScale: number): void;
}

/**
 * Draw one placed image in page space: translate to its centre, rotate,
 * mirror it when flipped, and hand the painter its unrotated box. Shared by
 * the tiles, the page preview, the wet-layer drag preview and the sidebar
 * thumbnails. The painter draws the crop into that box as usual; the mirror
 * applies to what it drew, which is why a stored crop stays in fractions of
 * the source file. A sticky note's `noteText` is drawn over its ink, turned
 * with the note but never mirrored, in the colours the page shows;
 * a folded note is only its icon, with neither.
 */
export function drawPlacedImage(
  ctx: CanvasRenderingContext2D,
  image: ImageElement,
  painter: ImagePainter | null,
  deviceScale: number,
  inkOnNote?: () => void,
  noteText: readonly TextBoxElement[] = [],
  night = false,
): void {
  if (!(image.w > 0) || !(image.h > 0)) return;
  // A sticky note is paper painted here, so it needs no painter.
  const sticky = image.sticky;
  if (!sticky && !painter) return;
  if (sticky?.folded) {
    ctx.save();
    if (image.opacity !== undefined) ctx.globalAlpha *= image.opacity;
    paintFoldedNote(ctx, image, shownColor(sticky.color, night, true));
    ctx.restore();
    return;
  }
  ctx.save();
  if (image.opacity !== undefined) ctx.globalAlpha *= image.opacity;
  ctx.translate(image.x + image.w / 2, image.y + image.h / 2);
  const rotation = rotationOf(image);
  if (rotation !== 0) ctx.rotate(rotation);
  if (image.flipX === true || image.flipY === true) {
    ctx.scale(image.flipX === true ? -1 : 1, image.flipY === true ? -1 : 1);
  }
  ctx.translate(-image.w / 2, -image.h / 2);
  if (sticky) paintStickyPaper(ctx, image.w, image.h, shownColor(sticky.color, night, true));
  else painter?.paintImage(ctx, image, deviceScale);
  ctx.restore();
  // The note's ink and text, over its paper and never past its edge.
  if (sticky && (inkOnNote || noteText.length > 0)) {
    withinNote(ctx, image, () => {
      inkOnNote?.();
      if (noteText.length === 0) return;
      const m = noteTextToPage(image);
      ctx.save();
      ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      for (const box of noteText) paintTextBox(ctx, box, night);
      ctx.restore();
    });
  }
}

/**
 * The text boxes that are `note`'s typed text on `page`, drawn with it,
 * leaving out those whose ids are in `skip` (shown by their textarea).
 */
function noteTextOn(
  page: { textBoxes: readonly TextBoxElement[] },
  note: ImageElement,
  skip: ReadonlySet<string> = EMPTY_IDS,
): TextBoxElement[] {
  if (!note.sticky || note.sticky.folded) return [];
  return page.textBoxes.filter((box) => box.onSticky === note.id && !skip.has(box.id));
}

const EMPTY_IDS: ReadonlySet<string> = new Set();

/**
 * The colour a page's paper is: its backdrop's `paperColor` (a cover's
 * cloth, a coloured paper), else the theme's paper; with dark pages, as
 * `pageLook` shows it. Whatever lies under the page, or is filled before its
 * backdrop, is this colour — so an edge pixel the page only partly covers
 * blends with its own paper. White there drew a light line along a cover's
 * edges (Joost, 2026-09-24).
 */
export function paperColorOf(page: Page, theme: PaperTheme): string {
  return pageLook(page.backdrop, theme).paper;
}

/**
 * A page's paper through `painter`. On a page with a margin
 * (`model/page-margin.ts`) a paper page keeps its ruling in its frame (a PDF
 * is fitted into its frame by the painter) and each margin is drawn on its
 * own paper, plain unless one was chosen. `marginsOnly`: just the margins,
 * for an export's ink layer laid over the PDF page.
 */
export function paintPagePaper(
  painter: BackdropPainter,
  ctx: CanvasRenderingContext2D,
  page: Page,
  weight: number,
  target: PaintTarget,
  marginsOnly = false,
): void {
  const { backdrop, geometry } = page;
  // A grid runs on over a join only where it fills the page edge to edge.
  const { phase: _phase, ...framed } = target;
  // Each strip is drawn from its own corner, phased so its lines fall on the room's one grid.
  const margin = marginPaper(page);
  if (margin) {
    for (const strip of marginStrips(page)) {
      const phase = marginPhase(page, strip);
      paintInStrip(painter, ctx, margin, strip, weight, phase ? { ...framed, phase } : framed);
    }
  }
  if (marginsOnly) return;
  if (backdrop.kind !== "pdf" && backdrop.frame) {
    paintInStrip(painter, ctx, backdrop, backdrop.frame, weight, framed);
  } else {
    painter.paint(ctx, backdrop, geometry, weight, target);
  }
}

/** One paper drawn as a page of its own, moved into `strip` and clipped to it. */
function paintInStrip(
  painter: BackdropPainter,
  ctx: CanvasRenderingContext2D,
  backdrop: Backdrop,
  strip: { x: number; y: number; width: number; height: number },
  weight: number,
  target: PaintTarget,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(strip.x, strip.y, strip.width, strip.height);
  ctx.clip();
  ctx.translate(strip.x, strip.y);
  const region = target.region;
  painter.paint(ctx, backdrop, { width: strip.width, height: strip.height }, weight, {
    ...target,
    ...(region
      ? {
          region: {
            minX: region.minX - strip.x,
            minY: region.minY - strip.y,
            maxX: region.maxX - strip.x,
            maxY: region.maxY - strip.y,
          },
        }
      : {}),
  });
  ctx.restore();
}

/**
 * Paint a stroke's runs (`inkRuns`) in the context's current `fillStyle`:
 * each one a line of its own width, round at the caps and the joins, drawn
 * by the canvas's stroke so a line that crosses itself is still one shape.
 * A highlighter's chisel run is filled instead (`ink/chisel.ts`).
 * `paths` are the runs' cached `Path2D`s, when there are any.
 */
export function paintInk(
  ctx: CanvasRenderingContext2D,
  runs: readonly InkRun[],
  paths?: readonly Path2D[],
): void {
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  runs.forEach((run, i) => {
    const path = paths?.[i] ?? pathOf(run);
    // A chisel tip's run is the outline it sweeps.
    if (run.chisel) {
      ctx.fill(path);
      return;
    }
    ctx.lineWidth = run.width;
    if (run.dash) strokeDashed(ctx, run, path);
    else ctx.stroke(path);
  });
}

/**
 * The stretches of a run (`stretchesWithin`) as one `Path2D`, so the canvas
 * still strokes them as one shape: where two of them cross, the ink is laid
 * down once, as when the run is drawn whole.
 */
function pathOfStretches(run: InkRun, stretches: readonly number[]): Path2D {
  const count = Math.floor(run.pts.length / 2);
  const whole = stretches.length === 2 && stretches[0] === 0 && stretches[1] === count - 1;
  if (whole || run.closed) return pathOf(run);
  const path = new Path2D();
  const { pts } = run;
  for (let s = 0; s + 1 < stretches.length; s += 2) {
    const first = stretches[s];
    const last = stretches[s + 1];
    if (run.chisel) {
      // The tip sweeps each segment by itself, so a stretch traces as the run does.
      traceRun(path, { ...run, pts: pts.slice(2 * first, 2 * last + 2) });
      continue;
    }
    path.moveTo(pts[2 * first], pts[2 * first + 1]);
    for (let i = first + 1; i <= last; i++) path.lineTo(pts[2 * i], pts[2 * i + 1]);
    if (first === last) path.lineTo(pts[2 * first], pts[2 * first + 1]);
  }
  return path;
}

/**
 * Stroke (or fill, for chisel) the matching stretches of `run` directly on
 * `ctx`, avoiding per-frame `Path2D` allocation in {@link Renderer.repairWetRuns}.
 */
function strokeStretchesDirect(
  ctx: CanvasRenderingContext2D,
  run: InkRun,
  stretches: readonly number[],
): void {
  const count = Math.floor(run.pts.length / 2);
  const whole = stretches.length === 2 && stretches[0] === 0 && stretches[1] === count - 1;
  if (run.dash) {
    ctx.lineWidth = run.width;
    strokeDashedStretches(ctx, run, stretches);
    return;
  }
  ctx.beginPath();
  if (whole || run.closed) {
    traceRun(ctx, run);
  } else {
    const { pts } = run;
    for (let s = 0; s + 1 < stretches.length; s += 2) {
      const first = stretches[s];
      const last = stretches[s + 1];
      if (run.chisel) {
        traceRun(ctx, { ...run, pts: pts.slice(2 * first, 2 * last + 2) });
        continue;
      }
      ctx.moveTo(pts[2 * first], pts[2 * first + 1]);
      for (let i = first + 1; i <= last; i++) ctx.lineTo(pts[2 * i], pts[2 * i + 1]);
      if (first === last) ctx.lineTo(pts[2 * first], pts[2 * first + 1]);
    }
  }
  if (run.chisel) {
    ctx.fill();
  } else {
    ctx.lineWidth = run.width;
    ctx.stroke();
  }
}

/** A run's polyline as a `Path2D`. */
export function pathOf(run: InkRun): Path2D {
  const path = new Path2D();
  traceRun(path, run);
  return path;
}

/** What the diagnostic HUD shows about the cache. */
export interface RenderStats {
  level: number;
  tiles: number;
  tileBytes: number;
  previews: number;
  /** Paints of the whole dry layer so far: a frame of one costs far more than its drawing calls. */
  wholePaints: number;
}

const EMPTY_LAYOUT: DocumentLayout = {
  boxes: [],
  width: 0,
  height: 0,
  direction: "vertical",
  fitWidth: 0,
};

/**
 * Floor for the tile budget. iOS caps a page's total canvas memory hard, and
 * the three viewport canvases already take their share; 48 MB is 48 full
 * tiles — a couple of iPad screens' worth plus a ring around them.
 */
const MIN_TILE_BUDGET = 48 * 1024 * 1024;
/** The budget also scales with the viewport, or a huge desktop pane would thrash. */
const TILE_BUDGET_VIEWPORTS = 2.5;
const PREVIEW_BUDGET = 24 * 1024 * 1024;
/**
 * How far ink can reach past a stroke's centreline, in page px: half the
 * widest nib (size 12 × the highlighter's 4× scale). Tiles overlapping a
 * stroke by this much must draw it.
 */
const INK_PAD = 24;
/** Tiles this far (device px) beyond the viewport are rasterised ahead of a scroll. */
const PREFETCH_MARGIN = TILE_SIZE;
/** A join's mark on the desk: CSS px from the paper, long and wide. Short enough
 * for the 12 px of desk above and below a row of pages at the fit. */
const JOIN_MARK_GAP = 3;
const JOIN_MARK_LENGTH = 7;
const JOIN_MARK_WIDTH = 2;
/** Its colour on a dark desk and on a light one. */
const JOIN_MARK_ON_DARK = "rgba(255, 255, 255, 0.4)";
const JOIN_MARK_ON_LIGHT = "rgba(0, 0, 0, 0.3)";

/** The band of paper painted along a page's edges under its tiles, device px. */
const PAPER_EDGE = 2;
/** The page shadow: blur and downward offset, in CSS px. */
const SHADOW_BLUR = 14;
const SHADOW_OFFSET_Y = 3;

/** Any page whole, as a stale area: finite, as `staleRect` needs, and clipped to the raster there. */
const WHOLE_PAGE: Bounds = { minX: -1e7, minY: -1e7, maxX: 1e7, maxY: 1e7 };

interface Tile {
  canvas: HTMLCanvasElement;
  pageId: string;
  level: number;
  rect: TileRect;
  /**
   * Page px of the tile drawn from an older state of the page: painted
   * again in place before the tile is next shown ({@link Renderer.invalidateRegion}).
   */
  stale?: Bounds;
  /**
   * Page px drawn from an older backdrop (a PDF raster that has since
   * landed sharper): painted again in place when a frame has the time,
   * shown as it is until then.
   */
  soft?: Bounds;
}

interface Preview {
  canvas: HTMLCanvasElement;
  scale: number;
  /**
   * The part of the page it shows, page px, when that is not the whole
   * page: an endless board's preview covers its drawing and a screen around
   * it ({@link Renderer.setPreviewWindow}).
   */
  window?: Bounds;
  /** As a tile's: page px painted again in place before it is next drawn. */
  stale?: Bounds;
  /** As a tile's: an older backdrop, painted again when there is time. */
  soft?: Bounds;
}

/**
 * The view a dry layer is painted in: where its top-left device px lies in
 * layout space, as `scrollY` and the layout origin's `originX` (CSS px from
 * its left edge). With overscan it reaches past the view on every side.
 */
interface DryView {
  scrollY: number;
  originX: number;
}

/**
 * What the dry layer shows: the scale, size and look it was painted at
 * (`key`), of which document, in which view (`paint`). While these stay, a
 * repaint draws only what changed since ({@link Renderer.renderDocument}),
 * and a scroll the overscan still covers only moves the canvas. `clipped`:
 * only the part in view was painted (mid-zoom), so the next paint is whole.
 */
interface DryShown {
  key: string;
  /** {@link dryKey} without `view.scale`: used to CSS-scale the dry layer mid-pinch. */
  baseKey: string;
  scale: number;
  doc: InkDocument;
  layout: DocumentLayout;
  paper: PaperTheme;
  selection: boolean;
  paint: DryView;
  clipped: boolean;
}

/**
 * A frame of the stroke being written repaints only what changed while that
 * is under this share of the wet layer; past it the layer is cleared whole.
 */
const WET_REPAIR_SHARE = 0.5;

/**
 * How far the dry layer reaches past the view on each side with overscan
 * on ({@link Renderer.useOverscan}): this share of the view's width and
 * height, and at most this many CSS px.
 */
const OVERSCAN_SHARE = 0.15;
const OVERSCAN_MAX = 200;

/**
 * A dry layer painted whole while the view moves is painted this share of
 * its overscan ahead of the move, so the move goes on for longer before the
 * next whole paint; the rest stays behind it, for a finger that turns back.
 */
const OVERSCAN_LEAD = 0.75;

/**
 * Where to put a dry layer painted whole, along one axis: its shift from
 * the middle, CSS px on whole device px. `moved` is how far the picture
 * went along the axis since the last paint (CSS px, its sign the way the
 * layer shifts), `margin` the overscan a side. A layer shifted against the
 * move has more of itself where the view is going. Still: the middle.
 */
export function overscanLead(moved: number, margin: number, dpr: number): number {
  if (margin <= 0 || Math.abs(moved) * dpr < 1) return 0;
  const lead = Math.round(margin * OVERSCAN_LEAD * dpr) / dpr;
  return moved > 0 ? -lead : lead;
}

/**
 * Damage over this share of the dry layer is drawn as one full repaint:
 * clipping saves nothing then, and every tile is visited once either way.
 */
const DRY_DAMAGE_SHARE = 0.5;

/**
 * Longest side of a windowed preview, device px (16 MB at most). A board's
 * page is many screens across: its whole-page preview at the usual 1024 px
 * was too coarse to read ink by, so its preview covers less, more finely.
 */
const WINDOWED_PREVIEW_MAX_SIDE = 2048;

interface ReachEntry {
  size: number;
  shape: boolean;
  heads: boolean;
  count: number;
  ends: readonly [number, number, number, number];
  pts: readonly number[];
  tilt: readonly number[] | undefined;
  bounds: Bounds | null;
}

interface PathEntry {
  /**
   * What it was traced from besides the points array: the pressure setting,
   * the nib, the tip, the dashes, the point count and both end points. Compared field by field:
   * this runs for every stroke of a page on every tile painted, and building
   * a string key each time showed in the eraser's profile.
   */
  pressure: boolean;
  size: number;
  nib: number | undefined;
  tip: InkTip | undefined;
  dash: Stroke["dash"];
  dashFrom: number | undefined;
  count: number;
  ends: readonly [number, number, number, number];
  /** The points array traced: a command that replaces it is always a change. */
  pts: readonly number[];
  /** The altitudes traced with them (`Stroke.tilt`), which a piece gets anew. */
  tilt: readonly number[] | undefined;
  /** The stroke's runs, and a `Path2D` for each. */
  runs: InkRun[];
  paths: Path2D[];
  /** Centreline bounds padded by the nib, so an overlap test is enough. */
  bounds: Bounds | null;
}

interface ShadowSprite {
  canvas: HTMLCanvasElement;
  /** Blur margin around the core, in device px. */
  margin: number;
  core: number;
  key: string;
}

/** One of the three stacked viewport canvases, and the context it is drawn through. */
/**
 * The wet layer's content as a paint call: `paint` draws it in page
 * `pageIndex`'s local space, `scale` being the target's CSS px per page px.
 */
interface WetReplay {
  pageIndex: number;
  paint: (ctx: CanvasRenderingContext2D, scale: number) => void;
  /** Drawn past its sheet too, over the gap to the next. */
  loose?: boolean;
}

interface Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

/** A canvas and its 2D context; `desynchronized` asks for the low-latency kind. */
function layerOf(canvas: HTMLCanvasElement, desynchronized: boolean): Layer {
  const context = canvas.getContext("2d", { desynchronized });
  if (context === null) throw new Error("FineNotes: this canvas has no 2D context");
  return { canvas, ctx: context };
}

/**
 * The selection's dashed line, 1.5 CSS px wide with 6 px dashes and 4 px
 * gaps at any zoom: `scale` is CSS px per unit of the space `ctx` is in.
 */
function selectionLine(ctx: CanvasRenderingContext2D, scale: number): void {
  ctx.strokeStyle = SELECTION_LINE;
  ctx.lineWidth = 1.5 / scale;
  ctx.setLineDash([6, 4].map((length) => length / scale));
}

/** Give the backing store back now; iOS holds canvas memory until then. */
function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function overlaps(a: Bounds, b: Bounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** How the ink inside a sticky note is drawn, as the page's ink is around it. */
export interface InkPass {
  usePressure: boolean;
  /** For a picture of the page on its own: images playing over the tiles are drawn still. */
  still?: boolean;
  /** Strokes the eraser is taking away, by id. */
  hidden?: ReadonlySet<string>;
  /** Strokes the eraser is cutting, and the pieces they leave. */
  replaced?: ReadonlyMap<string, readonly Stroke[]>;
  /** Strokes (or cut pieces) the eraser is taking away, drawn grey until it lifts (`erase-look`). */
  greyed?: ReadonlySet<string>;
}

/** Strips of one drag joined while the pen still moves, at most. */
const WET_JOINED_TAPES = 12;

export class Renderer {
  /** How opaque highlighter ink is drawn, 0..1. The surface sets it from the settings. */
  highlighterAlpha = DEFAULT_HIGHLIGHTER_ALPHA;
  /** Optional non-printing writing guide overlay painted above the page paper. */
  writingGuides: WritingGuideStyle | null = null;
  /**
   * Paper colours. Paper-white by default; dark pages are a view setting,
   * and whoever changes this must {@link invalidateAll}: tiles hold colour.
   */
  paper: PaperTheme = LIGHT_PAPER;
  /** The desk the last frame was painted on (`deskFor`): the theme's, unless a page matched it. */
  desk = LIGHT_PAPER.desk;

  /** The desk alone, under the dry layer ({@link renderBackdrops}). */
  private readonly backdrop: Layer;
  /** What the backdrop layer holds, so it is painted only when that changes. */
  private backdropDesk = "";
  private backdropSize = { w: 0, h: 0 };
  /** The pages, blitted from tiles. */
  private dry: Layer;
  /** Whatever is in flight: a stroke, a lasso, a dragged selection or picture. */
  private readonly wet: Layer;
  /**
   * What the wet layer shows, as a function that paints it again in its
   * page's space at any resolution, for the Zoom box ({@link paintWetInto});
   * null when it shows nothing, or something only its pixels hold.
   */
  private wetReplay: WetReplay | null = null;
  /**
   * What the stroke being written was last drawn under ({@link wetInkKey}),
   * while the wet layer still shows that frame: the next frame may then
   * repaint only what changed. Null once anything else touched the layer.
   */
  private wetInk: {
    pageIndex: number;
    deviceScale: number;
    originX: number;
    scrollY: number;
    boxX: number;
    boxY: number;
    width: number;
    height: number;
    joined: boolean;
    tool: Tool;
    color: string;
    shade: InkShade;
    alpha: number;
  } | null = null;
  /** The picture of the selection being dragged ({@link blitSelectionRaster}). */
  private selectionRaster: {
    selection: readonly Stroke[];
    /** Device px per page px of the view it was made for. */
    base: number;
    /** How many times that the picture holds (`selectionRasterDetail`); 0 before it is made. */
    detail: number;
    usePressure: boolean;
    shade: InkShade;
    alpha: number;
    canvas: HTMLCanvasElement | null;
    x: number;
    y: number;
  } | null = null;
  /** The wet layer holds pixels {@link wetReplay} cannot paint again. */
  private wetRaster = false;
  /** The viewport canvases' size in CSS px, and device px per CSS px. */
  private screen = { width: 0, height: 0, dpr: 1 };
  /** The view, in layout space; see {@link setViewport}. */
  private view: ViewportState = { scrollY: 0, scale: 1, width: 0 };
  /** How far right of the canvases' left edge the layout's origin sits, in CSS px. */
  private originX = 0;
  /** The view's top-left at the last screen paint, layout px: which way it moves. */
  private lastLook: { x: number; y: number } | null = null;
  private layout: DocumentLayout = EMPTY_LAYOUT;
  /** The document last painted: the wet layer reads its pages' look from it. */
  private doc: InkDocument | null = null;
  /** What a header's `{title}` becomes: the notebook's name. */
  notebookTitle = "";
  private painter: BackdropPainter | null = null;
  private imagePainter: ImagePainter | null = null;
  /**
   * Images left out of tiles and previews: one being dragged is drawn on the
   * wet layer instead, so a move re-rasterises nothing until it ends.
   */
  private hiddenImages: ReadonlySet<ImageElement> = new Set();
  /** Images on a playing layer of their own ({@link setPlayedImages}). */
  private playedImages: ReadonlySet<ImageElement> = new Set();
  /** Strokes (by id) left out of tiles and previews: a lasso selection being dragged. */
  private hiddenStrokes: ReadonlySet<string> = new Set();
  /**
   * Cover tapes (by their owner's id) shown through in this view, a mirror
   * over a join with its owner: never in a file, an export or a thumbnail.
   */
  private revealedTapes: ReadonlySet<string> = new Set();
  /** Which tapes act as one on each page, and which changed since they were painted. */
  private readonly tapeSheets = new TapeSheets({
    revealed: (tape) => this.tapeRevealed(tape),
    alone: (tape) => this.hiddenStrokes.has(tape.id) || this.fadedStrokes.has(tape.id),
  });
  /** Strokes drawn pale: ink a recording's playback has not reached yet (2.5). */
  private fadedStrokes: ReadonlySet<string> = new Set();
  /** Tables left out of tiles and previews: a lasso selection being dragged. */
  private hiddenTables: ReadonlySet<TableElement> = new Set();
  /** Graphs left out of tiles and previews: a lasso selection being dragged, or one being explored. */
  private hiddenGraphs: ReadonlySet<GraphElement> = new Set();
  /** Equations left out of tiles and previews: a lasso selection being dragged, or one being edited. */
  private hiddenEquations: ReadonlySet<EquationElement> = new Set();
  /**
   * A note's text boxes (by id) left out of the tiles: those whose textarea
   * shows them, being typed in or held (`setHiddenText`).
   */
  private hiddenText: ReadonlySet<string> = new Set();
  /** Connectors (by id) left out of tiles and previews: drawn on the wet layer while dragged. */
  private hiddenConnectors: ReadonlySet<string> = new Set();
  /** A board's layers hidden on this device, by page id (`model/layer-view`). */
  private hiddenLayers = new Map<string, ReadonlySet<string>>();
  /** The cell being typed in, whose text its textarea shows instead. */
  private editingCell: { table: TableElement; cell: CellRef } | null = null;

  /** Device px per page px the tiles are rasterised at. 0 until the first frame. */
  private level = 0;
  /**
   * The level before the last settle, whose tiles stand in, scaled, for
   * any at the new level not made yet (0: none). Dropped once every tile on
   * screen is at the new level.
   */
  private fallbackLevel = 0;
  /** Per page, the widest ink reach {@link widestInk} has seen there. */
  private readonly widestSeen = new Map<string, number>();
  private readonly tiles = new ByteLru<Tile>(MIN_TILE_BUDGET, (tile) => releaseCanvas(tile.canvas));
  private readonly previews = new ByteLru<Preview>(PREVIEW_BUDGET, (p) => releaseCanvas(p.canvas));
  /** Where a page's preview should look, if not at the whole page ({@link setPreviewWindow}). */
  private previewWindow: ((box: PageBox) => Bounds | null) | null = null;
  private readonly paths = new WeakMap<Stroke, PathEntry>();
  /**
   * Cheap padded stroke bounds cached separately from {@link paths}, so a tile
   * can skip strokes outside its region without tracing their `Path2D` runs
   * first (FineNotes#201).
   */
  private readonly reaches = new WeakMap<Stroke, ReachEntry>();
  /**
   * How far {@link tracePage} has traced each page's ink (`next`), and for
   * which strokes: how many, and the first and last of them.
   */
  private readonly traced = new WeakMap<
    Page,
    { count: number; usePressure: boolean; next: number; first?: Stroke; tail?: Stroke }
  >();
  private shadow: ShadowSprite | null = null;
  /** What the dry layer shows, or null when it must be painted whole. */
  private dryShown: DryShown | null = null;
  /** The view at the last paint of the dry layer and its scale: how the view moves ({@link planDry}). */
  private dryLast: { view: DryView; scale: number } | null = null;
  /** Whole paints of the dry layer so far ({@link stats}). */
  private dryWholePaints = 0;
  /** Whether the last {@link renderDocument} only shifted the dry layer by CSS transform. */
  private dryMovedOnly = false;
  /**
   * Device px of the dry layer drawn from tiles that changed since it was
   * painted: while the view stays, the next paint draws these alone. A
   * pen event of the eraser blitted every tile on screen again, and that,
   * not the tiles' own painting, was most of what it cost.
   */
  private dryDamage: PixelRect[] = [];
  /** Whether the dry layer reaches past the view ({@link useOverscan}). */
  private overscanOn = false;
  /** How far it does, CSS px a side, whole device px each; 0 with it off. */
  private overscan = { x: 0, y: 0 };
  /** The CSS transform the dry layer was last given ({@link placeDry}), and its shift, CSS px. */
  private dryTransform = "";
  private dryShift = { x: 0, y: 0 };

  /**
   * `wetDesynchronized` asks for a low-latency context on the wet layer.
   * Only there: on iOS WebKit a desynchronized canvas can lose what it
   * shows once drawing stops, which the wet layer survives because every
   * pen sample redraws it, while committed ink on the dry layer would
   * disappear, or be left torn. So the backdrop and the dry layer never get
   * one.
   */
  constructor(
    backdrop: HTMLCanvasElement,
    dry: HTMLCanvasElement,
    wet: HTMLCanvasElement,
    wetDesynchronized: boolean,
  ) {
    this.backdrop = layerOf(backdrop, false);
    this.dry = layerOf(dry, false);
    this.wet = layerOf(wet, wetDesynchronized);
    this.wetAsked = wetDesynchronized;
    // The same WebKit can fail to clear a desynchronized canvas to
    // transparent, and the wet layer lies over the dry one: it is shown only
    // while something is drawn on it, so a stale frame can never hide ink.
    this.setWetVisible(false);
  }

  /** Whether the wet layer asked for a low-latency (`desynchronized`) context. */
  private readonly wetAsked: boolean;

  /**
   * The wet layer's low-latency context, for the HUD: `on` (granted), `asked`
   * (asked for and refused: browsers refuse it silently), `off` (not asked
   * for), or `?` where the browser cannot say.
   */
  wetLowLatency(): "on" | "asked" | "off" | "?" {
    if (!this.wetAsked) return "off";
    const ctx = this.wet.ctx as CanvasRenderingContext2D & {
      getContextAttributes?: () => { desynchronized?: boolean };
    };
    const granted = ctx.getContextAttributes?.().desynchronized;
    if (granted === undefined) return "?";
    return granted ? "on" : "asked";
  }

  /** Release every cached bitmap. The renderer is unusable afterwards. */
  destroy(): void {
    this.tiles.clear();
    this.previews.clear();
    if (this.shadow) releaseCanvas(this.shadow.canvas);
    this.shadow = null;
  }

  /** Size the three canvases to the pane: `width` x `height` CSS px at `dpr` device px each. */
  resize(width: number, height: number, dpr: number): void {
    this.screen = { width, height, dpr };
    // Sizing a canvas empties it.
    this.dryShown = null;
    // Never 0: a canvas of no size cannot be drawn into, and iOS reports one lost.
    const deviceWidth = Math.max(1, Math.round(width * dpr));
    const deviceHeight = Math.max(1, Math.round(height * dpr));
    // Whole device px, so the canvas and its tiles stay on the px grid.
    const margin = (side: number): number =>
      this.overscanOn ? Math.round(Math.min(side * OVERSCAN_SHARE, OVERSCAN_MAX) * dpr) : 0;
    const [mx, my] = [margin(width), margin(height)];
    this.overscan = { x: mx / dpr, y: my / dpr };
    for (const { canvas } of [this.backdrop, this.dry, this.wet]) {
      const over = canvas === this.dry.canvas;
      canvas.width = deviceWidth + (over ? 2 * mx : 0);
      canvas.height = deviceHeight + (over ? 2 * my : 0);
      canvas.style.width = `${width + (over ? (2 * mx) / dpr : 0)}px`;
      canvas.style.height = `${height + (over ? (2 * my) / dpr : 0)}px`;
    }
    if (this.overscanOn) {
      this.dry.canvas.style.left = `${-mx / dpr}px`;
      this.dry.canvas.style.top = `${-my / dpr}px`;
      this.placeDry({ x: 0, y: 0 });
    }
    this.viewportBytes = deviceWidth * deviceHeight * 4;
    this.applyTileBudget();
    // Sizing the wet canvas empties it; callers replay wet ink once the new viewport is set.
    this.wetInk = null;
  }

  /** Repaint any in-flight wet stroke or shape using the current viewport transform. */
  replayWet(): void {
    const replay = this.wetReplay;
    const box = replay ? this.layout.boxes[replay.pageIndex] : null;
    if (!replay || !box) return;
    const ctx = this.wet.ctx;
    this.toLayoutSpace(ctx);
    this.enterWetPage(ctx, box, replay.loose);
    replay.paint(ctx, this.safeScale);
    ctx.restore();
  }

  /** One pane's worth of device px, bytes: what the tile budget scales with. */
  private viewportBytes = 0;
  /** Panes' worth of tiles kept besides the view's own ({@link setWarmViewports}). */
  private warmViewports = 0;

  /**
   * Keep room for `viewports` more panes' worth of tiles: what another
   * document shown by the same surface (a PDF's tab beside the notes) needs
   * to come back without a tile made. 0 is the usual budget.
   */
  setWarmViewports(viewports: number): void {
    const next = Number.isFinite(viewports) && viewports > 0 ? viewports : 0;
    if (next === this.warmViewports) return;
    this.warmViewports = next;
    this.applyTileBudget();
  }

  /**
   * Keep every tile a pan can come back to (`panTileBytes`, FineNotes#298),
   * on a device with memory to spare: the prefetch ring round the dry layer
   * and a screen more. Off, the budget is {@link TILE_BUDGET_VIEWPORTS}
   * screens, which on a large screen held fewer tiles than one paint makes.
   */
  setPanRoom(on: boolean): void {
    if (on === this.panRoom) return;
    this.panRoom = on;
    this.applyTileBudget();
  }

  private panRoom = false;

  private applyTileBudget(): void {
    const warm = this.warmViewports * this.viewportBytes;
    const { w, h } = this.screenDevice;
    const dpr = this.screen.dpr;
    const pan = this.panRoom
      ? panTileBytes(
          w,
          h,
          PREFETCH_MARGIN + this.overscan.x * dpr,
          PREFETCH_MARGIN + this.overscan.y * dpr,
        )
      : 0;
    this.tiles.setBudget(
      Math.max(MIN_TILE_BUDGET, TILE_BUDGET_VIEWPORTS * this.viewportBytes, pan) + warm,
    );
  }

  /**
   * Let the dry layer reach past the view on every side ({@link OVERSCAN_SHARE}),
   * and follow a scroll it still covers by moving the canvas (a CSS
   * transform) rather than painting it again: a frame of such a pan changes
   * no canvas at all. Handing a changed pane-sized canvas to the compositor
   * on every frame, not the drawing, was most of a zoomed-in pan's frame (a
   * CPU slowed 4x: about 30 fps). Takes effect at the next {@link resize}.
   */
  useOverscan(on: boolean): void {
    this.overscanOn = on;
  }

  /** Shift (and, mid-pinch, scale) the dry layer by CSS transform while it still covers the view. */
  private placeDry(shift: { x: number; y: number }, scale = 1): void {
    if (!this.overscanOn) return;
    this.dryShift = shift;
    const transform =
      scale !== 1
        ? `translate3d(${shift.x}px, ${shift.y}px, 0) scale(${scale})`
        : shift.x === 0 && shift.y === 0
          ? ""
          : `translate(${shift.x}px, ${shift.y}px)`;
    if (transform === this.dryTransform) return;
    this.dryTransform = transform;
    this.dry.canvas.style.transform = transform;
  }

  /**
   * Where the dry layer's top-left device px lies on the view, device px:
   * its overscan above and to the left, and the shift of a scroll it still
   * covers. (0, 0) without overscan. Whoever copies the layer's pixels to
   * the view's draws them there.
   */
  dryOrigin(): { x: number; y: number } {
    const dpr = this.screen.dpr;
    return {
      x: (this.dryShift.x - this.overscan.x) * dpr,
      y: (this.dryShift.y - this.overscan.y) * dpr,
    };
  }

  /** The view's size in device px (the dry layer is larger by its overscan). */
  private get screenDevice(): { w: number; h: number } {
    const { width, height, dpr } = this.screen;
    return { w: Math.max(1, Math.round(width * dpr)), h: Math.max(1, Math.round(height * dpr)) };
  }

  /**
   * What the canvases show: `view` is the scroll and scale in layout space,
   * and the layout's origin sits `originX` CSS px right of the canvases'
   * left edge (negative once the view has scrolled past it sideways).
   */
  setViewport(view: ViewportState, originX = 0): void {
    this.view = view;
    this.originX = originX;
  }

  /** The page stack this renderer is painting. */
  setLayout(layout: DocumentLayout): void {
    this.layout = layout;
  }

  /**
   * Let previews cover part of a page (`window` returns page px, or null
   * for the whole page), at up to {@link WINDOWED_PREVIEW_MAX_SIDE}. Null
   * goes back to whole pages. Drops every preview either way.
   */
  setPreviewWindow(window: ((box: PageBox) => Bounds | null) | null): void {
    this.previewWindow = window;
    this.previews.clear();
  }

  /** The part of a page its cached preview shows, page px, or null when it has none. */
  previewArea(pageId: string): Bounds | null {
    const preview = this.previews.peek(pageId);
    if (!preview) return null;
    const box = this.layout.boxes.find((b) => b.id === pageId);
    return preview.window ?? (box ? { minX: 0, minY: 0, maxX: box.width, maxY: box.height } : null);
  }

  /** Forget a page's preview, so the next one is made afresh. Its tiles stay. */
  dropPreview(pageId: string): void {
    this.previews.delete(pageId);
  }

  /** The backdrop painter tiles draw pages with. Invalidates every tile. */
  setPainter(painter: BackdropPainter | null): void {
    this.painter = painter;
    this.invalidateAll();
  }

  /** The painter placed images are drawn with. Invalidates every tile. */
  setImagePainter(painter: ImagePainter | null): void {
    this.imagePainter = painter;
    this.invalidateAll();
  }

  /**
   * Leave these images out of every tile and preview rasterised from now on.
   * The caller invalidates the regions they cover, when they are hidden and
   * again when they come back (the ledger's rule for previews).
   */
  setHiddenImages(images: ReadonlySet<ImageElement>): void {
    this.hiddenImages = images;
  }

  /** Whether `image` is left out now ({@link setHiddenImages}). */
  isImageHidden(image: ImageElement): boolean {
    return this.hiddenImages.has(image);
  }

  /**
   * Pictures played on canvases of their own over the dry layer
   * (`view/gif-layer.ts`) that the page shows through: the tiles leave them
   * out, or their first frame would show behind the one playing. Same rule as
   * {@link setHiddenImages}: the caller invalidates their regions.
   */
  setPlayedImages(images: ReadonlySet<ImageElement>): void {
    this.playedImages = images;
  }

  /** The pictures of `page` on the layers this device shows, bottom to top as they are painted. */
  shownImages(page: Page): readonly ImageElement[] {
    const hidden = this.hiddenLayersOf(page.id);
    return [
      ...shownInLayers(page, page.images, hidden).filter((image) => image.front !== true),
      ...onShownLayers(page, page.images, hidden).filter((image) => image.front === true),
    ];
  }

  /** The colour of `page`'s paper as it is shown. */
  paperOf(page: Page): string {
    return paperColorOf(page, this.paper);
  }

  /** Paints a playing picture on the frame it shows, while it is dragged or cropped. */
  playingPainter: ((image: ImageElement) => ImagePainter | null) | null = null;

  private draftPainter(image: ImageElement): ImagePainter | null {
    return this.playingPainter?.(image) ?? this.imagePainter;
  }

  /** Told of every change to a page's content: its area, or null for all of it. */
  onStale: ((pageId: string | null, area: Bounds | null) => void) | null = null;

  /**
   * Leave these strokes out of every tile and preview rasterised from now on
   * — a lasso selection being dragged, drawn on the wet layer instead. Same
   * rule as {@link setHiddenImages}: the caller invalidates their regions.
   */
  setHiddenStrokes(ids: ReadonlySet<string>): void {
    this.hiddenStrokes = ids;
  }

  /**
   * Draw these strokes pale in every tile and preview rasterised from now on:
   * ink written after the moment a recording is playing (2.5, as Notability
   * replays a note). Same rule as {@link setHiddenStrokes}: the caller
   * invalidates the regions of the strokes that changed.
   */
  setFadedStrokes(ids: ReadonlySet<string>): void {
    this.fadedStrokes = ids;
  }

  /**
   * Show these cover tapes through (`model/cover-tape`) in every tile and
   * preview rasterised from now on; as above, the caller invalidates the
   * regions of the tapes that changed. Only the view has them: the page
   * thumbnails, exports and the AI's page image draw every tape covered.
   */
  setRevealedTapes(ids: ReadonlySet<string>): void {
    this.revealedTapes = ids;
  }

  /**
   * Leave these note text boxes (by id) out of the tiles: their textarea
   * shows them. As above, the caller invalidates their notes.
   */
  setHiddenText(ids: ReadonlySet<string>): void {
    this.hiddenText = ids;
  }

  /** Leave these tables out of tiles and previews; as above, the caller invalidates. */
  setHiddenTables(tables: ReadonlySet<TableElement>): void {
    this.hiddenTables = tables;
  }

  /** Leave these graphs out of tiles and previews; as above, the caller invalidates. */
  setHiddenGraphs(graphs: ReadonlySet<GraphElement>): void {
    this.hiddenGraphs = graphs;
  }

  /** Leave these equations out of tiles and previews; as above, the caller invalidates. */
  setHiddenEquations(equations: ReadonlySet<EquationElement>): void {
    this.hiddenEquations = equations;
  }

  /** Leave these connectors (by id) out of tiles and previews; as above, the caller invalidates. */
  setHiddenConnectors(ids: ReadonlySet<string>): void {
    this.hiddenConnectors = ids;
  }

  /**
   * The layers of board `page` hidden on this device (FineNotes#440). A
   * change drops the page's tiles and preview, which are painted again
   * without them; the caller asks for a frame.
   */
  setHiddenLayers(page: Page, ids: ReadonlySet<string>): void {
    const before = hiddenSignature(page, this.hiddenLayers.get(page.id) ?? EMPTY_IDS);
    if (ids.size === 0) this.hiddenLayers.delete(page.id);
    else this.hiddenLayers.set(page.id, new Set(ids));
    if (hiddenSignature(page, ids) !== before) this.invalidatePage(page.id);
  }

  /** The layers of `page` hidden on this device. */
  hiddenLayersOf(pageId: string): ReadonlySet<string> {
    return this.hiddenLayers.get(pageId) ?? EMPTY_IDS;
  }

  /**
   * Leave the text of this cell out of the tiles (`null`: none): it is
   * being typed in, and its textarea shows it. The caller invalidates the
   * table's region when this changes.
   */
  setEditingCell(editing: { table: TableElement; cell: CellRef } | null): void {
    this.editingCell = editing;
  }

  /** Device-pixel scale of one layout unit. Used to size PDF rasters. */
  get deviceScale(): number {
    return this.screen.dpr * this.view.scale;
  }

  /** CSS px per layout px, or 1 before there is a view. */
  private get safeScale(): number {
    return this.view.scale || 1;
  }

  /** The level tiles are rasterised at; see {@link settle}. */
  get tileLevel(): number {
    return this.level;
  }

  /** Whether the last dry paint only shifted the canvas by CSS transform (no redraw). */
  get lastPaintMovedOnly(): boolean {
    return this.dryMovedOnly;
  }

  /** Whether the live zoom differs from the tiles' level (a pinch in flight). */
  get isTransient(): boolean {
    return this.level !== 0 && quantiseLevel(this.deviceScale) !== this.level;
  }

  stats(): RenderStats {
    return {
      level: this.level,
      tiles: this.tiles.size,
      tileBytes: this.tiles.bytes,
      previews: this.previews.size,
      wholePaints: this.dryWholePaints,
    };
  }

  // --- Cache invalidation ---------------------------------------------------

  /**
   * The zoom has settled: from now on tiles are rasterised at the live
   * scale, and tiles at any other level are released.
   */
  settle(): void {
    const level = quantiseLevel(this.deviceScale);
    if (level === this.level) return;
    // The last level's tiles stay a while, to be drawn scaled in place of
    // those at the new level not made yet: a frame makes a few of those,
    // not all of them at once.
    const last = this.level;
    this.fallbackLevel = last;
    this.level = level;
    this.tiles.deleteWhere((tile) => tile.level !== level && tile.level !== last);
  }

  /**
   * Every page's look changed but not its content (writing guides). Each
   * cached tile and preview is marked to be painted again in place before it
   * is next drawn: what is on screen changes in one frame, with no canvas
   * freed or made, and the rest only when it is shown. Walks the cache, not
   * the tile grid of every page; the last zoom's stand-ins go.
   */
  refreshAll(): void {
    const level = this.level;
    this.tiles.deleteWhere((tile) => tile.level !== level);
    for (const tile of this.tiles.values()) tile.stale = WHOLE_PAGE;
    for (const preview of this.previews.values()) preview.stale = WHOLE_PAGE;
    this.dryShown = null;
    this.onStale?.(null, null);
  }

  invalidateAll(): void {
    this.tiles.clear();
    this.previews.clear();
    this.dryShown = null;
    this.onStale?.(null, null);
  }

  /**
   * Paint the whole dry layer at the next frame, though nothing in the
   * tiles changed: when the platform may have dropped what a canvas showed
   * (the app back from the background).
   */
  repaintAll(): void {
    this.dryShown = null;
  }

  /**
   * How far past its centreline the widest tilted stroke or cover tape on
   * page `pageId` reaches, page px; 0 when there is none. A brush laid flat
   * or a tall tape paints beyond {@link INK_PAD}, so a change near it must
   * repaint that far. It never shrinks: a tape just erased is no longer on
   * the page when its tiles are repaired, and its edges were left behind.
   */
  private widestInk(pageId: string): number {
    const page = this.doc?.pages.find((candidate) => candidate.id === pageId);
    let reach = this.widestSeen.get(pageId) ?? 0;
    for (const stroke of page?.strokes ?? []) {
      if (stroke.tilt) reach = Math.max(reach, inkReach(stroke));
      // A tape is as tall as its size either side of its two points.
      // A filled box is taller than any strip: `markTapesStale` sees to it.
      else if (isTape(stroke)) {
        reach = Math.max(reach, Math.min(stroke.size, MAX_TAPE_HEIGHT) / 2 + 2);
      }
      // A broad highlighter: half its width, a chisel's corner a little more.
      else if (stroke.tool === "highlighter") reach = Math.max(reach, stroke.size * 0.75 + 2);
    }
    this.widestSeen.set(pageId, reach);
    return reach;
  }

  invalidatePage(pageId: string): void {
    this.tiles.deleteWhere((tile) => tile.pageId === pageId);
    this.previews.delete(pageId);
    this.dryShown = null;
    this.onStale?.(pageId, null);
  }

  /**
   * A page-space rectangle changed (strokes erased, moved), and ink near it
   * may reach into it. The tiles and the preview over it keep the rest of
   * what they show: only the rectangle, padded by the widest ink, is painted
   * again, in place, before they are next drawn. Dropping the tiles instead
   * re-rasterised every tile under a long stroke the eraser touched, on
   * every pen event.
   */
  invalidateRegion(pageIndex: number, bounds: Bounds): void {
    const box = this.layout.boxes[pageIndex];
    if (!box) return;
    this.markStale(box, grow(bounds, Math.max(INK_PAD, this.widestInk(box.id))));
    this.markTapesStale(box, bounds);
  }

  /**
   * Tapes that touch are drawn as one, so a tape that comes, goes, moves or
   * is shown through changes the ones it touches over all their length:
   * every group of page `box` that is not as it was is painted again. So is
   * a tape taller than any strip (a filled box) that `bounds` meets: its
   * points alone do not say how far it reaches.
   */
  private markTapesStale(box: PageBox, bounds?: Bounds): void {
    const page = this.doc?.pages.find((candidate) => candidate.id === box.id);
    if (!page) return;
    // Past a shown tape's outline, a hairline that is wider on the page the further it is zoomed out.
    const edge = Math.max(2, 1.5 / this.view.scale);
    for (const area of this.tapeSheets.changed(page)) this.markStale(box, grow(area, edge));
    if (!bounds) return;
    for (const stroke of page.strokes) {
      if (!isTape(stroke) || stroke.size <= MAX_TAPE_HEIGHT) continue;
      const area = tapeCoverBox(stroke);
      if (overlaps(area, bounds)) this.markStale(box, grow(area, edge));
    }
  }

  /**
   * Exactly this page-space rectangle changed: the caller's `area` already
   * holds every px that did (the eraser's cut, with the cut ends' caps), so
   * nothing is added round it. Painted again in place, as for
   * {@link invalidateRegion}.
   */
  invalidateArea(pageIndex: number, area: Bounds): void {
    const box = this.layout.boxes[pageIndex];
    if (!box) return;
    this.markStale(box, area);
    this.markTapesStale(box);
  }

  /**
   * Only the backdrop changed in this page-space rectangle (a PDF raster
   * landed): no ink reaches further for it, so it is painted again as it
   * is, two device px wider for the raster's own rounding.
   */
  invalidateBackdrop(pageIndex: number, region: Bounds): void {
    const box = this.layout.boxes[pageIndex];
    if (!box) return;
    this.markStale(box, grow(region, 2 / (this.level || this.deviceScale || 1)), true);
  }

  /**
   * The whole backdrop of page `pageIndex` changed (its PDF page image
   * landed): its tiles and preview are painted again in place, a few a
   * frame, and shown as they are until then. Dropping them made every tile
   * of the page on screen again in one frame.
   */
  refreshPage(pageIndex: number): void {
    const box = this.layout.boxes[pageIndex];
    if (box) this.markStale(box, { minX: 0, minY: 0, maxX: box.width, maxY: box.height }, true);
  }

  /**
   * Mark `area` (page px) of page `box` stale on its tiles, its preview and
   * the dry layer: `soft` when only the backdrop changed, so it may wait
   * for a frame with the time to paint it.
   */
  private markStale(box: PageBox, area: Bounds, soft = false): void {
    if (this.level !== 0) {
      for (const tr of tilesForBounds(box.width, box.height, this.level, area)) {
        const tile = this.tiles.peek(tileKey(box.id, this.level, tr.col, tr.row));
        if (!tile) continue;
        if (soft) tile.soft = unite(tile.soft, area);
        else tile.stale = unite(tile.stale, area);
      }
    }
    if (!soft) {
      this.dropFallback(box, area);
      this.onStale?.(box.id, area);
    }
    const preview = this.previews.peek(box.id);
    if (preview && soft) preview.soft = unite(preview.soft, area);
    else if (preview) preview.stale = unite(preview.stale, area);
    this.damageDry(box, area);
  }

  /** The last zoom's stand-ins over `area` (page px) of page `box` would show what changed: they go. */
  private dropFallback(box: PageBox, area: Bounds): void {
    const old = this.fallbackLevel;
    if (old === 0) return;
    for (const tr of tilesForBounds(box.width, box.height, old, area)) {
      this.tiles.delete(tileKey(box.id, old, tr.col, tr.row));
    }
  }

  /** The dry layer's px showing `area` (page px) of page `box`, in the view it was painted in. */
  private damageDry(box: PageBox, area: Bounds): void {
    if (!this.dryShown) return;
    const k = this.deviceScale;
    const { paint } = this.dryShown;
    const r = {
      x: (paint.originX + box.x * this.safeScale) * this.screen.dpr,
      y: (box.y - paint.scrollY) * k,
    };
    // Kept to the page and one px round it, its soft edge.
    const page: Bounds = { minX: 0, minY: 0, maxX: box.width, maxY: box.height };
    const shown: Bounds = {
      minX: Math.max(area.minX, page.minX),
      minY: Math.max(area.minY, page.minY),
      maxX: Math.min(area.maxX, page.maxX),
      maxY: Math.min(area.maxY, page.maxY),
    };
    if (!(shown.maxX > shown.minX) || !(shown.maxY > shown.minY)) return;
    const rect = staleRect(
      grow(shown, 1 / (k || 1)),
      k,
      -r.x,
      -r.y,
      this.dry.canvas.width,
      this.dry.canvas.height,
    );
    if (rect) this.dryDamage = addDamage(this.dryDamage, rect);
  }

  // --- Geometry -------------------------------------------------------------

  /** Draw on a viewport canvas in layout space from here on. */
  private toLayoutSpace(ctx: CanvasRenderingContext2D): void {
    const k = this.deviceScale;
    ctx.setTransform(k, 0, 0, k, this.originX * this.screen.dpr, -this.view.scrollY * k);
  }

  /** Clear a whole viewport canvas, whatever transform it was left in. */
  private wipe(ctx: CanvasRenderingContext2D): void {
    if (ctx === this.wet.ctx) {
      this.wetReplay = null;
      this.wetRaster = false;
      this.wetInk = null;
    }
    const { width, height, dpr } = this.screen;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, dpr * width, dpr * height);
  }

  /** Show the wet layer, or hide it (see the constructor). */
  private setWetVisible(visible: boolean): void {
    // Drawn without saying how to draw it again: only the pixels have it.
    if (visible && this.wetReplay === null) this.wetRaster = true;
    const classes = this.wet.canvas.classList;
    if (visible || this.wetAlwaysShown) classes.remove(WET_HIDDEN);
    else classes.add(WET_HIDDEN);
  }

  /** Whether the wet layer stays shown between strokes ({@link keepWetShown}). */
  private wetAlwaysShown = false;

  /** Drawn for an e-ink screen ({@link drawForEink}). */
  private eink = false;

  /**
   * Draw for an e-ink screen (`model/eink.ts`), or not: the wet layer stays
   * shown between strokes ({@link keepWetShown}), and the desk is one of the
   * panel's greys with a crisp line round each page instead of a shadow
   * (`canvas/eink-paper.ts`). Changed, the desk is painted again at the next frame.
   */
  drawForEink(on: boolean): void {
    this.keepWetShown(on);
    if (this.eink === on) return;
    this.eink = on;
    this.backdropDesk = "";
    this.dryShown = null;
  }

  /**
   * Keep the wet layer shown between strokes, emptied rather than hidden:
   * for an e-ink screen (`model/eink.ts`), where hiding and showing a layer
   * the size of the view at every stroke may ask the panel to redraw all of
   * it. Hidden it guards against WebKit's stale desynchronized frames (see
   * the constructor), which an Android e-ink tablet does not have.
   */
  keepWetShown(shown: boolean): void {
    this.wetAlwaysShown = shown;
    const classes = this.wet.canvas.classList;
    const empty = !this.wetRaster && this.wetReplay === null && this.wetInk === null;
    if (shown) classes.remove(WET_HIDDEN);
    else if (empty) classes.add(WET_HIDDEN);
  }

  /** Layout-space band currently on screen. */
  private visibleBand(): { top: number; bottom: number } {
    const top = this.view.scrollY;
    return { top, bottom: top + this.screen.height / this.safeScale };
  }

  /**
   * The pages overlapping the band `[top, bottom]` (layout px) and the
   * visible columns widened by `marginX` layout px either side. The column
   * check matters when pages run across: a row of 200 pages shares one band.
   */
  private boxesInBand(pageCount: number, top: number, bottom: number, marginX = 0): PageBox[] {
    const scale = this.safeScale;
    const left = -this.originX / scale - marginX;
    const right = (this.screen.width - this.originX) / scale + marginX;
    const out: PageBox[] = [];
    for (const box of this.layout.boxes) {
      if (box.index >= pageCount) continue;
      if (box.y + box.height < top || box.y > bottom) continue;
      if (box.x + box.width < left || box.x > right) continue;
      out.push(box);
    }
    return out;
  }

  /** The pages a scroll shows next, for the painter (`pagesAhead`). */
  private nearPages(doc: InkDocument): Array<{ backdrop: Backdrop; geometry: PageGeometry }> {
    const { top, bottom } = this.visibleBand();
    const scale = this.safeScale;
    const left = -this.originX / scale;
    const view = { minX: left, minY: top, maxX: left + this.screen.width / scale, maxY: bottom };
    const last = this.lastLook;
    this.lastLook = { x: view.minX, y: view.minY };
    const motion = last ? { x: view.minX - last.x, y: view.minY - last.y } : { x: 0, y: 0 };
    const boxes = this.layout.boxes.filter((box) => box.index < doc.pages.length);
    return pagesAhead(boxes, view, motion).map((box) => {
      const page = doc.pages[box.index];
      return { backdrop: page.backdrop, geometry: page.geometry };
    });
  }

  /**
   * The pages on screen, each with its rectangle in device px of the pane
   * (where the dry layer has it: on whole px at the tiles' own zoom), for a
   * layer that lies over the dry one.
   */
  pagesOnScreen(pageCount: number): Array<{
    box: PageBox;
    x: number;
    y: number;
    scale: number;
    dpr: number;
    /** The pane's own size, device px. */
    view: { w: number; h: number };
  }> {
    const exact = !this.isTransient;
    const view = this.screenDevice;
    return this.boxesOnScreen(pageCount).map((box) => {
      const r = this.pageDeviceRect(box);
      return {
        box,
        x: exact ? Math.round(r.x) : r.x,
        y: exact ? Math.round(r.y) : r.y,
        scale: this.deviceScale,
        dpr: this.screen.dpr,
        view,
      };
    });
  }

  private boxesOnScreen(pageCount: number): PageBox[] {
    const { top, bottom } = this.visibleBand();
    return this.boxesInBand(pageCount, top, bottom);
  }

  /** A page's rectangle in device px of the viewport canvases. */
  private pageDeviceRect(box: PageBox): { x: number; y: number; w: number; h: number } {
    const k = this.deviceScale;
    return {
      x: (this.originX + box.x * this.view.scale) * this.screen.dpr,
      y: (box.y - this.view.scrollY) * k,
      w: box.width * k,
      h: box.height * k,
    };
  }

  /** Enter a page's local coordinate space, clipped to the sheet. */
  private enterPage(ctx: CanvasRenderingContext2D, box: PageBox, clip = true): void {
    ctx.save();
    ctx.translate(box.x, box.y);
    if (!clip) return;
    ctx.beginPath();
    ctx.rect(0, 0, box.width, box.height);
    ctx.clip();
  }

  /**
   * Enter a page's local coordinate space for ink being drawn: clipped to
   * the sheet, or with joined pages to all of them, so a stroke shows on
   * the next page as it crosses the join (and is stored there on lift).
   * `loose`: not clipped to a sheet set apart (a loop runs on over the next).
   */
  private enterWetPage(ctx: CanvasRenderingContext2D, box: PageBox, loose = false): void {
    if (this.layout.joined !== true) {
      this.enterPage(ctx, box, !loose);
      return;
    }
    ctx.save();
    ctx.beginPath();
    for (const b of this.layout.boxes) ctx.rect(b.x, b.y, b.width, b.height);
    ctx.clip();
    ctx.translate(box.x, box.y);
  }

  // --- Backdrop layer -------------------------------------------------------

  /**
   * The backdrop layer: the desk alone, painted again only when its colour
   * changes. The desk under the pages, their shadows and their paper are
   * painted on the dry layer each frame, under the tiles
   * ({@link paintDesk}): a second pane-sized canvas changed every frame of a
   * scroll, and handing two of them to the compositor each frame, not the
   * drawing, was what held a page turn to about 34 fps with the CPU slowed
   * 4x (43 without it).
   */
  renderBackdrops(doc: InkDocument): void {
    this.doc = doc;
    const desk = this.deskOf(doc);
    const { width, height } = this.backdrop.canvas;
    if (
      desk === this.backdropDesk &&
      width === this.backdropSize.w &&
      height === this.backdropSize.h
    )
      return;
    this.backdropDesk = desk;
    this.backdropSize = { w: width, h: height };
    const ctx = this.backdrop.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (desk === "transparent") {
      ctx.clearRect(0, 0, width, height);
    } else {
      ctx.fillStyle = desk;
      ctx.fillRect(0, 0, width, height);
    }
  }

  /**
   * The desk for the pages on screen (`deskFor`): the theme's, unless a
   * page's paper matches it, so every page stays apart from it.
   */
  private deskOf(doc: InkDocument): string {
    if (this.paper.desk === "transparent") return "transparent";
    const papers: string[] = [];
    for (const box of this.boxesOnScreen(doc.pages.length)) {
      const page = doc.pages[box.index];
      if (page) papers.push(paperColorOf(page, this.paper));
    }
    const desk = deskFor(this.paper, papers);
    return this.eink ? panelGrey(desk) : desk;
  }

  /**
   * The desk, a shadow under each page on screen and the page's paper, on
   * `ctx` (the dry layer) under its tiles. The page is an object lying on
   * the desk, not a region filling the pane (design brief), so the field is
   * painted edge to edge first.
   */
  private paintDesk(ctx: CanvasRenderingContext2D, doc: InkDocument, desk: string): void {
    const boxes = this.boxesOnScreen(doc.pages.length);
    this.desk = desk;
    // The last frame's tiles may have turned smoothing off: the shadow's
    // slices are stretched, and must be filtered.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.imageSmoothingEnabled = true;
    if (this.desk === "transparent") {
      ctx.clearRect(0, 0, this.dry.canvas.width, this.dry.canvas.height);
      return;
    }
    ctx.fillStyle = this.desk;
    ctx.fillRect(0, 0, this.dry.canvas.width, this.dry.canvas.height);
    if (this.eink) {
      this.paintPageOutlines(ctx, boxes);
    } else {
      const sprite = this.shadowSprite();
      for (const box of boxes) {
        const r = this.pageDeviceRect(box);
        this.drawShadow(ctx, sprite, r.x, r.y, r.w, r.h, SHADOW_OFFSET_Y * this.screen.dpr);
      }
    }
    this.paintJoinMarks(ctx, boxes);
  }

  /**
   * On e-ink, a line one device px wide round each page on screen, in place
   * of its soft shadow (`canvas/eink-paper.ts`), on whole device px so it is
   * one grey and not two half-greys. Under the tiles, just outside the page.
   */
  private paintPageOutlines(ctx: CanvasRenderingContext2D, boxes: readonly PageBox[]): void {
    ctx.strokeStyle = pageOutline(this.desk);
    ctx.lineWidth = 1;
    for (const box of boxes) {
      const r = this.pageDeviceRect(box);
      const x = Math.round(r.x);
      const y = Math.round(r.y);
      const w = Math.round(r.x + r.w) - x;
      const h = Math.round(r.y + r.h) - y;
      ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    }
  }

  /**
   * A page's own paper colour under its tiles (see paperColorOf): over the
   * whole page where a tile is missing, else only a band along its edges.
   * The tiles start on whole pixels and the page need not, so its edge is
   * the paper's soft edge, as it always was; under the rest the tiles paint
   * their own paper, and filling there too doubled what a scroll frame
   * painted.
   */
  private paintPaper(
    ctx: CanvasRenderingContext2D,
    page: Page,
    box: PageBox,
    edgesOnly: boolean,
  ): void {
    const { x, y, w, h } = this.pageDeviceRect(box);
    ctx.fillStyle = paperColorOf(page, this.paper);
    if (!edgesOnly || w <= 2 * PAPER_EDGE || h <= 2 * PAPER_EDGE) {
      ctx.fillRect(x, y, w, h);
      return;
    }
    ctx.fillRect(x, y, w, PAPER_EDGE);
    ctx.fillRect(x, y + h - PAPER_EDGE, w, PAPER_EDGE);
    ctx.fillRect(x, y + PAPER_EDGE, PAPER_EDGE, h - 2 * PAPER_EDGE);
    ctx.fillRect(x + w - PAPER_EDGE, y + PAPER_EDGE, PAPER_EDGE, h - 2 * PAPER_EDGE);
  }

  /**
   * A short mark on the desk at each end of a join between pages on screen
   * (`canvas/page-join.ts`): where one page ends, shown beside the paper
   * rather than as a line over it. In screen px, so it reads the same at
   * every zoom.
   */
  private paintJoinMarks(ctx: CanvasRenderingContext2D, boxes: readonly PageBox[]): void {
    if (this.layout.joined !== true || boxes.length === 0) return;
    const shown = new Set(boxes.map((box) => box.index));
    const dpr = this.screen.dpr;
    const k = this.deviceScale;
    const gap = JOIN_MARK_GAP * dpr;
    const length = JOIN_MARK_LENGTH * dpr;
    ctx.save();
    ctx.strokeStyle = relativeLuminance(this.desk) < 0.3 ? JOIN_MARK_ON_DARK : JOIN_MARK_ON_LIGHT;
    ctx.lineWidth = JOIN_MARK_WIDTH * dpr;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const line of joinLines(this.layout)) {
      if (!shown.has(line.index) && !shown.has(line.index - 1)) continue;
      if (line.across) {
        const y = (line.at - this.view.scrollY) * k;
        const left = (this.originX + line.from * this.view.scale) * dpr;
        const right = (this.originX + line.to * this.view.scale) * dpr;
        ctx.moveTo(left - gap, y);
        ctx.lineTo(left - gap - length, y);
        ctx.moveTo(right + gap, y);
        ctx.lineTo(right + gap + length, y);
      } else {
        const x = (this.originX + line.at * this.view.scale) * dpr;
        const top = (line.from - this.view.scrollY) * k;
        const bottom = (line.to - this.view.scrollY) * k;
        ctx.moveTo(x, top - gap);
        ctx.lineTo(x, top - gap - length);
        ctx.moveTo(x, bottom + gap);
        ctx.lineTo(x, bottom + gap + length);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * The soft drop shadow is one small blurred square, drawn as nine slices.
   * Blurring a page-sized rectangle every frame was a measurable share of a
   * scroll frame on an iPad; blitting nine slices is not.
   */
  private shadowSprite(): ShadowSprite {
    const key = `${this.screen.dpr}|${this.paper.shadow}`;
    if (this.shadow && this.shadow.key === key) return this.shadow;
    if (this.shadow) releaseCanvas(this.shadow.canvas);
    const blur = Math.max(1, Math.round(SHADOW_BLUR * this.screen.dpr));
    const margin = blur * 2;
    const core = 8;
    const canvas = createEl("canvas");
    canvas.width = canvas.height = margin * 2 + core;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      // Only the shadow lands in the sprite: the square that casts it is
      // drawn off the canvas and its shadow shifted back on. A painted square
      // (it used to be paper-white) bled into the slices next to it wherever
      // they were drawn filtered, as a light seam under every page.
      const far = canvas.width * 2;
      ctx.shadowColor = this.paper.shadow;
      ctx.shadowBlur = blur;
      ctx.shadowOffsetX = far;
      ctx.fillStyle = "#000000";
      ctx.fillRect(margin - far, margin, core, core);
    }
    this.shadow = { canvas, margin, core, key };
    return this.shadow;
  }

  /**
   * The shadow of the page at `(x, y, w, h)`, cast `offset` device px down:
   * only the soft edges. The sprite's paper-coloured core used to be drawn
   * too, shifted down with them, which left a band of white paper `offset`
   * px tall under every page — invisible under white paper, a white line
   * under a coloured cover. The gap the
   * shift opens below the page is filled with the edge's own first row, so
   * the shadow runs on from the page without a seam.
   */
  private drawShadow(
    ctx: CanvasRenderingContext2D,
    sprite: ShadowSprite,
    x: number,
    pageY: number,
    w: number,
    h: number,
    offset: number,
  ): void {
    const y = pageY + offset;
    const { canvas, margin: m, core: c } = sprite;
    if (canvas.width === 0) return;
    const draw = (
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      dx: number,
      dy: number,
      dw: number,
      dh: number,
    ): void => {
      if (dw <= 0 || dh <= 0) return;
      ctx.drawImage(canvas, sx, sy, sw, sh, dx, dy, dw, dh);
    };
    const right = m + c;
    draw(0, 0, m, m, x - m, y - m, m, m);
    draw(m, 0, c, m, x, y - m, w, m);
    draw(right, 0, m, m, x + w, y - m, m, m);
    draw(0, m, m, c, x - m, y, m, h);
    // No core: the caller fills the page's own rectangle with its paper.
    // The gap the offset opens below the page runs on from the edge slice.
    draw(m, right, c, 1, x, pageY + h, w, offset);
    draw(right, m, m, c, x + w, y, m, h);
    draw(0, right, m, m, x - m, y + h, m, m);
    draw(m, right, c, m, x, y + h, w, m);
    draw(right, right, m, m, x + w, y + h, m, m);
  }

  // --- Ink layer ------------------------------------------------------------

  /**
   * Repaint the dry layer from cached tiles, page- and viewport-culled.
   *
   * `budgetMs` bounds the time spent rasterising tiles that are not cached
   * yet; a frame in the middle of a fling passes a few ms, a repaint after
   * an edit passes `Infinity`. A tile the budget leaves unrasterised is drawn
   * from the page's preview, and rasterised regardless when there is none.
   * Returns whether everything on screen is drawn at full resolution.
   *
   * `hidden` strokes are skipped, `greyed` ones (strokes or pieces) drawn
   * grey, and `replaced` strokes are drawn as their listed pieces (the
   * eraser's live preview);
   * the caller invalidates the region they cover first, so the affected
   * tiles are painted again.
   *
   * While the view and the document are the ones the dry layer already
   * shows complete, only what changed since is painted: the px the
   * invalidations named, clipped, and only the tiles under them.
   */
  renderDocument(
    doc: InkDocument,
    usePressure: boolean,
    hidden?: ReadonlySet<string>,
    selection?: PageSelection | null,
    replaced?: ReadonlyMap<string, readonly Stroke[]>,
    budgetMs = Infinity,
    detailTransient = false,
    greyed?: ReadonlySet<string>,
  ): boolean {
    this.doc = doc;
    const ctx = this.dry.ctx;
    if (this.level === 0) this.level = quantiseLevel(this.deviceScale);
    const level = this.level;
    const k = this.deviceScale;
    const s = k / level;
    // At its own level a tile lands on whole device pixels: no seams, no resampling.
    const exact = Math.abs(s - 1) < 1e-3;
    // Mid-zoom the tiles' level is stale: nothing rasterised at it survives
    // the settle, so this frame draws what is cached and the stand-ins, and
    // spends no time making more.
    const transient = this.isTransient;
    const deadline = budgetMs === Infinity ? Infinity : now() + budgetMs;
    let complete = true;
    const ink: InkPass = { usePressure, hidden, replaced, greyed };

    // The PDF painter is asked about what is in view, not the overscan.
    const screen = this.screenDevice;
    this.painter?.prepare?.(
      this.boxesOnScreen(doc.pages.length).map((box) => {
        const page = doc.pages[box.index];
        const r = this.pageDeviceRect(box);
        return {
          backdrop: page.backdrop,
          geometry: page.geometry,
          region: {
            minX: -r.x / k,
            minY: -r.y / k,
            maxX: (screen.w - r.x) / k,
            maxY: (screen.h - r.y) / k,
          },
        };
      }),
      level,
      transient,
      detailTransient,
      this.nearPages(doc),
      this.paper,
    );
    const desk = this.deskOf(doc);
    const key = this.dryKey(desk);
    const baseKey = this.dryBaseKey(desk);
    // `damage` null: paint it all. Else only these px changed since the last paint.
    const { paint, damage, shift, scale: dryScale } = this.planDry(doc, desk, selection != null);
    this.placeDry(shift, dryScale);
    if (damage?.length === 0) {
      this.dryMovedOnly = dryScale === 1;
      return true;
    }
    this.dryMovedOnly = false;
    if (damage === null) this.dryWholePaints++;
    // With overscan on, paint the full overscan even mid-zoom so subsequent
    // pinch frames can CSS-scale this canvas without repainting every frame.
    const { x: mx, y: my } = this.overscan;
    const dpr = this.screen.dpr;
    const clipped = false;
    const clip =
      damage ?? (clipped ? [{ x: mx * dpr, y: my * dpr, w: screen.w, h: screen.h }] : null);
    const meets = (rect: PixelRect): boolean => !clip || clip.some((d) => rectsMeet(d, rect));
    // Tiles drawn from a stand-in, painted again at the next frame.
    const pending: PixelRect[] = [];
    // Missing tiles rasterised in this paint (at least one, even past deadline, so progress is guaranteed).
    let made = 0;
    // Painted in the view the dry layer shows: its overscan included, and
    // kept while a scroll stays inside it.
    const real = { view: this.view, originX: this.originX, screen: this.screen };
    this.view = { ...real.view, scrollY: paint.scrollY };
    this.originX = paint.originX;
    this.screen = {
      ...real.screen,
      width: real.screen.width + 2 * mx,
      height: real.screen.height + 2 * my,
    };
    ctx.save();
    try {
      if (clip) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.beginPath();
        for (const d of clip) ctx.rect(d.x, d.y, d.w, d.h);
        ctx.clip();
      }
      this.paintDesk(ctx, doc, desk);
      ctx.imageSmoothingEnabled = !exact;
      for (const box of this.boxesOnScreen(doc.pages.length)) {
        const page = doc.pages[box.index];
        const r = this.pageDeviceRect(box);
        const ox = exact ? Math.round(r.x) : r.x;
        const oy = exact ? Math.round(r.y) : r.y;
        const raster = rasterSize(box.width, box.height, level);
        if (!meets(outwardRect(r.x, r.y, r.w, r.h))) continue;
        // The tiles' px on the dry layer: at their own level whole px; mid-zoom
        // neighbours share each rounded edge, so scaling leaves no seams.
        const placed = (tr: TileRect): PixelRect => {
          if (exact) return { x: ox + tr.x, y: oy + tr.y, w: tr.w, h: tr.h };
          const x0 = Math.round(ox + tr.x * s);
          const y0 = Math.round(oy + tr.y * s);
          return {
            x: x0,
            y: y0,
            w: Math.round(ox + (tr.x + tr.w) * s) - x0,
            h: Math.round(oy + (tr.y + tr.h) * s) - y0,
          };
        };
        const needed = tilesCovering(
          box.width,
          box.height,
          level,
          -ox / s,
          -oy / s,
          (this.dry.canvas.width - ox) / s,
          (this.dry.canvas.height - oy) / s,
        ).filter((tr) => meets(placed(tr)));

        let missing = 0;
        for (const tr of needed) {
          if (!this.tiles.has(tileKey(page.id, level, tr.col, tr.row))) missing++;
        }
        // Mid-zoom the tiles are scaled, and may not meet the page's edges.
        this.paintPaper(ctx, page, box, missing === 0 && exact);
        let preview = missing > 0 ? this.previews.get(page.id) : undefined;
        if (missing > 0 && !preview && transient) {
          // One whole-page stand-in beats tiles at a level about to be dropped.
          preview = this.buildPreview(page, box, usePressure) ?? undefined;
        }
        if (preview?.stale) this.repairPreview(preview, page, box, usePressure);
        // Zoomed out far enough that the stand-in is the closer match in
        // resolution, it alone is drawn: minifying dozens of tiles a frame is
        // what made a fast pinch-out drop frames, and looked no sharper.
        const previewOnly =
          preview !== undefined &&
          transient &&
          Math.abs(Math.log(k / preview.scale)) < Math.abs(Math.log(s));
        if (preview?.window) {
          // Only part of the page: the paper first, so nothing else shows the desk.
          const w = preview.window;
          ctx.fillStyle = paperColorOf(page, this.paper);
          ctx.fillRect(ox, oy, raster.w * s, raster.h * s);
          ctx.drawImage(
            preview.canvas,
            ox + w.minX * k,
            oy + w.minY * k,
            (preview.canvas.width / preview.scale) * k,
            (preview.canvas.height / preview.scale) * k,
          );
        } else if (preview) {
          // Blurry is better than blank while the tiles catch up.
          ctx.drawImage(preview.canvas, ox, oy, raster.w * s, raster.h * s);
        }

        for (const tr of needed) {
          if (previewOnly) break;
          let tile = this.tiles.get(tileKey(page.id, level, tr.col, tr.row));
          if (!tile) {
            const late = transient || now() > deadline;
            // The last zoom's tiles, scaled, else the preview under them.
            if (late && (this.drawFallback(ctx, page, box, tr, ox, oy, exact) || preview)) {
              // A stale-level tile is never worth making; a missed deadline
              // asks for another frame, which paints the tile's place again.
              if (!transient) {
                complete = false;
                pending.push(placed(tr));
              }
              continue;
            }
            // Even with no stand-in, a fresh page cannot rasterise all its
            // tiles in one moving frame (FineNotes#201: 64 ms peak, 153 tiles
            // made in whole paints during quick turns). At least one tile is
            // made per paint so forward progress is guaranteed.
            if (!transient && late && made > 0) {
              complete = false;
              pending.push(placed(tr));
              continue;
            }
            tile = this.rasterTile(page, box, tr, level, ink) ?? undefined;
            if (!tile) continue;
            made++;
          } else if (tile.stale || (tile.soft && now() <= deadline)) {
            // A stale tile whatever the budget: drawn as it is, it would show
            // what changed. A sharper backdrop can wait for the next frame.
            this.repairTile(tile, page, box, ink);
          } else if (tile.soft) {
            complete = false;
            pending.push(placed(tr));
          }
          const at = placed(tr);
          ctx.drawImage(tile.canvas, at.x, at.y, at.w, at.h);
        }

        if (selection && selection.pageIndex === box.index) {
          this.toLayoutSpace(ctx);
          this.enterPage(ctx, box);
          this.drawSelectionBox(ctx, selection.bounds, 8);
          ctx.restore();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
        }
      }
    } finally {
      ctx.restore();
      this.view = real.view;
      this.originX = real.originX;
      this.screen = real.screen;
    }
    for (const rect of pending) this.dryDamage = addDamage(this.dryDamage, rect);
    this.dryShown = {
      key,
      baseKey,
      scale: this.safeScale,
      doc,
      layout: this.layout,
      paper: this.paper,
      selection: selection != null,
      paint,
      clipped,
    };
    // Every tile on screen is at the new level: the stand-ins can go.
    const old = this.fallbackLevel;
    if (old !== 0 && complete && !transient) {
      this.fallbackLevel = 0;
      this.tiles.deleteWhere((tile) => tile.level === old);
    }
    return complete;
  }

  /**
   * Draw the last level's tiles over the place of tile `tr` (at the level
   * now), scaled, smoothed: a stand-in until that tile is made. Whether they
   * covered all of it.
   */
  private drawFallback(
    ctx: CanvasRenderingContext2D,
    page: Page,
    box: PageBox,
    tr: TileRect,
    ox: number,
    oy: number,
    exact: boolean,
  ): boolean {
    const old = this.fallbackLevel;
    const level = this.level;
    if (old === 0 || old === level) return false;
    const k = this.deviceScale;
    const area = rectArea({ x: 0, y: 0, w: tr.w, h: tr.h }, level, tr.x, tr.y);
    const need = (area.maxX - area.minX) * (area.maxY - area.minY);
    let covered = 0;
    ctx.imageSmoothingEnabled = true;
    for (const ot of tilesForBounds(box.width, box.height, old, area)) {
      const tile = this.tiles.peek(tileKey(page.id, old, ot.col, ot.row));
      if (!tile) continue;
      const own = rectArea({ x: 0, y: 0, w: ot.w, h: ot.h }, old, ot.x, ot.y);
      const minX = Math.max(area.minX, own.minX);
      const minY = Math.max(area.minY, own.minY);
      const maxX = Math.min(area.maxX, own.maxX);
      const maxY = Math.min(area.maxY, own.maxY);
      if (!(maxX > minX) || !(maxY > minY)) continue;
      // Whole device px, so the pieces meet each other and the tiles round them.
      const x0 = Math.round(ox + minX * k);
      const y0 = Math.round(oy + minY * k);
      const x1 = Math.round(ox + maxX * k);
      const y1 = Math.round(oy + maxY * k);
      if (!(x1 > x0) || !(y1 > y0)) continue;
      ctx.drawImage(
        tile.canvas,
        minX * old - ot.x,
        minY * old - ot.y,
        (maxX - minX) * old,
        (maxY - minY) * old,
        x0,
        y0,
        x1 - x0,
        y1 - y0,
      );
      covered += (maxX - minX) * (maxY - minY);
    }
    ctx.imageSmoothingEnabled = !exact;
    return covered >= need * 0.999;
  }

  /** What, besides the document and the view, the dry layer's picture depends on. */
  private dryKey(desk: string): string {
    return `${this.dryBaseKey(desk)}|${this.view.scale}`;
  }

  /** {@link dryKey} without `view.scale`: invariant across a GPU-scaled pinch. */
  private dryBaseKey(desk: string): string {
    const { width, height } = this.dry.canvas;
    return `${width}x${height}@${this.screen.dpr}|${this.level}|${desk}`;
  }

  /**
   * What this paint of the dry layer is: the view to paint it in, the damage
   * since its last paint (taken) or null to paint it whole, and how far to
   * shift (and, mid-pinch, CSS-scale) the canvas. While the key, the document
   * and the theme stay and the view has moved no further than the overscan
   * covers, the view it was painted in is kept and the canvas shifted by the
   * move; mid-pinch, it is shifted and CSS-scaled while the overscan still
   * covers the screen; else it is painted whole in the view now (and the
   * overscan round it). Damage over {@link DRY_DAMAGE_SHARE} of it is painted
   * whole too.
   */
  private planDry(
    doc: InkDocument,
    desk: string,
    selection: boolean,
  ): {
    paint: DryView;
    damage: PixelRect[] | null;
    shift: { x: number; y: number };
    scale: number;
  } {
    const { x: mx, y: my } = this.overscan;
    const scale = this.safeScale;
    const now: DryView = { scrollY: this.view.scrollY - my / scale, originX: this.originX + mx };
    const damage = this.dryDamage;
    this.dryDamage = [];
    // Moving, a whole paint puts most of the overscan ahead of the move
    // (FineNotes#201: a page turn outran it five times, each a whole paint).
    // Not mid-zoom, where the canvas is centred so pinch-out has overscan all round.
    const last = this.dryLast ?? null;
    this.dryLast = { view: now, scale };
    const dpr = this.screen.dpr;
    const steady = last !== null && last.scale === scale && !this.isTransient;
    const lead = {
      x: steady ? overscanLead(now.originX - last.view.originX, mx, dpr) : 0,
      y: steady ? overscanLead((last.view.scrollY - now.scrollY) * scale, my, dpr) : 0,
    };
    const whole = {
      paint: { scrollY: now.scrollY + lead.y / scale, originX: now.originX - lead.x },
      damage: null,
      shift: lead,
      scale: 1,
    };
    const shown = this.dryShown;
    if (!shown || shown.clipped || shown.selection || selection) return whole;
    if (shown.doc !== doc || shown.layout !== this.layout || shown.paper !== this.paper) {
      return whole;
    }
    if (
      this.isTransient &&
      this.overscanOn &&
      damage.length === 0 &&
      shown.baseKey === this.dryBaseKey(desk)
    ) {
      const pinch = pinchDryTransform(
        { scrollY: shown.paint.scrollY, originX: shown.paint.originX, scale: shown.scale },
        { scrollY: this.view.scrollY, originX: this.originX, scale },
        this.screen,
        this.overscan,
      );
      if (pinch) {
        return {
          paint: shown.paint,
          damage: [],
          shift: { x: pinch.x, y: pinch.y },
          scale: pinch.scale,
        };
      }
      return whole;
    }
    if (shown.key !== this.dryKey(desk)) return whole;
    const { width, height } = this.dry.canvas;
    if (damageArea(damage) > DRY_DAMAGE_SHARE * width * height) return whole;
    // The move since, to whole device px: the tiles stay on the px grid.
    const x = Math.round((now.originX - shown.paint.originX) * dpr) / dpr;
    const y = Math.round((shown.paint.scrollY - now.scrollY) * scale * dpr) / dpr;
    if (Math.abs(x) > mx || Math.abs(y) > my) return whole;
    return { paint: shown.paint, damage, shift: { x, y }, scale: 1 };
  }

  /**
   * Rasterise tiles just outside the viewport, and the previews of the pages
   * on and around it, so a scroll finds them ready. Never evicts a tile to
   * make room, so it cannot thrash the ones on screen. Returns whether there
   * is more to do — the caller spreads the work over idle frames.
   *
   * `whole`: pages to have ready in full, nearest first: the pages a row
   * turns to. A turn shows a whole page within a few frames, and tiles made
   * during it were most of its slow frames (FineNotes#201). For these alone
   * room is made, from the tiles of pages neither here nor near: those used
   * longest ago, and no more of them than these pages need.
   *
   * `moving`: the view is still moving (the last px of a turn), so no frame
   * may run long: a page's ink is traced a stroke at a time before its first
   * tile ({@link tracePage}). At rest that tile traces the whole page in one
   * frame, as it always did. Nothing shows a long frame there, and a few ms
   * a frame is a third of the speed: with the CPU slowed 8x, tracing within
   * the budget at rest used up the rest between two quick turns and left 38
   * to 63 tiles to the turns, where the one long frame left 15 to 17.
   */
  prefetch(
    doc: InkDocument,
    usePressure: boolean,
    budgetMs: number,
    whole: readonly number[] = [],
    moving = false,
  ): boolean {
    if (this.level === 0 || this.layout.boxes.length === 0) return false;
    const level = this.level;
    const k = this.deviceScale;
    const s = k / level;
    const deadline = now() + budgetMs;
    // A ring round the view and its overscan, which a paint draws too.
    const dpr = this.screen.dpr;
    const ringX = PREFETCH_MARGIN + this.overscan.x * dpr;
    const ringY = PREFETCH_MARGIN + this.overscan.y * dpr;
    const screen = this.screenDevice;
    const around = this.boxesAround(doc.pages.length);

    // While the view moves, first the ink's paths, a stroke at a time: the
    // first tile or preview of a page traces every stroke on it in one
    // frame, whatever the budget.
    if (moving) {
      for (const box of around) {
        if (!this.tracePage(doc.pages[box.index], usePressure, deadline)) return true;
      }
      for (const index of whole) {
        const page = this.layout.boxes[index] ? doc.pages[index] : undefined;
        if (page && !this.tracePage(page, usePressure, deadline)) return true;
      }
    }
    for (const box of around) {
      const page = doc.pages[box.index];
      const preview = this.previews.peek(page.id);
      if (!preview || preview.stale || preview.soft) {
        if (now() > deadline) return true;
        if (preview) this.repairPreview(preview, page, box, usePressure);
        else this.buildPreview(page, box, usePressure);
      }
    }
    // Out of room, the ring stops and the pages to turn to still get theirs:
    // a long notebook keeps the cache within a tile of full, and ending here
    // left those pages to be made mid-turn (FineNotes#201).
    let ringFull = false;
    for (const box of around) {
      if (ringFull) break;
      const page = doc.pages[box.index];
      const r = this.pageDeviceRect(box);
      const ring = tilesCovering(
        box.width,
        box.height,
        level,
        (-ringX - r.x) / s,
        (-ringY - r.y) / s,
        (screen.w + ringX - r.x) / s,
        (screen.h + ringY - r.y) / s,
      );
      for (const tr of ring) {
        // A stale tile is left for the screen paint, which knows what the
        // eraser shows meanwhile; this one paints the document as it is.
        if (this.tiles.has(tileKey(page.id, level, tr.col, tr.row))) continue;
        if (!this.tiles.fits(tr.w * tr.h * 4)) {
          ringFull = true;
          break;
        }
        if (now() > deadline) return true;
        this.rasterTile(page, box, tr, level, { usePressure });
      }
    }
    let madeRoom = false;
    for (const index of whole) {
      const box = this.layout.boxes[index];
      const page = doc.pages[index];
      if (!box || !page) continue;
      const raster = rasterSize(box.width, box.height, level);
      for (const tr of tilesCovering(box.width, box.height, level, 0, 0, raster.w, raster.h)) {
        if (this.tiles.has(tileKey(page.id, level, tr.col, tr.row))) continue;
        if (!this.tiles.fits(tr.w * tr.h * 4) && !madeRoom) {
          madeRoom = true;
          const near = new Set(around.map((b) => b.id));
          for (const i of whole) near.add(this.layout.boxes[i]?.id ?? "");
          // Only this document's far pages make room: another document's
          // tiles (the notes, while a PDF's tab is read) are kept warm. And
          // only as much room as these pages still need, from the tiles used
          // longest ago: the pages just read stay, for turning back to.
          const ours = new Set(doc.pages.map((p) => p.id));
          this.tiles.freeWhere(
            (tile) => ours.has(tile.pageId) && !near.has(tile.pageId),
            this.missingBytes(doc, whole, level),
          );
        }
        if (!this.tiles.fits(tr.w * tr.h * 4)) return false;
        if (now() > deadline) return true;
        this.rasterTile(page, box, tr, level, { usePressure });
      }
    }
    // The room made for those pages may hold the ring's tiles too: once more.
    return ringFull && madeRoom;
  }

  /** The pages {@link prefetch} looks at round the view: those in it and within its ring. */
  private boxesAround(pageCount: number): PageBox[] {
    const { top, bottom } = this.visibleBand();
    const dpr = this.screen.dpr;
    const ring = PREFETCH_MARGIN + Math.max(this.overscan.x, this.overscan.y) * dpr;
    const margin = ring / this.deviceScale;
    return this.boxesInBand(pageCount, top - margin, bottom + margin, margin);
  }

  /**
   * The pages a {@link prefetch} with these `whole` pages would make tiles
   * or previews of, by index: for a caller that must know first what is on
   * them (a PDF's pages are not made while the view moves).
   */
  prefetchPages(pageCount: number, whole: readonly number[] = []): number[] {
    if (this.level === 0 || this.layout.boxes.length === 0) return [];
    const pages = new Set(this.boxesAround(pageCount).map((box) => box.index));
    for (const index of whole) if (this.layout.boxes[index]) pages.add(index);
    return [...pages];
  }

  /** The bytes of the tiles the pages `whole` lack at `level`. */
  private missingBytes(doc: InkDocument, whole: readonly number[], level: number): number {
    let bytes = 0;
    for (const index of whole) {
      const box = this.layout.boxes[index];
      const page = doc.pages[index];
      if (!box || !page) continue;
      const raster = rasterSize(box.width, box.height, level);
      for (const tr of tilesCovering(box.width, box.height, level, 0, 0, raster.w, raster.h)) {
        if (!this.tiles.has(tileKey(page.id, level, tr.col, tr.row))) bytes += tr.w * tr.h * 4;
      }
    }
    return bytes;
  }

  /**
   * Trace a page's ink ahead of painting it, until `deadline`: whether all
   * of it is traced. Painting any part of a page asks every stroke on it for
   * its path (the path holds the bounds that say whether it is in the part),
   * so a page's first tile cost as much as tracing all its ink: 22-58 ms for
   * 300 strokes with the CPU slowed 4x, against 0.4-7 ms for the tiles after
   * it (FineNotes#201). Only an optimisation: painting traces what this
   * missed.
   */
  private tracePage(page: Page, usePressure: boolean, deadline: number): boolean {
    const strokes = page.strokes;
    const count = strokes.length;
    const last = this.traced.get(page);
    // Carries on where the last frame's budget ended. Writing gives the page
    // a new array with a stroke more at its end: the strokes before it are
    // the ones already traced, and a page of 2,000 is not walked again after
    // every stroke.
    const kept =
      last !== undefined &&
      last.usePressure === usePressure &&
      count >= last.count &&
      strokes[0] === last.first &&
      strokes[last.count - 1] === last.tail;
    let next = kept ? last.next : 0;
    while (next < count && now() <= deadline) this.pathEntry(strokes[next++], usePressure);
    this.traced.set(page, {
      count,
      usePressure,
      next,
      first: strokes[0],
      tail: strokes[count - 1],
    });
    return next >= count;
  }

  /** Paint one tile of a page: paper, backdrop, edge, then the ink that overlaps it. */
  private rasterTile(
    page: Page,
    box: PageBox,
    tr: TileRect,
    level: number,
    ink: InkPass,
  ): Tile | null {
    const canvas = createEl("canvas");
    canvas.width = tr.w;
    canvas.height = tr.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // Saved and restored, so a repair later starts from the same state.
    ctx.save();
    ctx.setTransform(level, 0, 0, level, -tr.x, -tr.y);
    this.paintTileContent(
      ctx,
      page,
      box,
      level,
      rectArea({ x: 0, y: 0, w: tr.w, h: tr.h }, level, tr.x, tr.y),
      ink,
    );
    ctx.restore();
    const tile: Tile = { canvas, pageId: page.id, level, rect: tr };
    this.tiles.set(tileKey(page.id, level, tr.col, tr.row), tile, tr.w * tr.h * 4);
    return tile;
  }

  /**
   * What a tile shows of `region` (page px), in page space at `level`: paper,
   * backdrop, pictures under the ink, tables, graphs and the page's edge, the
   * ink that reaches into it, and what lies over the ink.
   */
  private paintTileContent(
    ctx: CanvasRenderingContext2D,
    page: Page,
    box: PageBox,
    level: number,
    region: Bounds,
    ink: InkPass,
  ): void {
    const inked = grow(region, INK_PAD);
    this.paintSheet(ctx, page, box, level, region, ink, inked, inked);
  }

  /**
   * Paint a tile's stale area again, in place: cleared, clipped to the whole
   * device px it covers, and painted exactly as the tile was, so those px
   * come out as a fresh tile's would and the rest stays as it is.
   */
  private repairTile(tile: Tile, page: Page, box: PageBox, ink: InkPass): void {
    const stale = tile.soft ? unite(tile.stale, tile.soft) : tile.stale;
    tile.stale = undefined;
    tile.soft = undefined;
    if (!stale) return;
    const { rect: tr, level } = tile;
    const px = staleRect(stale, level, tr.x, tr.y, tr.w, tr.h);
    const ctx = px ? tile.canvas.getContext("2d") : null;
    if (!px || !ctx) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(px.x, px.y, px.w, px.h);
    ctx.clip();
    ctx.clearRect(px.x, px.y, px.w, px.h);
    ctx.setTransform(level, 0, 0, level, -tr.x, -tr.y);
    scratchLimit = px;
    try {
      this.paintTileContent(ctx, page, box, level, rectArea(px, level, tr.x, tr.y), ink);
    } finally {
      scratchLimit = null;
      ctx.restore();
    }
  }

  /**
   * A preview's stale area painted again in place, as {@link repairTile}
   * does a tile's, and as {@link buildPreview} drew it: without any erase
   * in progress, and the backdrop given a region only for a windowed one.
   */
  private repairPreview(preview: Preview, page: Page, box: PageBox, usePressure: boolean): void {
    const stale = preview.soft ? unite(preview.stale, preview.soft) : preview.stale;
    preview.stale = undefined;
    preview.soft = undefined;
    if (!stale) return;
    const k = preview.scale;
    const origin = preview.window ?? { minX: 0, minY: 0 };
    const { width, height } = preview.canvas;
    const px = staleRect(stale, k, origin.minX * k, origin.minY * k, width, height);
    const ctx = px ? preview.canvas.getContext("2d") : null;
    if (!px || !ctx) return;
    const area = rectArea(px, k, origin.minX * k, origin.minY * k);
    ctx.save();
    ctx.beginPath();
    ctx.rect(px.x, px.y, px.w, px.h);
    ctx.clip();
    ctx.clearRect(px.x, px.y, px.w, px.h);
    ctx.setTransform(k, 0, 0, k, -origin.minX * k, -origin.minY * k);
    scratchLimit = px;
    try {
      const ink: InkPass = { usePressure };
      const inked = grow(area, INK_PAD);
      this.paintSheet(ctx, page, box, k, area, ink, inked, inked, preview.window !== undefined);
    } finally {
      scratchLimit = null;
      ctx.restore();
    }
  }

  /**
   * The eyedropper's sample: a square of `size` device px of a page, its
   * top-left corner at device px (`x`, `y`) of the page drawn at `level`
   * device px per page px, painted afresh (paper, backdrop, pictures, ink)
   * and read back as RGBA. Always on the day's paper, whatever the view
   * shows: dark pages invert only what is painted, and the eyedropper picks
   * the note's own colours (`./eyedropper`). `null` where a canvas cannot be
   * read.
   */
  samplePage(
    page: Page,
    box: PageBox,
    square: { x: number; y: number; size: number },
    level: number,
    usePressure: boolean,
  ): Uint8ClampedArray | null {
    const canvas = createEl("canvas");
    canvas.width = square.size;
    canvas.height = square.size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx || !(level > 0)) return null;
    ctx.setTransform(level, 0, 0, level, -square.x, -square.y);
    const region: Bounds = {
      minX: square.x / level,
      minY: square.y / level,
      maxX: (square.x + square.size) / level,
      maxY: (square.y + square.size) / level,
    };
    const theme = this.paper;
    this.paper = LIGHT_PAPER;
    try {
      const ink: InkPass = { usePressure, still: true };
      this.paintSheet(ctx, page, box, level, region, ink, grow(region, INK_PAD), region);
    } finally {
      this.paper = theme;
    }
    try {
      return ctx.getImageData(0, 0, square.size, square.size).data;
    } catch {
      // A picture from elsewhere taints the canvas; there is nothing to read.
      return null;
    }
  }

  /**
   * A page region painted afresh into `ctx`, at `level` CSS px per page px:
   * paper, backdrop, pictures, tables, graphs and committed ink, exactly as a
   * tile has them, up to (not including) what sits over the ink. The Zoom
   * box's window uses this so its magnified view keeps the page's template and
   * PDF background, not just the ink. `hidden`, `replaced` and `greyed` are a
   * live erase gesture's preview, as the dry tiles get them. The caller sets
   * the context's transform (page space, device scale included) and clips to
   * the window.
   */
  paintZoomView(
    ctx: CanvasRenderingContext2D,
    page: Page,
    box: PageBox,
    window: Bounds,
    level: number,
    usePressure: boolean,
    hidden?: ReadonlySet<string>,
    replaced?: ReadonlyMap<string, readonly Stroke[]>,
    greyed?: ReadonlySet<string>,
  ): void {
    const ink: InkPass = { usePressure, hidden, replaced, greyed, still: true };
    this.paintSheet(ctx, page, box, level, window, ink, grow(window, INK_PAD), null);
  }

  /**
   * What sits over the ink: a checklist's box, pictures in front of the
   * handwriting, and text boxes. The Zoom box paints these after copying in
   * the wet layer, so a stroke in flight goes under them as it will once it
   * is committed, not over them for the rest of the gesture.
   */
  paintZoomForeground(
    ctx: CanvasRenderingContext2D,
    page: Page,
    window: Bounds,
    level: number,
    usePressure: boolean,
    hidden?: ReadonlySet<string>,
    replaced?: ReadonlyMap<string, readonly Stroke[]>,
    greyed?: ReadonlySet<string>,
  ): void {
    page = withShownLayers(page, this.hiddenLayersOf(page.id));
    const look = pageLook(page.backdrop, this.paper);
    // A checklist box sits over its ink but under a picture in front of it.
    for (const task of page.tasks ?? []) paintTaskBox(ctx, page, task, look.night);
    const ink: InkPass = { usePressure, hidden, replaced, greyed, still: true };
    this.paintImages(ctx, page, window, level, ink, true);
    // Text boxes are DOM on the page, so the tile never has them; a
    // magnified view has no DOM above it, and paints them here as exports do.
    for (const box of page.textBoxes) {
      if (!noteOfText(page, box)) paintTextBox(ctx, box, look.night);
    }
  }

  /**
   * Copy the part of the wet layer inside `source` (CSS px of this renderer's
   * canvases) into `dest` (CSS px of `ctx`, whose transform is dpr). The Zoom
   * box overlays the in-progress stroke this way, so a stroke drawn in either
   * view appears in both without tracing it twice. Source is clipped to the
   * viewport; a partly off-screen target copies the part that is on screen.
   */
  blitWet(ctx: CanvasRenderingContext2D, source: Bounds, dest: Bounds): void {
    const left = Math.max(0, source.minX);
    const top = Math.max(0, source.minY);
    const right = Math.min(this.screen.width, source.maxX);
    const bottom = Math.min(this.screen.height, source.maxY);
    const sourceW = source.maxX - source.minX;
    const sourceH = source.maxY - source.minY;
    const destW = dest.maxX - dest.minX;
    const destH = dest.maxY - dest.minY;
    if (right <= left || bottom <= top || sourceW <= 0 || sourceH <= 0) return;
    if (destW <= 0 || destH <= 0) return;
    const dpr = this.screen.dpr;
    ctx.drawImage(
      this.wet.canvas,
      left * dpr,
      top * dpr,
      (right - left) * dpr,
      (bottom - top) * dpr,
      dest.minX + ((left - source.minX) / sourceW) * destW,
      dest.minY + ((top - source.minY) / sourceH) * destH,
      ((right - left) / sourceW) * destW,
      ((bottom - top) / sourceH) * destH,
    );
  }

  /**
   * Paint what the wet layer shows into `ctx`, which is in page `box`'s local
   * space at `scale` CSS px per page px: the Zoom box draws the stroke in
   * flight this way, at its own resolution, so it is as sharp while it is
   * written as once it is committed, and shows while the target is off
   * screen. A stroke begun on another (joined) page is placed by the two
   * pages' layout. False when the layer holds something only its pixels have
   * (a dragged picture or selection): the caller copies it ({@link blitWet}).
   */
  paintWetInto(ctx: CanvasRenderingContext2D, box: PageBox, scale: number): boolean {
    const replay = this.wetReplay;
    if (!replay) return !this.wetRaster;
    const from = this.layout.boxes[replay.pageIndex];
    if (!from) return true;
    ctx.save();
    ctx.translate(from.x - box.x, from.y - box.y);
    replay.paint(ctx, scale);
    ctx.restore();
    return true;
  }

  /** The whole page at thumbnail resolution: the fallback while tiles catch up. */
  private buildPreview(page: Page, box: PageBox, usePressure: boolean): Preview | null {
    const window = this.previewWindow ? clampToPage(this.previewWindow(box), box) : null;
    if (window) return this.buildWindowedPreview(page, box, window, usePressure);
    const scale = previewScale(box.width, box.height);
    const canvas = createEl("canvas");
    canvas.width = Math.max(1, Math.ceil(box.width * scale));
    canvas.height = Math.max(1, Math.ceil(box.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // Saved and restored, so a repair later starts from the same state.
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const all: Bounds = { minX: -Infinity, minY: -Infinity, maxX: Infinity, maxY: Infinity };
    const ink: InkPass = { usePressure };
    this.paintSheet(ctx, page, box, scale, all, ink, all, all);
    ctx.restore();
    const preview: Preview = { canvas, scale };
    this.previews.set(page.id, preview, canvas.width * canvas.height * 4);
    return preview;
  }

  /** A preview of part of a page, `window` (page px), its longest side {@link WINDOWED_PREVIEW_MAX_SIDE}. */
  private buildWindowedPreview(
    page: Page,
    box: PageBox,
    window: Bounds,
    usePressure: boolean,
  ): Preview | null {
    const w = window.maxX - window.minX;
    const h = window.maxY - window.minY;
    const scale = previewScale(w, h, WINDOWED_PREVIEW_MAX_SIDE);
    const canvas = createEl("canvas");
    canvas.width = Math.max(1, Math.ceil(w * scale));
    canvas.height = Math.max(1, Math.ceil(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, -window.minX * scale, -window.minY * scale);
    const ink: InkPass = { usePressure };
    this.paintSheet(ctx, page, box, scale, window, ink, grow(window, INK_PAD), window);
    ctx.restore();
    const preview: Preview = { canvas, scale, window };
    this.previews.set(page.id, preview, canvas.width * canvas.height * 4);
    return preview;
  }

  /**
   * Paper, the page's backdrop, writing guides and furniture, in page space,
   * clipped to the page. Pictures, tables and the rest follow per layer
   * ({@link paintSheet}), above the backdrop and below the ink, so a photo
   * can be written over, as in GoodNotes. The backdrop is told the region
   * (PDF detail is drawn for it), unless `painterRegion` is false: a
   * whole-page preview is drawn without detail, and is repaired as it was
   * drawn.
   */
  private paintPage(
    ctx: CanvasRenderingContext2D,
    page: Page,
    box: PageBox,
    level: number,
    region: Bounds,
    painterRegion = true,
  ): void {
    ctx.beginPath();
    ctx.rect(0, 0, box.width, box.height);
    ctx.clip();
    ctx.fillStyle = paperColorOf(page, this.paper);
    ctx.fillRect(0, 0, box.width, box.height);
    // A 1 page-px rule vanishes at preview scale; keep rules about half a
    // device pixel wide there, as the sidebar thumbnails do.
    if (this.painter) {
      const phase = gridPhase(this.layout, box.index);
      paintPagePaper(this.painter, ctx, page, Math.max(1, 0.5 / level), {
        deviceScale: level,
        paper: this.paper,
        ...(painterRegion && Number.isFinite(region.minX) ? { region } : {}),
        ...(phase ? { phase } : {}),
      });
    }
    if (this.writingGuides) {
      const guideRegion = Number.isFinite(region.minX)
        ? region
        : { minX: 0, minY: 0, maxX: box.width, maxY: box.height };
      paintWritingGuides(
        ctx,
        page,
        guideRegion,
        this.writingGuides,
        paperColorOf(page, this.paper),
        // A preview is drawn small and shown at the view's scale: its lines
        // are as thin as the tiles', not a few times thicker.
        Math.max(level / this.screen.dpr, this.safeScale),
        level,
        gridPhase(this.layout, box.index),
      );
    }
    if (this.doc) {
      const texts = furnitureText(this.doc, box.index, this.notebookTitle);
      paintFurniture(ctx, page.geometry, texts, pageLook(page.backdrop, this.paper).night);
    }
  }

  /**
   * What lies between the paper and the ink of `layer` (one layer's share of
   * `page`, or the page itself): pictures under the ink, tables, graphs,
   * equations and the arrows joining shapes. An arrow is routed against the
   * whole page, so it finds a shape on another layer.
   */
  private paintUnderInk(
    ctx: CanvasRenderingContext2D,
    page: Page,
    layer: Page,
    region: Bounds,
    level: number,
    ink: InkPass,
    after: ImageElement | null = null,
  ): void {
    this.paintImages(ctx, layer, region, level, ink, false, after);
    this.paintTables(ctx, layer, region);
    this.paintGraphs(ctx, layer, region, level);
    this.paintEquations(ctx, layer, region);
    // Arrows joining shapes lie under the ink, as the tables and graphs do.
    const night = pageLook(page.backdrop, this.paper).night;
    const routed = layer === page ? page : { ...page, connectors: layer.connectors };
    paintConnectors(ctx, routed, night, region, this.hiddenConnectors);
  }

  /**
   * A whole sheet as every raster has it: {@link paintPage}'s paper, then
   * for each layer shown on this device, bottom first, what lies under its
   * ink and its ink (culled to `inked`); then, unless `front` is null, the
   * shown pictures in front of the ink (culled to `front`). A page without
   * layers keeps the order it always had: the edge under the ink.
   */
  private paintSheet(
    ctx: CanvasRenderingContext2D,
    page: Page,
    box: PageBox,
    level: number,
    region: Bounds,
    ink: InkPass,
    inked: Bounds,
    front: Bounds | null,
    painterRegion = true,
  ): void {
    this.paintPage(ctx, page, box, level, region, painterRegion);
    const layers = paintLayers(page, this.hiddenLayersOf(page.id));
    const single = layers.length === 1 && layers[0] === page;
    for (const layer of layers) {
      this.paintUnderInk(ctx, page, layer, region, level, ink);
      if (single) this.paintEdge(ctx, box, level);
      this.paintStrokes(ctx, layer, inked, ink.usePressure, ink.hidden, ink.replaced, ink.greyed);
    }
    if (!single) this.paintEdge(ctx, box, level);
    // Pictures in front of the ink stay in front of every layer's (v1, as text boxes do).
    if (front) {
      const shown = single ? page : withShownLayers(page, this.hiddenLayersOf(page.id));
      this.paintImages(ctx, shown, front, level, ink, true);
    }
  }

  /**
   * All that lies over `image` on its page, in the order {@link paintSheet}
   * paints it, into `ctx` in page space at `level`: the pictures after it,
   * tables, ink, the layers above. `limit` is `region` in device px of `ctx`.
   */
  paintOver(
    ctx: CanvasRenderingContext2D,
    pageId: string,
    image: ImageElement,
    level: number,
    region: Bounds,
    limit: PixelRect,
    ink: InkPass,
  ): void {
    const box = this.layout.boxes.find((candidate) => candidate.id === pageId);
    const page = box && this.doc?.pages[box.index];
    if (!box || !page) return;
    const layers = paintLayers(page, this.hiddenLayersOf(page.id));
    const single = layers.length === 1 && layers[0] === page;
    const inked = grow(region, INK_PAD);
    const from = image.front === true ? -1 : layers.findIndex((l) => l.images.includes(image));
    const outer = scratchLimit;
    scratchLimit = limit;
    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(0, 0, box.width, box.height);
      ctx.clip();
      for (let i = from; i >= 0 && i < layers.length; i++) {
        this.paintUnderInk(ctx, page, layers[i], region, level, ink, i === from ? image : null);
        if (single) this.paintEdge(ctx, box, level);
        const { usePressure, hidden, replaced, greyed } = ink;
        this.paintStrokes(ctx, layers[i], inked, usePressure, hidden, replaced, greyed);
      }
      if (!single && from >= 0) this.paintEdge(ctx, box, level);
      const shown = single ? page : withShownLayers(page, this.hiddenLayersOf(page.id));
      this.paintImages(ctx, shown, region, level, ink, true, from < 0 ? image : null);
    } finally {
      ctx.restore();
      scratchLimit = outer;
    }
  }

  /** Whether {@link paintOver} may draw anything in `region`; true when unsure. */
  hasOver(page: Page, image: ImageElement, region: Bounds): boolean {
    const meets = (other: ImageElement): boolean => overlaps(imageBounds(other), region);
    const shown = withShownLayers(page, this.hiddenLayersOf(page.id));
    const fronts = shown.images.filter((other) => other.front === true);
    if (image.front === true) return fronts.slice(fronts.indexOf(image) + 1).some(meets);
    if (fronts.some(meets)) return true;
    const layers = paintLayers(page, this.hiddenLayersOf(page.id));
    const from = layers.findIndex((layer) => layer.images.includes(image));
    return layers.slice(Math.max(0, from)).some((layer, i) => {
      const images = i === 0 ? layer.images.slice(layer.images.indexOf(image) + 1) : layer.images;
      if (images.some((other) => other.front !== true && meets(other))) return true;
      // An arrow is routed and a table laid out only when painted: taken to be over it.
      if ((layer.connectors?.length ?? 0) > 0 || (layer.tables?.length ?? 0) > 0) return true;
      if (layer.graphs?.some((graph) => overlaps(padBounds(graphBounds(graph), 1), region)))
        return true;
      if (layer.equations?.some((eq) => overlaps(padBounds(equationBounds(eq), 2), region)))
        return true;
      return layer.strokes.some((stroke) => {
        const reach = this.strokeReach(stroke);
        return reach !== null && overlaps(reach, region);
      });
    });
  }

  /** The page's hairline edge, left off along a join. */
  private paintEdge(ctx: CanvasRenderingContext2D, box: PageBox, level: number): void {
    // Inset by half a device pixel so the hairline lies inside the clip.
    // Not along a join: joined pages read as one sheet, and the desk beside
    // the join carries a mark instead (`renderBackdrops`).
    const hair = 1 / level;
    const joined = joinedSides(this.layout, box.index);
    const [x0, y0] = [hair / 2, hair / 2];
    const [x1, y1] = [box.width - hair / 2, box.height - hair / 2];
    ctx.strokeStyle = this.paper.edge;
    ctx.lineWidth = hair;
    if (!joined.top && !joined.bottom && !joined.left && !joined.right) {
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      return;
    }
    ctx.beginPath();
    if (!joined.top) ctx.rect(x0, y0, x1 - x0, 0);
    if (!joined.bottom) ctx.rect(x0, y1, x1 - x0, 0);
    if (!joined.left) ctx.rect(x0, y0, 0, y1 - y0);
    if (!joined.right) ctx.rect(x1, y0, 0, y1 - y0);
    ctx.stroke();
  }

  /**
   * The page's images that overlap `region`, bottom to top, at `level`
   * device px per page px: those under the ink, or with `front` those in
   * front of it. A sticky note brings its ink, drawn as `ink` says (the
   * erase preview's hidden and replaced strokes included); a hidden note
   * hides its ink too. Notes are painted without an image painter. With
   * `after`, only the images over that one.
   */
  private paintImages(
    ctx: CanvasRenderingContext2D,
    page: Page,
    region: Bounds,
    level: number,
    ink: InkPass,
    front = false,
    after: ImageElement | null = null,
  ): void {
    const painter = this.imagePainter;
    const night = pageLook(page.backdrop, this.paper).night;
    const first = after ? page.images.indexOf(after) + 1 : 0;
    for (let i = first; i < page.images.length; i++) {
      const image = page.images[i];
      if ((image.front === true) !== front) continue;
      if (!painter && !image.sticky) continue;
      if (this.hiddenImages.has(image)) continue;
      if (this.playedImages.has(image) && !ink.still) continue;
      if (!overlaps(imageBounds(image), region)) continue;
      const inkOnNote = image.sticky
        ? () => {
            for (const stroke of page.strokes) {
              if (stroke.onSticky !== image.id) continue;
              this.paintStroke(
                ctx,
                stroke,
                region,
                ink.usePressure,
                night ? "night" : "day",
                ink.hidden,
                ink.replaced,
                ink.greyed,
              );
            }
          }
        : undefined;
      drawPlacedImage(
        ctx,
        image,
        painter,
        level,
        inkOnNote,
        noteTextOn(page, image, this.hiddenText),
        night,
      );
    }
  }

  /** The page's tables that overlap `region`, under the ink, as every render stacks them. */
  private paintTables(ctx: CanvasRenderingContext2D, page: Page, region: Bounds): void {
    if (!page.tables || page.tables.length === 0) return;
    const night = pageLook(page.backdrop, this.paper).night;
    for (const table of page.tables) {
      if (this.hiddenTables.has(table)) continue;
      const layout = tableLayoutOf(table, ctx);
      const pad = table.size;
      const bounds: Bounds = {
        minX: layout.x - pad,
        minY: layout.y - pad,
        maxX: layout.x + layout.w + pad,
        maxY: layout.y + layout.h + pad,
      };
      if (!overlaps(bounds, region)) continue;
      const editing = this.editingCell?.table === table ? this.editingCell.cell : null;
      paintTable(ctx, table, night, editing, layout);
    }
  }

  /**
   * The page's graphs that overlap `region`, over the tables and under the
   * ink. Each draws from its cached curves (`graph-paint`), so a tile costs
   * a few path strokes once a graph has been sampled at this level.
   */
  private paintGraphs(
    ctx: CanvasRenderingContext2D,
    page: Page,
    region: Bounds,
    level: number,
  ): void {
    if (!page.graphs || page.graphs.length === 0) return;
    const night = pageLook(page.backdrop, this.paper).night;
    const paper = paperColorOf(page, this.paper);
    for (const graph of page.graphs) {
      if (this.hiddenGraphs.has(graph)) continue;
      if (!overlaps(padBounds(graphBounds(graph), 1), region)) continue;
      paintGraph(ctx, graph, { level, night, paper });
    }
  }

  /** The page's typed equations that overlap `region`, over the graphs and under the ink. */
  private paintEquations(ctx: CanvasRenderingContext2D, page: Page, region: Bounds): void {
    if (!page.equations || page.equations.length === 0) return;
    const night = pageLook(page.backdrop, this.paper).night;
    for (const equation of page.equations) {
      if (this.hiddenEquations.has(equation)) continue;
      if (!overlaps(padBounds(equationBounds(equation), 2), region)) continue;
      paintEquation(ctx, equation, night);
    }
  }

  private paintStrokes(
    ctx: CanvasRenderingContext2D,
    page: Page,
    region: Bounds,
    usePressure: boolean,
    hidden?: ReadonlySet<string>,
    replaced?: ReadonlyMap<string, readonly Stroke[]>,
    greyed?: ReadonlySet<string>,
  ): void {
    const shade = inkShade(pageLook(page.backdrop, this.paper));
    // A sticky note's ink is drawn with its note (`paintImages`).
    const notes = noteIdsOf(page.images);
    // A cover tape lies over all the ink, whenever it was laid.
    const groups = this.tapeSheets.groupsOf(page.strokes, hidden, greyed);
    const night = shade === "night";
    for (const stroke of tapesLast(page.strokes)) {
      if (isNoteInk(stroke, notes)) continue;
      const group = groups?.get(stroke);
      if (group) {
        // Drawn once, where its last tape lies: over the tapes laid before it.
        if (group.last !== stroke || !overlaps(grow(group.box, INK_PAD), region)) continue;
        paintTapeGroup(ctx, group.tapes, { revealed: this.tapeRevealed(stroke), night });
        continue;
      }
      this.paintStroke(ctx, stroke, region, usePressure, shade, hidden, replaced, greyed);
    }
  }

  /**
   * One stroke as the tiles draw it: left out when hidden, grey while the
   * eraser holds it, its pieces while the eraser cuts it (a piece grey when
   * it is the stretch being cut away).
   */
  private paintStroke(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    region: Bounds,
    usePressure: boolean,
    shade: InkShade,
    hidden?: ReadonlySet<string>,
    replaced?: ReadonlyMap<string, readonly Stroke[]>,
    greyed?: ReadonlySet<string>,
  ): void {
    if (hidden?.has(stroke.id) || this.hiddenStrokes.has(stroke.id)) return;
    const pieces = replaced?.get(stroke.id);
    if (pieces && stroke.tool === "highlighter" && decorOf(stroke) === null) {
      // Laid down in one coat, as the highlight they are cut from was: then
      // they differ from it only where the eraser went, which is all the
      // eraser has painted again.
      const isGrey = (piece: Stroke): boolean => greyed?.has(piece.id) === true;
      this.paintCoat(
        ctx,
        pieces.filter((piece) => !isGrey(piece)),
        region,
        usePressure,
        shade,
        false,
      );
      this.paintCoat(ctx, pieces.filter(isGrey), region, usePressure, shade, true);
      return;
    }
    if (pieces) {
      for (const piece of pieces) {
        this.paintEntry(ctx, piece, region, usePressure, shade, greyed?.has(piece.id) === true);
      }
      return;
    }
    this.paintEntry(ctx, stroke, region, usePressure, shade, greyed?.has(stroke.id) === true);
  }

  private paintEntry(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    region: Bounds,
    usePressure: boolean,
    shade: InkShade,
    grey = false,
  ): void {
    const bounds = this.strokeReach(stroke);
    if (!bounds || !overlaps(bounds, region)) return;
    const entry = this.pathEntry(stroke, usePressure);
    if (entry.runs.length === 0) return;
    const faded = this.fadedStrokes.has(stroke.id);
    if (faded) {
      ctx.save();
      ctx.globalAlpha *= FADED_INK_ALPHA;
    }
    // Grey is only a colour: the outline traced for the stroke is the same.
    const look = grey ? erasingLook(stroke) : stroke;
    const revealed = this.tapeRevealed(stroke);
    paintStroke(
      ctx,
      entry,
      look,
      this.highlighterAlpha,
      shade,
      decorOf(look),
      stroke.pts,
      revealed,
    );
    if (faded) ctx.restore();
  }

  /** Highlighter pieces of one stroke painted together, in one coat (`paintOnce`). */
  private paintCoat(
    ctx: CanvasRenderingContext2D,
    pieces: readonly Stroke[],
    region: Bounds,
    usePressure: boolean,
    shade: InkShade,
    grey: boolean,
  ): void {
    const runs: InkRun[] = [];
    const paths: Path2D[] = [];
    let first: Stroke | null = null;
    for (const piece of pieces) {
      const bounds = this.strokeReach(piece);
      if (!bounds || !overlaps(bounds, region)) continue;
      const entry = this.pathEntry(piece, usePressure);
      if (entry.runs.length === 0) continue;
      runs.push(...entry.runs);
      paths.push(...entry.paths);
      first ??= piece;
    }
    if (!first) return;
    const faded = this.fadedStrokes.has(first.id);
    if (faded) {
      ctx.save();
      ctx.globalAlpha *= FADED_INK_ALPHA;
    }
    paintStroke(
      ctx,
      { runs, paths },
      grey ? erasingLook(first) : first,
      this.highlighterAlpha,
      shade,
    );
    if (faded) ctx.restore();
  }

  /** Whether page `pageIndex` of the document last painted is shown inverted (`pageLook`). */
  private nightAt(pageIndex: number): boolean {
    const page = this.doc?.pages[pageIndex];
    return page ? pageLook(page.backdrop, this.paper).night : false;
  }

  /** How page `pageIndex` of the document last painted shows its ink (`inkShade`). */
  private shadeAt(pageIndex: number): InkShade {
    const page = this.doc?.pages[pageIndex];
    return page ? inkShade(pageLook(page.backdrop, this.paper)) : "day";
  }

  /**
   * The stroke's runs and their `Path2D`s, traced once. They are reused
   * only for the same points array with the same fingerprint (the width, the
   * point count and both end points). Every command gives a stroke a new
   * array, which is what catches a turn or a mirror about a centre that one
   * of its ends sits on: a figure eight started from its middle and turned
   * keeps both ends, its count and its width. The fingerprint still catches
   * an array edited in place.
   */
  /**
   * Padded bounding box of `stroke` in page space, cached without tracing its
   * runs or `Path2D`s. Lets a tile skip strokes outside its region cheaply.
   */
  private strokeReach(stroke: Stroke): Bounds | null {
    const pts = stroke.pts;
    const n = pts.length;
    const shape = stroke.shape !== undefined;
    const heads = stroke.heads !== undefined;
    const tilt = stroke.tilt;
    const cached = this.reaches.get(stroke);
    if (
      cached &&
      cached.pts === pts &&
      cached.tilt === tilt &&
      cached.shape === shape &&
      cached.heads === heads &&
      Object.is(cached.size, stroke.size) &&
      cached.count === n &&
      Object.is(cached.ends[0], pts[0]) &&
      Object.is(cached.ends[1], pts[1]) &&
      Object.is(cached.ends[2], pts[n - 3]) &&
      Object.is(cached.ends[3], pts[n - 2])
    ) {
      return cached.bounds;
    }
    let bounds: Bounds | null = null;
    if (n >= 3) {
      const b = strokeBounds(stroke);
      if (b) {
        // Arrowheads reach sideways past the line's ends; a tilted brush, past its nib.
        const pad = inkReach(stroke) + (heads ? HEAD_MAX / 2 : 0);
        bounds = { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
      }
    }
    this.reaches.set(stroke, {
      size: stroke.size,
      shape,
      heads,
      count: n,
      ends: [pts[0] ?? 0, pts[1] ?? 0, pts[n - 3] ?? 0, pts[n - 2] ?? 0],
      pts,
      tilt,
      bounds,
    });
    return bounds;
  }

  private pathEntry(stroke: Stroke, usePressure: boolean): PathEntry {
    const pressure = pressureFor(stroke.tool, usePressure);
    const pts = stroke.pts;
    const n = pts.length;
    const cached = this.paths.get(stroke);
    const tilt = stroke.tilt;
    if (
      cached &&
      cached.pts === pts &&
      cached.tilt === tilt &&
      cached.pressure === pressure &&
      Object.is(cached.size, stroke.size) &&
      Object.is(cached.nib, stroke.nib) &&
      cached.tip === stroke.tip &&
      cached.dash === stroke.dash &&
      cached.dashFrom === stroke.dashFrom &&
      cached.count === n &&
      Object.is(cached.ends[0], pts[0]) &&
      Object.is(cached.ends[1], pts[1]) &&
      Object.is(cached.ends[2], pts[n - 3]) &&
      Object.is(cached.ends[3], pts[n - 2])
    ) {
      return cached;
    }
    let runs: InkRun[] = [];
    const bounds = this.strokeReach(stroke);
    if (n >= 3) {
      const shape = stroke.shape !== undefined;
      runs = inkRuns(pts, penFor(styleOf(stroke, usePressure)), shape, tilt);
    }
    const entry: PathEntry = {
      pressure,
      size: stroke.size,
      nib: stroke.nib,
      tip: stroke.tip,
      dash: stroke.dash,
      dashFrom: stroke.dashFrom,
      count: n,
      ends: [pts[0], pts[1], pts[n - 3], pts[n - 2]],
      pts,
      tilt,
      runs,
      paths: runs.map(pathOf),
      bounds,
    };
    this.paths.set(stroke, entry);
    return entry;
  }

  /** The selection box round `bounds`, `pad` page px outside it; `ctx` is in page space. */
  private drawSelectionBox(ctx: CanvasRenderingContext2D, bounds: Bounds, pad: number): void {
    const { minX, minY, maxX, maxY } = bounds;
    ctx.save();
    selectionLine(ctx, this.safeScale);
    ctx.strokeRect(minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad);
    ctx.restore();
  }

  /**
   * Draw connectors over what the wet layer already shows (a dragged
   * selection's draft, drawn just before), routed to where the drag has
   * their shapes: they follow the drag, out of the tiles meanwhile.
   */
  paintWetConnectors(pageIndex: number, routed: readonly RoutedConnector[]): void {
    const box = this.layout.boxes[pageIndex];
    const page = this.doc?.pages[pageIndex];
    if (!box || !page || routed.length === 0) return;
    const ctx = this.wet.ctx;
    this.toLayoutSpace(ctx);
    this.enterPage(ctx, box);
    const night = pageLook(page.backdrop, this.paper).night;
    for (const item of routed) paintConnector(ctx, item, night);
    ctx.restore();
    this.wetReplay = null;
    this.setWetVisible(true);
  }

  /**
   * Draw the lasso being drawn (page space, flat `[x, y, …]`) on the wet
   * layer: a dashed line, no filled area (Joost on PR #59), in the selection
   * box's colour. `closed` joins its end back to its start (a box, a span of
   * lines); a freehand lasso is left open while the pen is down, as
   * Goodnotes draws it, and closes only on the lift.
   */
  renderLasso(pageIndex: number, loop: readonly number[], closed = true): void {
    const box = this.layout.boxes[pageIndex];
    const ctx = this.wet.ctx;
    this.wipe(ctx);
    if (!box || loop.length < 4) return;
    this.toLayoutSpace(ctx);
    // A loop may run on over the pages beside it; joined, it keeps to the sheets.
    this.enterWetPage(ctx, box, true);
    const paint = (c: CanvasRenderingContext2D, scale: number): void => {
      c.beginPath();
      c.moveTo(loop[0], loop[1]);
      for (let i = 2; i + 1 < loop.length; i += 2) c.lineTo(loop[i], loop[i + 1]);
      if (closed) c.closePath();
      selectionLine(c, scale);
      c.lineJoin = "round";
      c.stroke();
    };
    paint(ctx, this.safeScale);
    ctx.restore();
    this.wetReplay = { pageIndex, paint, loose: true };
    this.setWetVisible(true);
  }

  /**
   * Draw a lasso selection being dragged (page space) on the wet layer,
   * moved by (dx, dy): its images, then its ink over them, as the tiles
   * stack them. While it is dragged it is hidden from the tiles, so a move
   * costs one redraw of the selection per frame, from the cached outlines,
   * instead of re-rasterising every tile it crosses. A resize passes
   * `scale`: the same outlines drawn `k` times the size about (x, y), which
   * is what `ScaleElements` commits (ink width scales with the ink). A turn
   * passes `turn`: the outlines turned `angle` radians clockwise about
   * (x, y), which is what `ReorientElements` commits for the ink and the
   * pictures (text boxes are DOM, and stay upright). `clip` false draws it
   * past its page's edge too: a move can carry it onto another page.
   */
  renderSelectionDraft(
    pageIndex: number,
    strokes: readonly Stroke[],
    images: readonly ImageElement[],
    dx: number,
    dy: number,
    usePressure: boolean,
    scale?: { x: number; y: number; k: number },
    turn?: { x: number; y: number; angle: number },
    tables: readonly TableElement[] = [],
    graphs: readonly GraphElement[] = [],
    clip = true,
    equations: readonly EquationElement[] = [],
    noteText?: readonly TextBoxElement[],
  ): void {
    const box = this.layout.boxes[pageIndex];
    const ctx = this.wet.ctx;
    this.wipe(ctx);
    if (!box) return;
    this.toLayoutSpace(ctx);
    // Moving, the draft may be drawn over another page (it is dropped there);
    // joined pages are one sheet, so it is clipped to the sheets either way.
    if (clip || this.layout.joined === true) this.enterWetPage(ctx, box);
    else this.enterPage(ctx, box, false);
    // A table stays upright under a turn (its middle goes round, as
    // `ReorientElements` commits), so it is drawn before the turn is applied.
    const night = this.nightAt(pageIndex);
    if (graphs.length > 0) {
      // Upright as well, like a table: its middle goes round under a turn.
      const page = this.doc?.pages[pageIndex];
      const paper = page ? paperColorOf(page, this.paper) : this.paper.paper;
      ctx.save();
      ctx.translate(dx, dy);
      if (scale && scale.k > 0 && Number.isFinite(scale.k)) {
        ctx.translate(scale.x, scale.y);
        ctx.scale(scale.k, scale.k);
        ctx.translate(-scale.x, -scale.y);
      }
      for (const graph of graphs) {
        ctx.save();
        if (turn && Number.isFinite(turn.angle) && turn.angle !== 0) {
          const cx = graph.x + graph.w / 2;
          const cy = graph.y + graph.h / 2;
          const c = Math.cos(turn.angle);
          const s = Math.sin(turn.angle);
          const tx = turn.x + (cx - turn.x) * c - (cy - turn.y) * s;
          const ty = turn.y + (cx - turn.x) * s + (cy - turn.y) * c;
          ctx.translate(tx - cx, ty - cy);
        }
        paintGraph(ctx, graph, { level: this.deviceScale, night, paper });
        ctx.restore();
      }
      ctx.restore();
    }
    if (tables.length > 0) {
      ctx.save();
      ctx.translate(dx, dy);
      if (scale && scale.k > 0 && Number.isFinite(scale.k)) {
        ctx.translate(scale.x, scale.y);
        ctx.scale(scale.k, scale.k);
        ctx.translate(-scale.x, -scale.y);
      }
      for (const table of tables) {
        const layout = tableLayoutOf(table, ctx);
        if (turn && Number.isFinite(turn.angle) && turn.angle !== 0) {
          const cx = layout.x + layout.w / 2;
          const cy = layout.y + layout.h / 2;
          const c = Math.cos(turn.angle);
          const s = Math.sin(turn.angle);
          const tx = turn.x + (cx - turn.x) * c - (cy - turn.y) * s;
          const ty = turn.y + (cx - turn.x) * s + (cy - turn.y) * c;
          ctx.save();
          ctx.translate(tx - cx, ty - cy);
          paintTable(ctx, table, night, null, layout);
          ctx.restore();
        } else paintTable(ctx, table, night, null, layout);
      }
      ctx.restore();
    }
    if (equations.length > 0) {
      // Upright as well: an equation's middle goes round under a turn.
      ctx.save();
      ctx.translate(dx, dy);
      if (scale && scale.k > 0 && Number.isFinite(scale.k)) {
        ctx.translate(scale.x, scale.y);
        ctx.scale(scale.k, scale.k);
        ctx.translate(-scale.x, -scale.y);
      }
      for (const equation of equations) {
        ctx.save();
        if (turn && Number.isFinite(turn.angle) && turn.angle !== 0) {
          const cx = equation.x + equation.w / 2;
          const cy = equation.y + equation.h / 2;
          const c = Math.cos(turn.angle);
          const s = Math.sin(turn.angle);
          const tx = turn.x + (cx - turn.x) * c - (cy - turn.y) * s;
          const ty = turn.y + (cx - turn.x) * s + (cy - turn.y) * c;
          ctx.translate(tx - cx, ty - cy);
        }
        paintEquation(ctx, equation, night);
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.translate(dx, dy);
    if (scale && scale.k > 0 && Number.isFinite(scale.k)) {
      ctx.translate(scale.x, scale.y);
      ctx.scale(scale.k, scale.k);
      ctx.translate(-scale.x, -scale.y);
    }
    if (turn && Number.isFinite(turn.angle) && turn.angle !== 0) {
      ctx.translate(turn.x, turn.y);
      ctx.rotate(turn.angle);
      ctx.translate(-turn.x, -turn.y);
    }
    // A selection's own tapes that touch stay one piece while it is dragged.
    const tapes = this.tapeSheets.groupsAmong(strokes);
    const drawOn = (c: CanvasRenderingContext2D, stroke: Stroke, shade: InkShade): void => {
      const entry = this.pathEntry(stroke, usePressure);
      const revealed = this.tapeRevealed(stroke);
      const group = tapes?.get(stroke);
      if (group) {
        if (group.last === stroke) {
          paintTapeGroup(c, group.tapes, { revealed, night: shade === "night" });
        }
        return;
      }
      paintStroke(
        c,
        entry,
        stroke,
        this.highlighterAlpha,
        shade,
        decorOf(stroke),
        stroke.pts,
        revealed,
      );
    };
    const draw = (stroke: Stroke, shade: InkShade): void => drawOn(ctx, stroke, shade);
    const notes = noteIdsOf(images);
    // Copies (of a selection over several pages) bring their notes' text with them.
    const onPage = noteText ? { textBoxes: noteText } : this.doc?.pages[pageIndex];
    const pictures = (front: boolean): void => {
      for (const image of images) {
        if ((image.front === true) !== front) continue;
        const inkOnNote = image.sticky
          ? () => {
              for (const stroke of strokes)
                if (stroke.onSticky === image.id) draw(stroke, night ? "night" : "day");
            }
          : undefined;
        // A note's text goes with it, drawn as the tiles draw it.
        const text = onPage ? noteTextOn(onPage, image, this.hiddenText) : [];
        const painter = this.draftPainter(image);
        drawPlacedImage(ctx, image, painter, this.deviceScale, inkOnNote, text, night);
      }
    };
    pictures(false);
    const ink = tapesLast(strokes).filter((stroke) => !isNoteInk(stroke, notes));
    const shade = this.shadeAt(pageIndex);
    const grown = scale && scale.k > 0 && Number.isFinite(scale.k) ? scale.k : 1;
    const placed = !scale && !turn;
    if (!this.blitSelectionRaster(ctx, strokes, ink, usePressure, shade, drawOn, placed, grown)) {
      for (const stroke of ink) draw(stroke, shade);
    }
    pictures(true);
    ctx.restore();
    this.setWetVisible(true);
  }

  /**
   * Draw a dragged selection's ink from one picture, made the first time, so
   * a frame costs a copy however many strokes it holds. Returns false when
   * the ink should be drawn stroke by stroke: too few strokes to be worth it,
   * or a picture too large to keep. A move (`placed`) puts it on a whole
   * device px, so the ink stays as sharp as in the tiles. A resize or a turn
   * draws the same picture through `ctx`'s transform, `grown` times the
   * size: it redrew every stroke on every frame before (2,000 strokes: 10 to
   * 12 ms a frame on an iPad Air, FineNotes#201). Enlarged, the picture is
   * made again with more detail ({@link selectionRasterDetail}) while one
   * that size may be kept, so the ink is soft only between those steps, and
   * only until the lift commits it to the tiles.
   */
  private blitSelectionRaster(
    ctx: CanvasRenderingContext2D,
    selection: readonly Stroke[],
    ink: readonly Stroke[],
    usePressure: boolean,
    shade: InkShade,
    drawOn: (c: CanvasRenderingContext2D, stroke: Stroke, shade: InkShade) => void,
    placed = true,
    grown = 1,
  ): boolean {
    if (ink.length < SELECTION_RASTER_MIN_STROKES) return false;
    const base = this.deviceScale;
    let raster = this.selectionRaster;
    if (
      !raster ||
      raster.selection !== selection ||
      raster.base !== base ||
      raster.usePressure !== usePressure ||
      raster.shade !== shade ||
      raster.alpha !== this.highlighterAlpha
    ) {
      this.releaseSelectionRaster();
      raster = {
        selection,
        base,
        detail: 0,
        usePressure,
        shade,
        alpha: this.highlighterAlpha,
        canvas: null,
        x: 0,
        y: 0,
      };
      this.selectionRaster = raster;
    }
    // Never coarser than the picture it has: a resize that shrinks again keeps it.
    const wanted = Math.max(selectionRasterDetail(grown), raster.detail);
    if (wanted !== raster.detail) {
      const bounds = this.inkBounds(ink, usePressure);
      let detail = wanted;
      let box = bounds ? selectionRasterBox(bounds, base * detail) : null;
      while (!box && bounds && detail > 1 && detail / 2 > raster.detail) {
        detail /= 2;
        box = selectionRasterBox(bounds, base * detail);
      }
      // No larger picture may be kept: the one it has goes on, softer.
      if (!box && raster.detail > 0) return this.drawSelectionRaster(ctx, raster, placed);
      raster.detail = detail;
      if (raster.canvas) {
        raster.canvas.width = 0;
        raster.canvas.height = 0;
        raster.canvas = null;
      }
      if (box) {
        const level = base * detail;
        const canvas = createEl("canvas");
        canvas.width = box.width;
        canvas.height = box.height;
        const c = canvas.getContext("2d");
        if (c) {
          c.setTransform(level, 0, 0, level, -box.x * level, -box.y * level);
          for (const stroke of ink) drawOn(c, stroke, shade);
          raster.canvas = canvas;
          raster.x = box.x;
          raster.y = box.y;
        }
      }
    }
    return this.drawSelectionRaster(ctx, raster, placed);
  }

  /** Copy the selection's picture into `ctx`, which is in the dragged selection's page space. */
  private drawSelectionRaster(
    ctx: CanvasRenderingContext2D,
    raster: NonNullable<Renderer["selectionRaster"]>,
    placed: boolean,
  ): boolean {
    const { canvas } = raster;
    if (!canvas) return false;
    const level = raster.base * raster.detail;
    if (placed && raster.detail === 1) {
      const view = ctx.getTransform();
      ctx.save();
      ctx.setTransform(
        1,
        0,
        0,
        1,
        Math.round(view.a * raster.x + view.e),
        Math.round(view.d * raster.y + view.f),
      );
      ctx.drawImage(canvas, 0, 0);
      ctx.restore();
      return true;
    }
    ctx.drawImage(canvas, raster.x, raster.y, canvas.width / level, canvas.height / level);
    return true;
  }

  /** The union of what these strokes paint, page px; null when they paint nothing. */
  private inkBounds(ink: readonly Stroke[], usePressure: boolean): Bounds | null {
    let out: Bounds | null = null;
    for (const stroke of ink) {
      const b = this.pathEntry(stroke, usePressure).bounds;
      if (!b) continue;
      out = out
        ? {
            minX: Math.min(out.minX, b.minX),
            minY: Math.min(out.minY, b.minY),
            maxX: Math.max(out.maxX, b.maxX),
            maxY: Math.max(out.maxY, b.maxY),
          }
        : b;
    }
    return out;
  }

  /** The canvas of the dry layer now: {@link coverDry} replaces it. */
  get dryCanvas(): HTMLCanvasElement {
    return this.dry.canvas;
  }

  /**
   * Leave the dry layer's canvas, as it is, over a new one that takes its
   * place: the caller fades the old one away and frees it. Nothing is
   * copied: on the iPad drawing from the dry canvas waited 100 to 250 ms for
   * all that was drawn on it, after every zoom and whatever the size copied.
   * `null`, with nothing changed, where no canvas can be had.
   */
  coverDry(): HTMLCanvasElement | null {
    const old = this.dry.canvas;
    const canvas = createEl("canvas", { cls: old.className });
    canvas.width = old.width;
    canvas.height = old.height;
    canvas.style.cssText = old.style.cssText;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    old.before(canvas);
    this.dry = { canvas, ctx };
    // The new canvas is empty: the next paint is a whole one.
    this.dryShown = null;
    return old;
  }

  /** Whether page `pageIndex` of a document of `count` pages is on screen. */
  isPageOnScreen(pageIndex: number, count: number): boolean {
    return this.boxesOnScreen(count).some((box) => box.index === pageIndex);
  }

  /** Let go of a dragged selection's picture: the drag is over. */
  releaseSelectionRaster(): void {
    const canvas = this.selectionRaster?.canvas;
    if (canvas) {
      // WebKit frees a canvas's memory only once it has no size.
      canvas.width = 0;
      canvas.height = 0;
    }
    this.selectionRaster = null;
  }

  /**
   * Paint a newly committed stroke into every cached tile (and the preview)
   * it overlaps, WITHOUT re-rasterising them. This keeps commit O(1) in the
   * page's stroke count: the O(n) full repaint was starving the main thread
   * (and dropping incoming pointer events) as a note filled up. The caller
   * then repaints the dry layer, which is a blit.
   */
  appendCommittedStroke(pageIndex: number, stroke: Stroke, usePressure: boolean): void {
    const box = this.layout.boxes[pageIndex];
    if (!box) return;
    const entry = this.pathEntry(stroke, usePressure);
    if (entry.runs.length === 0 || !entry.bounds) return;
    // Under a picture in front of the ink, the stroke cannot simply be drawn
    // on top of the cached tiles: redraw that part of the page instead.
    const bounds = entry.bounds;
    const page = this.doc?.pages[pageIndex];
    if (
      (stroke.onSticky !== undefined && page && isNoteInk(stroke, noteIdsOf(page.images))) ||
      page?.images.some((image) => image.front === true && overlaps(imageBounds(image), bounds)) ||
      // Ink under a cover tape goes under it, and a new tape is drawn as tapes are.
      isTape(stroke) ||
      page?.strokes.some((other) => isTape(other) && this.tapeOver(other, bounds)) ||
      // Ink on a board's lower layer goes under the layers above it.
      (page !== undefined && !onTopLayer(page, stroke, this.hiddenLayersOf(page.id)))
    ) {
      this.invalidateRegion(pageIndex, bounds);
      return;
    }
    const shade = this.shadeAt(pageIndex);
    for (const tile of this.tiles.values()) {
      if (tile.pageId !== box.id || tile.level !== this.level) continue;
      const tr = tile.rect;
      const region: Bounds = {
        minX: tr.x / tile.level,
        minY: tr.y / tile.level,
        maxX: (tr.x + tr.w) / tile.level,
        maxY: (tr.y + tr.h) / tile.level,
      };
      if (!overlaps(entry.bounds, region)) continue;
      const ctx = tile.canvas.getContext("2d");
      if (!ctx) continue;
      ctx.save();
      ctx.setTransform(tile.level, 0, 0, tile.level, -tr.x, -tr.y);
      ctx.beginPath();
      ctx.rect(0, 0, box.width, box.height);
      ctx.clip();
      paintStroke(ctx, entry, stroke, this.highlighterAlpha, shade, decorOf(stroke), stroke.pts);
      ctx.restore();
    }
    const preview = this.previews.peek(box.id);
    const ctx = preview?.canvas.getContext("2d");
    if (preview && ctx) {
      ctx.save();
      const k = preview.scale;
      const origin = preview.window ?? { minX: 0, minY: 0 };
      ctx.setTransform(k, 0, 0, k, -origin.minX * k, -origin.minY * k);
      ctx.beginPath();
      ctx.rect(0, 0, box.width, box.height);
      ctx.clip();
      paintStroke(ctx, entry, stroke, this.highlighterAlpha, shade, decorOf(stroke), stroke.pts);
      ctx.restore();
    }
    // The tiles under it changed; the rest of the dry layer did not. A
    // stand-in from the last zoom has not got it.
    this.dropFallback(box, bounds);
    this.damageDry(box, bounds);
    this.onStale?.(box.id, bounds);
  }

  /** Whether `stroke` is a tape shown through: it, or the tape it mirrors. */
  private tapeRevealed(stroke: Stroke): boolean {
    if (!isTape(stroke) || this.revealedTapes.size === 0) return false;
    if (this.revealedTapes.has(stroke.id)) return true;
    const owner = stroke.join ? ownerOf(stroke.join) : null;
    return owner !== null && this.revealedTapes.has(owner.id);
  }

  /** Whether cover tape `tape` reaches into `bounds` (page px). */
  private tapeOver(tape: Stroke, bounds: Bounds): boolean {
    const entry = this.pathEntry(tape, false);
    return entry.bounds !== null && overlaps(entry.bounds, bounds);
  }

  /** Draw the in-progress stroke (page space) on the wet layer. */
  renderWet(pageIndex: number, pts: number[], style: StrokeStyle): void {
    this.renderWetMany(pageIndex, [pts], style);
  }

  /**
   * Draw an image being moved, resized or rotated (page space) on the wet
   * layer. While it is dragged it is hidden from the tiles, so the gesture
   * costs one blit per frame instead of re-rasterising every tile it crosses;
   * it floats above the ink until the pen lifts, then drops back beneath it.
   */
  renderImageDraft(pageIndex: number, image: ImageElement, usePressure = false): void {
    const box = this.layout.boxes[pageIndex];
    const ctx = this.wet.ctx;
    this.wipe(ctx);
    if (!box || (!this.imagePainter && !image.sticky)) return;
    this.toLayoutSpace(ctx);
    this.enterWetPage(ctx, box);
    drawPlacedImage(
      ctx,
      image,
      this.draftPainter(image),
      this.deviceScale,
      this.draftInk(pageIndex, image, usePressure),
      this.draftText(pageIndex, image),
      this.nightAt(pageIndex),
    );
    ctx.restore();
    this.setWetVisible(true);
  }

  /**
   * The ink of the note `draft` is a moved copy of (same id), drawn where
   * the draft has the note: the cached outlines under the map from the
   * note's frame to the draft's, as `MoveNoteInk` will commit it.
   */
  private draftInk(
    pageIndex: number,
    draft: ImageElement,
    usePressure: boolean,
  ): (() => void) | undefined {
    const page = this.doc?.pages[pageIndex];
    const note = draft.sticky ? page?.images.find((image) => image.id === draft.id) : undefined;
    if (!page || !note) return undefined;
    const m: Affine = noteMove(note, draft);
    const ctx = this.wet.ctx;
    const night = this.nightAt(pageIndex);
    return () => {
      ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      for (const stroke of page.strokes) {
        if (stroke.onSticky !== note.id) continue;
        const entry = this.pathEntry(stroke, usePressure);
        paintStroke(
          ctx,
          entry,
          stroke,
          this.highlighterAlpha,
          night ? "night" : "day",
          decorOf(stroke),
          stroke.pts,
        );
      }
    };
  }

  /** The text of the note `draft` is a moved copy of, where the draft has the note. */
  private draftText(pageIndex: number, draft: ImageElement): TextBoxElement[] {
    const page = this.doc?.pages[pageIndex];
    const note = draft.sticky ? page?.images.find((image) => image.id === draft.id) : undefined;
    if (!page || !note) return [];
    return noteTextOn(page, note, this.hiddenText).map((box) => ({
      ...box,
      ...noteTextMoved(box, note, draft),
    }));
  }

  /**
   * Draw a picture being cropped (page space) on the wet layer: the whole
   * picture — `picture` is its uncropped box, with no `crop` of its own —
   * and, over it, a dark veil on everything the crop rectangle (fractions of
   * the picture) leaves out. The element itself is hidden from the tiles
   * meanwhile, as for a drag. The crop frame and its handles are DOM.
   */
  renderImageCropDraft(pageIndex: number, picture: ImageElement, crop: ImageCrop): void {
    const box = this.layout.boxes[pageIndex];
    const ctx = this.wet.ctx;
    this.wipe(ctx);
    if (!box || !this.imagePainter || !(picture.w > 0) || !(picture.h > 0)) return;
    this.toLayoutSpace(ctx);
    this.enterWetPage(ctx, box);
    drawPlacedImage(ctx, picture, this.draftPainter(picture), this.deviceScale);
    const { w, h } = picture;
    ctx.translate(picture.x + w / 2, picture.y + h / 2);
    const rotation = rotationOf(picture);
    if (rotation !== 0) ctx.rotate(rotation);
    ctx.translate(-w / 2, -h / 2);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(crop.x * w, crop.y * h, crop.w * w, crop.h * h);
    ctx.fillStyle = CROP_VEIL;
    ctx.fill("evenodd");
    ctx.restore();
    this.setWetVisible(true);
  }

  /**
   * Draw several in-progress strokes at once on the wet layer — a table being
   * dragged out, which is an outline plus its row and column lines.
   */
  renderWetMany(pageIndex: number, strokes: readonly number[][], style: StrokeStyle): void {
    const box = this.layout.boxes[pageIndex];
    const ctx = this.wet.ctx;
    this.wipe(ctx);
    if (!box) return;
    this.toLayoutSpace(ctx);
    this.enterWetPage(ctx, box);
    const shade = this.shadeAt(pageIndex);
    const paint = (c: CanvasRenderingContext2D): void => {
      for (const pts of strokes) fillStroke(c, pts, style, this.highlighterAlpha, shade);
    };
    paint(ctx);
    ctx.restore();
    this.wetReplay = { pageIndex, paint };
    this.setWetVisible(true);
  }

  /**
   * Draw strokes that are not committed yet, each in its own style, on the
   * wet layer: a highlight snapped to a PDF's text, a stroke a line, while
   * the pen drags it out.
   */
  renderWetStrokes(pageIndex: number, strokes: readonly Stroke[]): void {
    const box = this.layout.boxes[pageIndex];
    const ctx = this.wet.ctx;
    this.wipe(ctx);
    if (!box) return;
    this.toLayoutSpace(ctx);
    this.enterWetPage(ctx, box);
    const shade = this.shadeAt(pageIndex);
    // The strips of one drag over a PDF's lines are one piece as they are laid too; past a
    // few lines, only once they lie: their outline is worked out anew at every move.
    const strips =
      strokes.length > 1 && strokes.length <= WET_JOINED_TAPES && strokes.every(isTape);
    const paint = (c: CanvasRenderingContext2D): void => {
      if (strips) return paintTapes(c, strokes, { night: shade === "night" });
      for (const stroke of strokes) {
        fillStroke(c, stroke.pts, styleOf(stroke, false), this.highlighterAlpha, shade);
      }
    };
    paint(ctx);
    ctx.restore();
    this.wetReplay = { pageIndex, paint };
    this.setWetVisible(true);
  }

  /**
   * Draw the handwriting being written, already traced into `runs` (page
   * space), on the wet layer, painted as a stored stroke of `style` is.
   */
  renderWetRuns(
    pageIndex: number,
    runs: readonly InkRun[],
    style: StrokeStyle,
    changed: RunBox | null = null,
  ): void {
    const box = this.layout.boxes[pageIndex];
    const ctx = this.wet.ctx;
    const shade = this.shadeAt(pageIndex);
    const paint = (c: CanvasRenderingContext2D): void => {
      paintStroke(c, { runs }, style, this.highlighterAlpha, shade);
    };
    if (
      box &&
      changed &&
      this.matchesWetInk(pageIndex, box, style, shade) &&
      this.repairWetRuns(box, runs, style, shade, changed)
    ) {
      this.wetReplay = { pageIndex, paint };
      return;
    }
    this.wipe(ctx);
    if (!box) return;
    this.toLayoutSpace(ctx);
    this.enterWetPage(ctx, box);
    paint(ctx);
    ctx.restore();
    this.wetReplay = { pageIndex, paint };
    this.saveWetInk(pageIndex, box, style, shade);
    this.setWetVisible(true);
  }

  /** Whether the wet layer's last frame matches this one's geometry, style and shade. */
  private matchesWetInk(
    pageIndex: number,
    box: PageBox,
    style: StrokeStyle,
    shade: InkShade,
  ): boolean {
    const w = this.wetInk;
    if (!w) return false;
    const { width, height } = this.wet.canvas;
    return (
      w.pageIndex === pageIndex &&
      w.deviceScale === this.deviceScale &&
      w.originX === this.originX &&
      w.scrollY === this.view.scrollY &&
      w.boxX === box.x &&
      w.boxY === box.y &&
      w.width === width &&
      w.height === height &&
      w.joined === (this.layout.joined === true) &&
      w.tool === style.tool &&
      w.color === style.color &&
      w.shade === shade &&
      w.alpha === this.highlighterAlpha
    );
  }

  private saveWetInk(pageIndex: number, box: PageBox, style: StrokeStyle, shade: InkShade): void {
    const { width, height } = this.wet.canvas;
    this.wetInk = {
      pageIndex,
      deviceScale: this.deviceScale,
      originX: this.originX,
      scrollY: this.view.scrollY,
      boxX: box.x,
      boxY: box.y,
      width,
      height,
      joined: this.layout.joined === true,
      tool: style.tool,
      color: style.color,
      shade,
      alpha: this.highlighterAlpha,
    };
  }

  /**
   * Bring the wet layer, which shows the last frame of the stroke being
   * written, up to `runs`: only `changed` (page px: the ink added since, and
   * the unsettled tip then and now) is cleared and painted again, with the
   * stretches of ink that reach into it. A frame of writing cleared and
   * repainted the whole pane before, however little of it had changed
   * (FineNotes#201). False when it cannot: the caller paints it all.
   */
  private repairWetRuns(
    box: PageBox,
    runs: readonly InkRun[],
    style: StrokeStyle,
    shade: InkShade,
    changed: RunBox,
  ): boolean {
    const ctx = this.wet.ctx;
    if (style.tool === "tape") return false;
    const k = this.deviceScale;
    if (!(k > 0)) return false;
    const { width, height } = this.wet.canvas;
    // Direct page-to-device transform (matches `toLayoutSpace` + `translate(box.x, box.y)`),
    // avoiding a redundant `setTransform` + `translate` + `getTransform` round-trip.
    const m = {
      a: k,
      b: 0,
      c: 0,
      d: k,
      e: this.originX * this.screen.dpr + box.x * k,
      f: (box.y - this.view.scrollY) * k,
    };
    // Two device px more a side: the anti-aliased rim of the ink.
    const rim = 2 / k;
    const area: RunBox = {
      minX: changed.minX - rim,
      minY: changed.minY - rim,
      maxX: changed.maxX + rim,
      maxY: changed.maxY + rim,
    };
    const rect = boxPixelRect(area, m, width, height);
    // Nothing of it is on the layer: what the layer shows is still right.
    if (!rect) return true;
    // Most of the layer: clearing it whole costs no more.
    if (rect.w * rect.h > WET_REPAIR_SHARE * width * height) return false;
    // Whole px were cleared, so ink a px past the box is painted again too.
    const reach: RunBox = {
      minX: area.minX - rim,
      minY: area.minY - rim,
      maxX: area.maxX + rim,
      maxY: area.maxY + rim,
    };
    if (style.tool !== "highlighter") {
      // Plain pen: stroke matching stretches directly onto `ctx`, skipping per-frame `Path2D` allocations.
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(rect.x, rect.y, rect.w, rect.h);
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.w, rect.h);
      ctx.clip();
      this.toLayoutSpace(ctx);
      this.enterWetPage(ctx, box);
      const color = shade === "night" ? nightColor(style.color) : style.color;
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let r = 0; r < runs.length; r++) {
        const run = runs[r];
        const stretches = stretchesWithin(run, reach);
        if (stretches.length === 0) continue;
        strokeStretchesDirect(ctx, run, stretches);
      }
      ctx.restore();
      ctx.restore();
      return true;
    }
    if (typeof Path2D === "undefined") return false;
    const kept: InkRun[] = [];
    const paths: Path2D[] = [];
    for (const run of runs) {
      const stretches = stretchesWithin(run, reach);
      if (stretches.length === 0) continue;
      kept.push(run);
      paths.push(pathOfStretches(run, stretches));
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(rect.x, rect.y, rect.w, rect.h);
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    this.toLayoutSpace(ctx);
    this.enterWetPage(ctx, box);
    const limit = scratchLimit;
    scratchLimit = rect;
    try {
      paintStroke(ctx, { runs: kept, paths }, style, this.highlighterAlpha, shade);
    } finally {
      scratchLimit = limit;
    }
    ctx.restore();
    ctx.restore();
    return true;
  }

  /** Nothing is in flight any more: empty the wet layer and hide it. */
  clearWet(): void {
    this.wipe(this.wet.ctx);
    this.setWetVisible(false);
  }
}

/**
 * How far a stored stroke's ink can reach past its centreline, page px, at
 * most: its nib (pressure draws it at up to 0.8 of that), times the most the
 * Pencil's tilt widened it.
 */
export function inkReach(stroke: Pick<Stroke, "size" | "tilt" | "shape">): number {
  return stroke.shape === undefined ? stroke.size * widestTiltFactor(stroke.tilt) : stroke.size;
}

/**
 * Paint a stroke's runs in its colour, in whatever space `ctx` is in; a
 * highlighter translucent, multiplied into light paper and screened onto dark
 * paper, a night page's or a dark template's (`InkShade`). A highlighter keeps one width, so it is always one
 * run: its overlaps are never painted twice.
 */
function paintStroke(
  ctx: CanvasRenderingContext2D,
  ink: { runs: readonly InkRun[]; paths?: readonly Path2D[] },
  style: { color: string; tool: Tool; size?: number },
  highlighterAlpha: number,
  shade: InkShade = "day",
  decor: ShapeDecor | null = null,
  pts?: readonly number[],
  revealed = false,
): void {
  const night = shade === "night";
  // A cover tape is a strip laid over the page, not a line of ink.
  if (style.tool === "tape") {
    if (pts) paintTape(ctx, pts, style.size ?? 0, style.color, { revealed, night });
    return;
  }
  const highlighter = style.tool === "highlighter";
  ctx.save();
  if (highlighter) {
    // Times whatever the caller set: a faded stroke's alpha (replay).
    ctx.globalAlpha *= highlighterAlpha;
    // Multiplied into light paper; on dark paper that would leave it near
    // black, so it is screened on, by night or on a dark template alike.
    ctx.globalCompositeOperation =
      shade === "day" ? DAY_HIGHLIGHTER_BLEND : NIGHT_HIGHLIGHTER_BLEND;
  }
  // Ink colour is absolute (contracts/design-brief.md): a stored colour is
  // never changed, and never remapped to suit the app theme — that is how a
  // note written on one device stays legible on another. Only a night page
  // (dark pages, the view setting) *shows* it through `./night`'s mapping.
  if (highlighter && shade !== "day") ctx.fillStyle = nightHighlighter(style.color);
  else ctx.fillStyle = night ? nightColor(style.color) : style.color;
  if (decor && pts && ink.runs.length > 0) paintShape(ctx, pts, ink.runs[0].width, decor, night);
  else if (highlighter) paintOnce(ctx, ink.runs, ink.paths);
  else paintInk(ctx, ink.runs, ink.paths);
  ctx.restore();
}

/** The canvas {@link paintOnce} draws into; grown as needed, never shrunk. */
let onceCanvas: HTMLCanvasElement | null = null;

/**
 * The device px of the canvas being repaired, while one is (a tile's or a
 * preview's stale area): nothing is drawn outside them, so {@link paintOnce}
 * lays out its scratch over them alone. A highlight crossing a tile was
 * drawn into a scratch the size of the tile on every eraser dab near it.
 */
let scratchLimit: PixelRect | null = null;

/**
 * Paint translucent ink so no part of it is laid down twice (FineNotes#85).
 * On the iPad, WebKit darkened a wide highlighter line in dots along its
 * length, though the line was one path stroked once and its points never
 * doubled back (the same strokes drew evenly on the desktop). So the ink is
 * drawn opaque into a scratch canvas, where any overlap is the same colour,
 * and laid down once with `ctx`'s alpha and blend. Where there is no
 * scratch canvas to be had (the tests' stand-in contexts) it is drawn as is.
 */
function paintOnce(
  ctx: CanvasRenderingContext2D,
  runs: readonly InkRun[],
  paths?: readonly Path2D[],
): void {
  if (!("getTransform" in ctx) || typeof createEl !== "function") {
    paintInk(ctx, runs, paths);
    return;
  }
  const m = ctx.getTransform();
  const ink = inkPixelRect(runs, m, ctx.canvas.width, ctx.canvas.height);
  const rect = ink && scratchLimit ? overlapOf(ink, scratchLimit) : ink;
  if (!rect) return;
  const canvas = (onceCanvas ??= createEl("canvas"));
  if (canvas.width < rect.w) canvas.width = rect.w;
  if (canvas.height < rect.h) canvas.height = rect.h;
  const once = canvas.getContext("2d");
  if (!once) {
    paintInk(ctx, runs, paths);
    return;
  }
  once.setTransform(1, 0, 0, 1, 0, 0);
  once.globalAlpha = 1;
  once.globalCompositeOperation = "source-over";
  once.clearRect(0, 0, rect.w, rect.h);
  once.setTransform(m.a, m.b, m.c, m.d, m.e - rect.x, m.f - rect.y);
  once.fillStyle = ctx.fillStyle;
  paintInk(once, runs, paths);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(canvas, 0, 0, rect.w, rect.h, rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

/** Outline operations as a `Path2D`. */
function pathFromOps(ops: readonly OutlineOp[]): Path2D {
  const path = new Path2D();
  for (const o of ops) {
    if (o.op === "M") path.moveTo(o.x, o.y);
    else if (o.op === "L") path.lineTo(o.x, o.y);
    else if (o.op === "A") path.arcTo(o.x1, o.y1, o.x2, o.y2, o.r);
    else path.closePath();
  }
  return path;
}

/**
 * Paint a styled shape in the context's current `fillStyle` (its ink
 * colour): the fill under the outline, then the outline, dashed or dotted
 * when it is, then its arrowheads, solid. `width` is the width plain ink of
 * this stroke is drawn at, so a styled shape is exactly as heavy.
 */
function paintShape(
  ctx: CanvasRenderingContext2D,
  pts: readonly number[],
  width: number,
  decor: ShapeDecor,
  night: boolean,
): void {
  const ink = ctx.fillStyle;
  const { outline, closed, heads } = shapeGeometry(pts, width, decor);
  const path = pathFromOps(outline);
  if (decor.fill && closed) {
    const { color, alpha } = splitFill(decor.fill);
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = night ? nightColor(color) : color;
    ctx.fill(path);
    ctx.restore();
    // The line panel's None: the fill alone.
    if (decor.noLine) return;
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (decor.dash) ctx.setLineDash(dashPattern(decor.dash, width));
  ctx.stroke(path);
  ctx.setLineDash([]);
  for (const head of heads) {
    const shape = new Path2D();
    head.points.forEach((p, i) => (i === 0 ? shape.moveTo(p.x, p.y) : shape.lineTo(p.x, p.y)));
    if (head.filled) {
      shape.closePath();
      ctx.fillStyle = ink;
      ctx.fill(shape);
    }
    ctx.stroke(shape);
  }
}

/** Trace one stroke from its points and paint it, in whatever space `ctx` is in. */
function fillStroke(
  ctx: CanvasRenderingContext2D,
  points: number[],
  style: StrokeStyle,
  highlighterAlpha: number,
  shade: InkShade = "day",
): void {
  const runs = inkRuns(points, penFor(style), style.shape === true, style.tilt);
  paintStroke(ctx, { runs }, style, highlighterAlpha, shade, style.decor ?? null, points);
}

export interface ThumbnailOptions {
  /** Paint only annotations on a transparent canvas, for PDF composition. */
  transparent?: boolean;
  usePressure: boolean;
  /**
   * A board's layers to leave out, as this device hides them (FineNotes#440);
   * absent paints every layer, as the Companion PDF does.
   */
  hiddenLayers?: ReadonlySet<string>;
  highlighterAlpha?: number;
  paper?: PaperTheme;
  /** Draws the page's placed images; without one they are left out. */
  images?: ImagePainter;
  /** The page's header and page number, when the notebook has them. */
  furniture?: PageTexts;
  /**
   * Paint only this part of the page, page px (a board's drawing, a named
   * region): the canvas is its size and `cssWidth` its width. The paper is
   * drawn where it lies on the page, so the ruling stays on the ink's grid.
   */
  crop?: { x: number; y: number; width: number; height: number };
  /**
   * Paint only what lies under the page's ink (`"under"`: paper, pictures
   * behind the ink, tables, graphs, equations, connectors) or only what lies
   * over it (`"over"`: task boxes, pictures in front, text boxes, cover
   * tapes, on a transparent canvas): the PDF export draws the ink between
   * them in vectors (`export/vector-ink`). Absent paints everything.
   */
  parts?: "under" | "over";
  /**
   * The rule weight, in place of the one that keeps a rule half a CSS pixel
   * wide: the arrange preview draws at page scale and shrinks the result.
   */
  ruleWeight?: number;
}

/** Whether `page` has anything {@link renderPageThumbnail} paints over its ink (`parts: "over"`). */
export function hasOverInk(page: Page): boolean {
  return (
    (page.tasks?.length ?? 0) > 0 ||
    page.images.some((image) => image.front === true) ||
    page.textBoxes.some((box) => !noteOfText(page, box)) ||
    page.strokes.some(isTape)
  );
}

/**
 * Paint one whole page — paper, backdrop, images, ink and text boxes, in the
 * order the page stacks them — into `ctx`, scaled so the page is `cssWidth`
 * CSS px wide. The page-sidebar thumbnails, the PDF export and the AI's page
 * render use this. It resizes the canvas itself, so the caller only picks a width.
 */
export function renderPageThumbnail(
  canvas: HTMLCanvasElement,
  page: Page,
  painter: BackdropPainter,
  cssWidth: number,
  dpr: number,
  options: ThumbnailOptions,
): void {
  const crop = options.crop;
  const { width, height } = crop ?? page.geometry;
  if (!(width > 0) || !(height > 0)) return;
  const k = (cssWidth / width) * dpr;
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const ox = crop?.x ?? 0;
  const oy = crop?.y ?? 0;
  const under = options.parts !== "over";
  const over = options.parts !== "under";
  const transparent = options.transparent === true || !under;

  const look = pageLook(page.backdrop, options.paper ?? LIGHT_PAPER);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!transparent) {
    ctx.fillStyle = look.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  // Each axis scaled to the rounded canvas, so the page fills it exactly: at
  // the unrounded scale the last row or column was only partly painted and
  // showed the base through — a light line along a cover's bottom edge.
  const sx = canvas.width / width;
  const sy = canvas.height / height;
  ctx.setTransform(sx, 0, 0, sy, -ox * sx, -oy * sy);
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, width, height);
  ctx.clip();
  // Only the cut's part of the paper is drawn: a board's is metres of it.
  const region = crop
    ? { minX: crop.x, minY: crop.y, maxX: crop.x + crop.width, maxY: crop.y + crop.height }
    : undefined;
  // A 1 page-px rule is about a tenth of a CSS pixel at thumbnail size and
  // would vanish; draw rules roughly half a CSS pixel wide instead.
  if (!transparent) {
    paintPagePaper(
      painter,
      ctx,
      page,
      options.ruleWeight ?? Math.max(1, (0.5 * width) / cssWidth),
      {
        deviceScale: k,
        paper: options.paper ?? LIGHT_PAPER,
        ...(region ? { region } : {}),
      },
    );
    if (options.furniture) paintFurniture(ctx, page.geometry, options.furniture, look.night);
  } else if (under && marginBackdrop(page)) {
    // Over a PDF drawn elsewhere (export): the margin's paper is not the PDF's, so it comes along.
    paintPagePaper(
      painter,
      ctx,
      page,
      options.ruleWeight ?? Math.max(1, (0.5 * width) / cssWidth),
      { deviceScale: k, paper: options.paper ?? LIGHT_PAPER },
      true,
    );
  }
  const alpha = options.highlighterAlpha ?? DEFAULT_HIGHLIGHTER_ALPHA;
  // A board's layers bottom first, each under-ink part then its ink; a page
  // without layers is one. With `parts` the ink is drawn elsewhere, so the
  // layers are one stack. What lies over the ink is the shown layers' all.
  const hidden = options.hiddenLayers ?? new Set<string>();
  const sheets = options.parts ? [withShownLayers(page, hidden)] : paintLayers(page, hidden);
  page = withShownLayers(page, hidden);
  // A sticky note is shown as the page is, so its ink, text and paper follow the page's look.
  const notes = noteIdsOf(page.images);
  const pictures = (sheet: Page, front: boolean): void => {
    for (const image of sheet.images) {
      if ((image.front === true) !== front) continue;
      const inkOnNote = image.sticky
        ? () => {
            for (const stroke of sheet.strokes) {
              if (stroke.onSticky !== image.id) continue;
              fillStroke(
                ctx,
                stroke.pts,
                styleOf(stroke, options.usePressure),
                alpha,
                look.night ? "night" : "day",
              );
            }
          }
        : undefined;
      drawPlacedImage(
        ctx,
        image,
        options.images ?? null,
        k,
        inkOnNote,
        noteTextOn(page, image),
        look.night,
      );
    }
  };
  const underInk = (sheet: Page): void => {
    pictures(sheet, false);
    // Tables lie under the ink, so handwriting in a cell shows over its lines.
    for (const table of sheet.tables ?? []) paintTable(ctx, table, look.night);
    // So do graphs: a note written over a curve shows over it.
    for (const graph of sheet.graphs ?? []) {
      paintGraph(ctx, graph, { level: k, night: look.night, paper: look.paper });
    }
    // And typed equations, over the graphs.
    for (const equation of sheet.equations ?? []) paintEquation(ctx, equation, look.night);
    // And the arrows joining shapes, routed against the whole page.
    paintConnectors(
      ctx,
      sheet === page ? page : { ...page, connectors: sheet.connectors },
      look.night,
    );
  };
  for (const sheet of sheets) {
    if (under) underInk(sheet);
    // The ink itself: neither part has it, the export draws it in vectors between them.
    if (!over || options.parts) continue;
    for (const stroke of sheet.strokes) {
      if (isNoteInk(stroke, notes) || isTape(stroke)) continue;
      fillStroke(ctx, stroke.pts, styleOf(stroke, options.usePressure), alpha, inkShade(look));
    }
  }
  if (!over) {
    ctx.restore();
    return;
  }
  // Handwriting made a checklist item has its box beside it, in its ink colour.
  for (const task of page.tasks ?? []) paintTaskBox(ctx, page, task, look.night);
  // A picture in front of the ink (a sticker on handwriting), under the text.
  pictures(page, true);

  // Over the ink, as on the page, where the text boxes are DOM above the ink
  // canvas: a filled shape is a ground the text sits on, and a filled box
  // covers the ink under it in an export just as it does on screen.
  // A note's text was drawn with its note.
  for (const box of page.textBoxes) {
    if (!noteOfText(page, box)) paintTextBox(ctx, box, look.night);
  }
  // Cover tapes over everything, typed text too, and always covered: what
  // was shown through in the view is never shown in an export or to the AI.
  paintTapes(ctx, page.strokes, look);
  ctx.restore();
}

/**
 * Paint a handwritten task's box in page space where the page shows it
 * (`taskBoxRect`): a rounded square in the colour of its first stroke,
 * ticked when done. Nothing when its ink is gone.
 */
export function paintTaskBox(
  ctx: CanvasRenderingContext2D,
  page: Page,
  task: InkTask,
  night = false,
): void {
  const bounds = inkBounds(page, task.strokes);
  if (!bounds) return;
  const { x, y, size } = taskBoxRect(bounds);
  const first = page.strokes.find((s) => s.id === task.strokes[0]);
  const color = first?.color ?? "#1f1f1f";
  ctx.save();
  ctx.strokeStyle = night ? nightColor(color) : color;
  ctx.lineWidth = Math.max(1.2, size / 11);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, size * 0.2);
  ctx.stroke();
  if (task.done === true) {
    ctx.beginPath();
    ctx.moveTo(x + size * 0.22, y + size * 0.52);
    ctx.lineTo(x + size * 0.42, y + size * 0.72);
    ctx.lineTo(x + size * 0.8, y + size * 0.28);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Paint one text box in page space: its fill and border, with the box's
 * corners, then its lines with the box's
 * font, alignment, line height and decorations. The line breaks come from
 * `text-layout.ts`, which follows the textarea's own rules, so a thumbnail
 * wraps where the page does. The font is a real family list from the model,
 * never `var(--…)`: canvas string properties do not resolve CSS variables.
 * On a night page (`night`) its colours are shown as `./night` maps them.
 * Exported for its tests.
 */
export function paintTextBox(
  ctx: CanvasRenderingContext2D,
  typed: TextBoxElement,
  night = false,
): void {
  // Links in the text show as their text, brackets hidden, as on the page.
  // A Markdown box is read by its own layout, which does both itself.
  const markdown = typed.markdown === true;
  const box = markdown
    ? { ...typed }
    : { ...typed, text: shownCase(displayText(typed.text), typed) };
  const border = normalizeBorder(box.border);
  if (!box.text && !box.fill && !border) return;
  ctx.save();
  // A turned box turns about its top-left corner, as the page's frame does.
  const turn = box.rotation;
  if (typeof turn === "number" && Number.isFinite(turn) && turn !== 0) {
    ctx.translate(box.x, box.y);
    ctx.rotate(turn);
    ctx.translate(-box.x, -box.y);
  }
  ctx.font = canvasFont(box, box.fontSize);
  const md = markdown ? layoutMarkdownOn(ctx, box) : null;
  const plain = md ? null : layoutTextBox(box, (text) => ctx.measureText(text).width);
  const height = md?.height ?? plain?.height ?? 0;
  ctx.font = canvasFont(box, box.fontSize);
  // The corners the page's frame has (its CSS `border-radius`).
  const radius = cornerRadiusOf(box.radius, box.w, height);
  if (box.fill) {
    ctx.fillStyle = shownColor(box.fill, night, true);
    if (radius > 0) {
      ctx.beginPath();
      traceBoxPath(ctx, box.x, box.y, box.w, height, radius);
      ctx.fill();
    } else ctx.fillRect(box.x, box.y, box.w, height);
  }
  if (border) {
    // Inside the edge, as the frame's inset shadow is: the line's centre
    // sits half its width in, on corners half its width tighter.
    const width = Math.min(border.width, box.w / 2, height / 2);
    const half = width / 2;
    ctx.strokeStyle = shownColor(border.color, night);
    ctx.lineWidth = width;
    ctx.beginPath();
    traceBoxPath(
      ctx,
      box.x + half,
      box.y + half,
      box.w - width,
      height - width,
      Math.max(0, radius - half),
    );
    ctx.stroke();
  }
  if (md && box.text) paintMarkdownText(ctx, box, md, night);
  if (plain && box.text) paintTextLines(ctx, box, plain, { x: box.x, y: box.y, w: box.w }, night);
  ctx.restore();
}

/**
 * Paint laid-out lines of text in `style`'s colour and decorations, clipped
 * to the box `clip` (as tall as the layout): a fixed-height box, or a table
 * cell, clips its overflow, as its textarea does. `ctx.font` must already be
 * the style's. The clip stays: the caller saves and restores round it.
 */
function paintTextLines(
  ctx: CanvasRenderingContext2D,
  style: TextStyle,
  layout: TextBoxLayout,
  clip: { x: number; y: number; w: number },
  night: boolean,
): void {
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.w, layout.height);
  ctx.clip();
  ctx.fillStyle = shownColor(style.color, night);
  ctx.textBaseline = "alphabetic";
  const metrics = ctx.measureText("Hg");
  // Older WebKit lacks the font-box metrics; fall back to typical proportions.
  const ascent = finiteOr(metrics.fontBoundingBoxAscent, style.fontSize * 0.8);
  const descent = finiteOr(metrics.fontBoundingBoxDescent, style.fontSize * 0.2);
  const baseline = baselineOffset(layout.lineBox, ascent, descent);
  const deco = decorationMetrics(style.fontSize);
  layout.lines.forEach((line, i) => {
    const y = layout.y + i * layout.lineBox + baseline;
    for (const run of line.runs) ctx.fillText(run.text, layout.x + run.x, y);
    if (line.runs.length === 0) return;
    const width = line.right - line.left;
    if (style.underline) {
      ctx.fillRect(layout.x + line.left, y + deco.underline, width, deco.thickness);
    }
    if (style.strike) ctx.fillRect(layout.x + line.left, y + deco.strike, width, deco.thickness);
  });
}

/**
 * How tall {@link paintTextBox} paints a text box: its stored height, or for
 * one that grows with its text, its lines wrapped at its width, measured
 * with `ctx`. For a board's drawing cut out for export, which must hold all
 * of a long box.
 */
export function paintedTextHeight(ctx: CanvasRenderingContext2D, typed: TextBoxElement): number {
  if (typed.h !== undefined) return typed.h;
  const markdown = typed.markdown === true;
  const box = markdown
    ? { ...typed }
    : { ...typed, text: shownCase(displayText(typed.text), typed) };
  ctx.save();
  ctx.font = canvasFont(box, box.fontSize);
  const { height } = markdown
    ? layoutMarkdownOn(ctx, box)
    : layoutTextBox(box, (text) => ctx.measureText(text).width);
  ctx.restore();
  return height;
}

/** Laid-out tables by object, kept while nothing their layout depends on changes. */
const tableLayouts = new WeakMap<TableElement, { key: string; layout: TableLayout }>();

/**
 * A table laid out with `ctx`'s text measuring (any context measures alike,
 * so one layout serves every tile), reused while its fingerprint holds.
 * Exported for the surface, which hit-tests and places the cell editor by it.
 */
export function tableLayoutOf(
  table: TableElement,
  ctx: Pick<CanvasRenderingContext2D, "font" | "measureText" | "save" | "restore">,
): TableLayout {
  const key = tableLayoutKey(table);
  const cached = tableLayouts.get(table);
  if (cached && cached.key === key) return cached.layout;
  ctx.save();
  const layout = layoutTable(table, (bold) => {
    const font = canvasFont({ ...cellStyle(table, 1), bold }, table.fontSize);
    return (text) => {
      if (ctx.font !== font) ctx.font = font;
      return ctx.measureText(text).width;
    };
  });
  ctx.restore();
  tableLayouts.set(table, { key, layout });
  return layout;
}

/**
 * Paint one table in page space: each cell's fill, its text (all but
 * `skip`, the cell being typed in, which its textarea shows), then the grid
 * over them in the table's colour, width and dash. The one function the
 * tiles, the page previews, the thumbnails, the PDF export and the lasso's
 * drag draft all paint a table with, so they agree. On a night page its
 * colours are shown as `./night` maps them.
 */
export function paintTable(
  ctx: CanvasRenderingContext2D,
  table: TableElement,
  night = false,
  skip: CellRef | null = null,
  laidOut?: TableLayout,
): void {
  const layout = laidOut ?? tableLayoutOf(table, ctx);
  ctx.save();
  layout.rowY.forEach((y, r) => {
    for (const { from, to, fills } of fillRuns(table, r)) {
      const x = layout.colX[from];
      const w = layout.colX[to] + layout.colW[to] - x;
      for (const fill of fills) {
        const { color, alpha } = splitFill(fill);
        ctx.save();
        ctx.globalAlpha *= alpha;
        ctx.fillStyle = shownColor(color, night, true);
        ctx.fillRect(x, y, w, layout.rowH[r]);
        ctx.restore();
      }
    }
  });
  layout.cells.forEach((row, r) => {
    row.forEach((cell, c) => {
      if (skip && skip.row === r && skip.col === c) return;
      if (cell.lines.every((line) => line.runs.length === 0)) return;
      const style = cellStyle(table, r, c);
      ctx.font = canvasFont(style, style.fontSize);
      const clip = { x: layout.colX[c], y: layout.rowY[r], w: layout.colW[c] };
      ctx.save();
      paintTextLines(ctx, style, cell, clip, night);
      ctx.restore();
    });
  });
  // The grid: inner lines first, the outline last over their ends.
  const width = Math.max(0.25, table.size);
  ctx.strokeStyle = shownColor(table.color, night);
  ctx.lineWidth = width;
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  if (table.dash) ctx.setLineDash(dashPattern(table.dash, width));
  const right = layout.x + layout.w;
  const bottom = layout.y + layout.h;
  ctx.beginPath();
  for (let c = 1; c < layout.colX.length; c++) {
    ctx.moveTo(layout.colX[c], layout.y);
    ctx.lineTo(layout.colX[c], bottom);
  }
  for (let r = 1; r < layout.rowY.length; r++) {
    ctx.moveTo(layout.x, layout.rowY[r]);
    ctx.lineTo(right, layout.rowY[r]);
  }
  ctx.rect(layout.x, layout.y, layout.w, layout.h);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** `b` grown by `pad` on every side. */
/** The px two rectangles share, or null when they share none. */
function overlapOf(a: PixelRect, b: PixelRect): PixelRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/** Whole px covering a fractional device rectangle, and one more all round (its soft edge). */
function outwardRect(x: number, y: number, w: number, h: number): PixelRect {
  const x0 = Math.floor(x) - 1;
  const y0 = Math.floor(y) - 1;
  return { x: x0, y: y0, w: Math.ceil(x + w) + 1 - x0, h: Math.ceil(y + h) + 1 - y0 };
}

function padBounds(b: Bounds, pad: number): Bounds {
  return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
}

/** `window` cut to the page, or null when nothing of it is on the page. */
function clampToPage(window: Bounds | null, box: PageBox): Bounds | null {
  if (!window) return null;
  const out: Bounds = {
    minX: Math.max(0, window.minX),
    minY: Math.max(0, window.minY),
    maxX: Math.min(box.width, window.maxX),
    maxY: Math.min(box.height, window.maxY),
  };
  return out.maxX > out.minX && out.maxY > out.minY ? out : null;
}
