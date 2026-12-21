/**
 * The view's `BackdropRenderer` (contracts/api.md §4): resolves a page's
 * `Backdrop` to pixels.
 *
 * It implements two interfaces on purpose:
 *
 * - `BackdropRenderer` — the asynchronous contract interface, for one-shot
 *   draws where waiting for a PDF raster is fine.
 * - `BackdropPainter` — the synchronous form the scroll path needs. A PDF page
 *   that is not yet rasterised paints as plain paper *now* and asks for a
 *   repaint when the bitmap lands, because blocking a scroll frame on I/O is
 *   exactly the iPad performance failure the contract warns about.
 */

import {
  type BackdropRenderer,
  LIGHT_PAPER,
  type PaperTheme,
  drawMissingSource,
  drawSynthetic,
  fillPaper,
  pageLook,
} from "../canvas/backdrop";
import { t } from "../i18n/translate";
import { NIGHT_PAPER, drawWithin, invertPdfArea } from "../canvas/night";
import type { BackdropPainter } from "../canvas/renderer";
import {
  type PdfRenderArea,
  boundsMeet,
  detailPdfArea,
  needsDetail,
  pageRasterScale,
  shownRegion,
  visiblePdfArea,
} from "../canvas/pdf-raster";
import { downsampleSteps, thumbnailPdfScale } from "../canvas/thumbnail-raster";
import type { Bounds, Backdrop, PageGeometry, PdfBackdrop, PdfFrame } from "../model/document";
import { turnMatrix, turnOf, turnedSize, unturnBounds } from "../model/page-turn";
import { coverPictureOf } from "../model/cover-picture";
import {
  type PdfBackdropCache,
  type PdfEntry,
  type PdfRasterRequest,
  type PdfShownArea,
  quantiseScale,
  releasePdfEntry,
} from "./pdf-backdrop";

/**
 * The share of the cache's soft budget the pages near the view may take
 * ahead of time: two or three A4 pages at their sharpest, a dozen zoomed out.
 */
const NEAR_SHARE = 0.6;

/**
 * A page of which less than this share shows (the neighbour beside the page
 * being read) is a side page. Once one, it stays one until more than
 * {@link SIDE_LEAVE} shows, so a pan across the line does not swap its raster.
 */
const SIDE_ENTER = 0.4;
const SIDE_LEAVE = 0.5;
/**
 * A side page's image is at most this sharp (device px per page px): its
 * A4-sized raster costs about as much as the page being read, three times
 * over with both neighbours showing. Once the view rests, the strip in view
 * is drawn sharp over it from the worker's tiles, as left at this it was
 * blurred for as long as one read there (FineNotes#388).
 */
const SIDE_SCALE = 1;
/** The share of the cache's hard budget all that is wanted may take with the strips in it. */
const STRIP_ROOM = 0.85;
/** Margin around the visible area for worker viewport detail patches (fits inside 32 MB keepDetail). */
const WORKER_DETAIL_MARGIN = 0.15;

/** The page px of the page that `region` shows. */
function shownArea(geometry: PageGeometry, region: Bounds): number {
  const w = Math.min(geometry.width, region.maxX) - Math.max(0, region.minX);
  const h = Math.min(geometry.height, region.maxY) - Math.max(0, region.minY);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Bytes of a whole-page raster of `geometry` at `scale`. */
function imageBytes(geometry: PageGeometry, scale: number): number {
  return geometry.width * scale * geometry.height * scale * 4;
}

/** Bytes the rasters of `requests` take. */
function requestBytes(requests: PdfRasterRequest[]): number {
  let bytes = 0;
  for (const { area, dprScale } of requests) {
    if (!area) continue;
    const { geometry, region } = area;
    bytes += region
      ? (region.maxX - region.minX) * (region.maxY - region.minY) * dprScale * dprScale * 4
      : imageBytes(geometry, dprScale);
  }
  return bytes;
}

/** The key of one PDF page in {@link VaultBackdropRenderer}'s sets and maps. */
function pageKey(backdrop: { path: string; page: number }): string {
  return `${backdrop.page}:${backdrop.path}`;
}

/** Draws a cover's picture over its design: `VaultImageCache.paintCover`. */
export interface CoverPicturePainter {
  paintCover(
    ctx: CanvasRenderingContext2D,
    path: string,
    w: number,
    h: number,
    deviceScale: number,
  ): boolean;
}

export class VaultBackdropRenderer implements BackdropRenderer, BackdropPainter {
  /**
   * Paper colours, where a paint names none (`target.paper`) and for
   * {@link draw}. Paper-white unless set.
   */
  theme: PaperTheme = LIGHT_PAPER;
  /**
   * Draws a cover's picture (`model/cover-picture.ts`) over its design.
   * Unset, a cover with a picture shows its design and colour.
   */
  pictures: CoverPicturePainter | null = null;

  /** `devicePixelRatio * viewScale`, quantised. Part of the PDF cache key. */
  private scale = 1;
  /** Scale set explicitly via {@link setDeviceScale} (e.g. sidebar thumbnail sharpness). */
  private configuredScale: number | null = null;
  /**
   * The ink tiles' level as of the last settled frame (`null` before the
   * first): page images are drawn at it exactly where they can be
   * (`pageRasterScale`), and detail at it where they cannot. A pinch keeps
   * it until the zoom settles, so no frame of one mints a raster.
   */
  private level: number | null = null;
  /** The pages that are side pages as of the last prepare ({@link SIDE_ENTER}). */
  private sides = new Set<string>();
  /** Side pages, and pages that were one since they came on screen: their strips' tiles are drawn. */
  private strips = new Set<string>();
  /** The one PDF page {@link prepareExact} drew for an export. */
  private exact: { path: string; page: number; entry: PdfEntry } | null = null;

  /**
   * @param pdf PDF raster cache, or `null` where there is no vault to read from
   *            (inline embeds, tests). A `pdf` backdrop then paints as a
   *            "missing source" page — never as nothing.
   */
  constructor(private readonly pdf: PdfBackdropCache | null) {}

  /**
   * Draw `backdrop` (a PDF page) from one raster at exactly `deviceScale`,
   * made now and kept until {@link releaseExact}: an image export's page,
   * sharper than the cache's whole-page rasters can be.
   */
  async prepareExact(
    backdrop: PdfBackdrop,
    geometry: PageGeometry,
    deviceScale: number,
  ): Promise<void> {
    this.releaseExact();
    if (!this.pdf) return;
    if (backdrop.annotations === false) this.pdf.skipAnnotations(backdrop.path);
    const entry = await this.pdf.renderExact(
      backdrop.path,
      backdrop.page,
      sourceOf(backdrop, geometry).geometry,
      deviceScale,
    );
    this.exact = { path: backdrop.path, page: backdrop.page, entry };
  }

  /** Free the raster {@link prepareExact} made. */
  releaseExact(): void {
    if (this.exact) releasePdfEntry(this.exact.entry);
    this.exact = null;
  }

  /** The view's screen, `width` x `height` device px: the PDF cache sizes its budget to it. */
  setScreen(width: number, height: number): void {
    this.pdf?.setScreen(width, height);
  }

  /** Tell the renderer what resolution PDF pages should be rasterised at. */
  setDeviceScale(deviceScale: number): void {
    this.scale = quantiseScale(deviceScale);
    this.configuredScale = this.scale;
  }

  /** Whether `backdrop` at `geometry` already has a ready raster cached for immediate painting. */
  isCached(
    backdrop: Backdrop,
    geometry: PageGeometry,
    targetScale?: number,
    paper?: PaperTheme,
  ): boolean {
    if (backdrop.kind !== "pdf" || !this.pdf) return true;
    const at = sourceOf(backdrop, geometry);
    const scale =
      this.level !== null
        ? pageRasterScale(at.geometry, this.level)
        : thumbnailPdfScale(this.configuredScale, targetScale, quantiseScale);
    const area = areaFor(at.backdrop, at.geometry);
    const night = pageLook(at.backdrop, paper ?? this.theme).night;
    const hit = night
      ? this.pdf.peek(at.backdrop.path, at.backdrop.page, scale, area, true)
      : this.pdf.peek(at.backdrop.path, at.backdrop.page, scale, area);
    if (hit) return true;
    const nearest =
      this.level === null
        ? night
          ? this.pdf.peekNearest(at.backdrop.path, at.backdrop.page, scale, area, true, true)
          : this.pdf.peekNearest(at.backdrop.path, at.backdrop.page, scale, area, true)
        : null;
    if (nearest) {
      return true;
    }
    return false;
  }

  /**
   * What PDF work to ask for, once per screen paint (never per ink tile), in
   * the order it is wanted:
   *
   * 1. the page images of the pages on screen;
   * 2. the page image of the next page a scroll shows (`near`, first);
   * 3. detail on screen, for the pages that need it (`needsDetail`: their
   *    page image cannot be as sharp as the tiles);
   * 4. the other near pages' images, up to {@link NEAR_SHARE} of the cache;
   * 5. detail just off screen.
   *
   * Detail with the PDF worker running (`usesWorker`) is the grid tiles on
   * screen, then one row or column ahead the way the view moves, nearest the
   * middle first — also while it moves, since rendering them costs this
   * thread nothing. Tiles already cached or in flight are not asked for
   * twice. Without the worker (pdf.js on this thread) no detail is asked
   * for while the view moves; once it rests, one patch of the view plus a
   * margin, unless a cached one already covers it. Page images are asked
   * for either way: a page coming on screen is drawn then anyway, and asked
   * for sooner it is drawn before it arrives.
   *
   * A page that came on screen before its image was asked for showed as
   * blank paper until pdf.js drew it, on every fast scroll (FineNotes#80);
   * tiles asked for before the page images made it worse.
   *
   * Mid-zoom (`transient`) nothing is asked for: the level is not settled.
   */
  prepare(
    visible: Array<{ backdrop: Backdrop; geometry: PageGeometry; region: Bounds }>,
    deviceScale: number,
    transient: boolean,
    moving = false,
    near: Array<{ backdrop: Backdrop; geometry: PageGeometry }> = [],
    paper?: PaperTheme,
  ): void {
    if (!transient || this.level === null) this.level = deviceScale;
    if (transient || !this.pdf) return;
    const theme = paper ?? this.theme;
    const tiles = this.pdf.usesWorker;
    const urgentPages: PdfRasterRequest[] = [];
    const upgradePages: PdfRasterRequest[] = [];
    const detail: PdfRasterRequest[] = [];
    const stripTiles: PdfRasterRequest[] = [];
    const shown: PdfShownArea[] = [];
    const sides = new Set<string>();
    const strips = new Set<string>();
    const left = new Map<
      string,
      {
        backdrop: Parameters<typeof areaFor>[0];
        whole: number;
        geometry: Parameters<typeof areaFor>[1];
      }
    >();
    // The page being read shows the most; only a page showing less than it,
    // and little of itself, is a side page. A lone page zoomed far in is not.
    const shows = (at: ReturnType<typeof sourceOf>, item: { region: Bounds }) =>
      shownArea(at.geometry, at.region ?? item.region);
    let most = 0;
    for (const item of visible) {
      if (item.backdrop.kind !== "pdf") continue;
      most = Math.max(most, shows(sourceOf(item.backdrop, item.geometry, item.region), item));
    }
    for (const item of visible) {
      if (item.backdrop.kind !== "pdf") continue;
      const at = sourceOf(item.backdrop, item.geometry, item.region);
      const { backdrop, geometry } = at;
      const region = at.region ?? item.region;
      const side = shows(at, item) < most && this.isSide(backdrop, geometry, region);
      if (side) sides.add(pageKey(backdrop));
      else if (this.sides.has(pageKey(backdrop))) {
        const whole = pageRasterScale(geometry, deviceScale);
        if (whole > SIDE_SCALE) left.set(pageKey(backdrop), { backdrop, whole, geometry });
      }
      if (side || this.strips.has(pageKey(backdrop))) strips.add(pageKey(backdrop));
      const night = pageLook(backdrop, theme).night;
      const image = this.pageImage(backdrop, geometry, deviceScale, side, night);
      // A page with no cached raster at all must render first so there is never
      // blank paper; a page that already has a stand-in can let zoomed-in detail
      // sharpen ahead of upgrading its blurry background image.
      const hasStandIn =
        typeof this.pdf.peekNearest === "function" &&
        (night
          ? this.pdf.peekNearest(image.path, image.page, image.dprScale, image.area, false, true)
          : this.pdf.peekNearest(image.path, image.page, image.dprScale, image.area)) !== null;
      (hasStandIn ? upgradePages : urgentPages).push(image);
      // Only the margin of a page is in view: no detail of its PDF is wanted.
      if (region.maxX <= region.minX || region.maxY <= region.minY) continue;
      // A side page shows only a strip: its reduced image while the view
      // moves, and a single crisp strip patch over it once it rests.
      if (side) {
        const strip = deviceScale > SIDE_SCALE && tiles ? shownRegion(geometry, region) : null;
        if (!strip) continue;
        const { path, page } = backdrop;
        shown.push({
          path,
          page,
          dprScale: deviceScale,
          geometry,
          region: strip,
          ...(night ? { night: true } : {}),
        });
        if (moving) continue;
        const framed = backdrop.frame ? [backdrop.frame] : [];
        if (
          night
            ? this.pdf.detailCovers(path, page, deviceScale, geometry, strip, backdrop.frame, true)
            : this.pdf.detailCovers(path, page, deviceScale, geometry, strip, ...framed)
        ) {
          continue;
        }
        const area = { ...areaFor(backdrop, geometry), region: strip };
        stripTiles.push({
          path,
          page,
          dprScale: deviceScale,
          area,
          ...(night ? { night: true } : {}),
        });
        continue;
      }
      const view = visiblePdfArea(geometry, region, deviceScale)?.region;
      if (!view) continue;
      // Never mint a new viewport detail patch while the view is moving: a
      // landing ~26 MB ImageBitmap mid-drag/fling invalidates every ink tile on
      // screen and drops frames (p95 65 ms -> 17 ms, over34 8 -> 0 on iPad).
      // Small moves stay sharp inside the 15% pan margin; larger moves sharpen
      // in one atomic pass as soon as the view rests.
      if (moving) continue;
      const { path, page } = backdrop;
      shown.push({
        path,
        page,
        dprScale: deviceScale,
        geometry,
        region: view,
        ...(night ? { night: true } : {}),
      });
      // Render the entire visible viewport in a single worker pass (with a small
      // pan margin) instead of 6-12 tiled operator-list replays: 5-10x faster
      // zoom sharpening with one atomic swap and less memory.
      const framed = backdrop.frame ? [backdrop.frame] : [];
      if (
        night
          ? this.pdf.detailCovers(path, page, deviceScale, geometry, view, backdrop.frame, true)
          : this.pdf.detailCovers(path, page, deviceScale, geometry, view, ...framed)
      ) {
        continue;
      }
      const margin = tiles ? WORKER_DETAIL_MARGIN : undefined;
      const area = detailPdfArea(geometry, region, deviceScale, backdrop.frame, margin);
      if (area)
        detail.push({ path, page, dprScale: deviceScale, area, ...(night ? { night: true } : {}) });
    }
    // No longer a side page anywhere in view: the tiles painted from its
    // reduced image are painted again from its own (FineNotes#468: the part
    // of a page that scrolled in first stayed soft for as long as one read
    // it). Decided per PDF page, after every item: a page beside its own
    // duplicate is still a side page, and asking for it would never settle.
    for (const [key, { backdrop, whole, geometry }] of left) {
      const { path, page } = backdrop;
      if (!sides.has(key)) {
        if (pageLook(backdrop, theme).night) {
          this.pdf.redrawFrom(path, page, whole, areaFor(backdrop, geometry), true);
        } else {
          this.pdf.redrawFrom(path, page, whole, areaFor(backdrop, geometry));
        }
      }
    }
    this.sides = sides;
    this.strips = strips;
    const pages = [...urgentPages, ...upgradePages];
    const coming = this.nearImages(near, deviceScale, theme);
    const rest = [...pages, ...coming, ...detail];
    // The strips only where they fit beside all of it: past the budget each
    // would push out another, and all would be drawn again every frame.
    if (requestBytes([...rest, ...stripTiles]) <= this.pdf.memoryBudget.hard * STRIP_ROOM)
      detail.push(...stripTiles);
    // Always sharpen visible detail ahead of blurry background page-image
    // upgrades and off-screen neighbours: at 1x zoom `detail` is empty so
    // scrolling keeps page images and the next page first, while zoomed in
    // the viewport sharpens in ~80 ms instead of waiting behind whole pages.
    const now = [...urgentPages, ...detail, ...upgradePages, ...coming.slice(0, 1)];
    this.pdf.setVisibleRegions([...now, ...coming.slice(1)], shown, now.length);
  }

  /** The request for a page's image at `level`: the key {@link paint} looks for. */
  private pageImage(
    backdrop: PdfBackdrop,
    geometry: PageGeometry,
    level: number,
    side = false,
    night = false,
  ): PdfRasterRequest {
    // Before it is drawn, so it is drawn as it will be painted.
    if (backdrop.annotations === false) this.pdf?.skipAnnotations(backdrop.path);
    const whole = pageRasterScale(geometry, level);
    return {
      path: backdrop.path,
      page: backdrop.page,
      dprScale: side ? Math.min(whole, SIDE_SCALE) : whole,
      area: areaFor(backdrop, geometry),
      ...(night ? { night: true } : {}),
    };
  }

  /** Whether the page, with `region` of it in view, is a side page (see {@link SIDE_ENTER}). */
  private isSide(backdrop: PdfBackdrop, geometry: PageGeometry, region: Bounds): boolean {
    const area = geometry.width * geometry.height;
    if (!(area > 0)) return false;
    const share = shownArea(geometry, region) / area;
    return share < (this.sides.has(pageKey(backdrop)) ? SIDE_LEAVE : SIDE_ENTER);
  }

  /** The images of the `near` PDF pages, in order, up to {@link NEAR_SHARE} of the cache. */
  private nearImages(
    near: Array<{ backdrop: Backdrop; geometry: PageGeometry }>,
    level: number,
    theme: PaperTheme,
  ): PdfRasterRequest[] {
    const room = (this.pdf?.memoryBudget.soft ?? 0) * NEAR_SHARE;
    const out: PdfRasterRequest[] = [];
    let bytes = 0;
    for (const item of near) {
      if (item.backdrop.kind !== "pdf") continue;
      const { backdrop, geometry } = sourceOf(item.backdrop, item.geometry);
      const cost = imageBytes(geometry, pageRasterScale(geometry, level));
      // Always the next one, however large.
      if (out.length > 0 && bytes + cost > room) break;
      bytes += cost;
      out.push(this.pageImage(backdrop, geometry, level, false, pageLook(backdrop, theme).night));
    }
    return out;
  }

  /**
   * Synchronous paint for the scroll path. Never blocks.
   *
   * With dark pages, PDF rasters and detail patches are cached under `:night`
   * after applying the HSL-lightness map in the PDF worker (WebGL, with a CPU
   * formula fallback when WebGL is unavailable), unless the theme keeps PDFs.
   * Light pages and exports read the untouched light rasters. Before a raster
   * arrives, the tile fills directly with night paper. `invertPdfArea` covers
   * un-inverted entries and missing-source labels.
   */
  paint(
    ctx: CanvasRenderingContext2D,
    backdrop: Backdrop,
    geometry: PageGeometry,
    weight = 1,
    target?: {
      deviceScale: number;
      region?: Bounds;
      paper?: PaperTheme;
      phase?: { x: number; y: number };
      detail?: boolean;
    },
  ): void {
    const theme = target?.paper ?? this.theme;
    if (backdrop.kind !== "pdf" && !backdrop.turn) {
      drawSynthetic(ctx, backdrop, geometry, theme, weight, target?.region, target?.phase);
      this.paintCoverPicture(ctx, backdrop, geometry, target?.deviceScale ?? this.scale);
      return;
    }
    if (backdrop.kind === "pdf" && backdrop.frame) {
      const at = inFrame(backdrop, geometry, target?.region);
      ctx.save();
      ctx.beginPath();
      ctx.rect(backdrop.frame.x, backdrop.frame.y, at.geometry.width, at.geometry.height);
      ctx.clip();
      ctx.translate(backdrop.frame.x, backdrop.frame.y);
      const { region: _region, ...rest } = target ?? { deviceScale: this.scale };
      this.paint(ctx, at.backdrop, at.geometry, weight, {
        ...rest,
        ...(at.region ? { region: at.region } : {}),
      });
      ctx.restore();
      return;
    }
    if (turnOf(backdrop) !== 0) {
      this.paintTurned(ctx, backdrop, geometry, weight, target);
      return;
    }
    if (backdrop.kind !== "pdf") return;
    // Inverted or kept, the page is painted as it is first.
    const invert = pageLook(backdrop, theme).night;
    const paper = theme.night ? LIGHT_PAPER : theme;
    if (!this.pdf) {
      drawMissingSource(ctx, geometry, paper, missingLabel(backdrop.path));
      if (invert) invertPdfArea(ctx, geometry.width, geometry.height, target?.region);
      return;
    }
    let drawn = false;
    // A raster's box is rounded up to whole px, so it can reach past the
    // page's right and bottom edge; the inversion stops at the edge, and the
    // overspill stayed light as a white line round a dark thumbnail.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, geometry.width, geometry.height);
    ctx.clip();
    if (backdrop.annotations === false) this.pdf.skipAnnotations(backdrop.path);
    const scale =
      this.level !== null
        ? this.sides.has(pageKey(backdrop))
          ? Math.min(pageRasterScale(geometry, this.level), SIDE_SCALE)
          : pageRasterScale(geometry, this.level)
        : thumbnailPdfScale(this.configuredScale, target?.deviceScale, quantiseScale);
    const area = areaFor(backdrop, geometry);
    const exact = this.exact;
    const entry =
      exact && exact.path === backdrop.path && exact.page === backdrop.page
        ? exact.entry
        : invert
          ? this.pdf.peek(backdrop.path, backdrop.page, scale, area, true)
          : this.pdf.peek(backdrop.path, backdrop.page, scale, area);
    // Only for a painter with no view of its own (thumbnails): the view's
    // painter asks for its exact level, which keeps detail tiles in step.
    const sharper =
      entry || this.level !== null
        ? null
        : invert
          ? this.pdf.peekNearest(backdrop.path, backdrop.page, scale, area, true, true)
          : this.pdf.peekNearest(backdrop.path, backdrop.page, scale, area, true);
    const base = entry ?? sharper;
    let needsInvert = false;
    const drawBase = (chosen: PdfEntry): void => {
      const preInverted = invert && chosen.ok && chosen.night === true;
      drawn = this.paintEntry(
        ctx,
        chosen,
        geometry,
        paper,
        backdrop.frame,
        target?.region,
        preInverted ? NIGHT_PAPER : undefined,
      );
      needsInvert = invert && drawn && !preInverted;
    };
    if (base) {
      drawBase(base);
    } else {
      // Not rasterised at this scale yet: the page at another scale if one is
      // cached (a zoom just changed it), else plain paper; repaint when the
      // bitmap arrives.
      const stand = invert
        ? this.pdf.peekNearest(backdrop.path, backdrop.page, scale, area, false, true)
        : this.pdf.peekNearest(backdrop.path, backdrop.page, scale, area);
      if (stand) drawBase(stand);
      else fillPaper(ctx, geometry, paper, invert ? NIGHT_PAPER : undefined);
      const isThumb = this.level === null;
      if (invert) this.pdf.request(backdrop.path, backdrop.page, scale, area, isThumb, true);
      else if (isThumb) this.pdf.request(backdrop.path, backdrop.page, scale, area, true);
      else this.pdf.request(backdrop.path, backdrop.page, scale, area);
    }
    // Previews/exports never pick up viewport detail. Where the page image
    // falls short, a tile draws every cached detail patch that meets it,
    // newest on top, even while the view moves; around them the page image
    // remains. A side page's strip is drawn the same way, and stays sharp as
    // it becomes the page read, until that page's own image arrives.
    const region = target?.region;
    const strip =
      this.strips.has(pageKey(backdrop)) && (!entry || this.sides.has(pageKey(backdrop)));
    if (
      region &&
      target?.detail !== false &&
      this.level !== null &&
      (strip || needsDetail(geometry, this.level))
    ) {
      const patches = invert
        ? this.pdf.detailPatches(
            backdrop.path,
            backdrop.page,
            this.level,
            geometry,
            backdrop.frame,
            !drawn || !needsInvert,
          )
        : this.pdf.detailPatches(
            backdrop.path,
            backdrop.page,
            this.level,
            geometry,
            ...(backdrop.frame ? [backdrop.frame] : []),
          );
      for (const patch of patches) {
        const { box, canvas } = patch;
        const bounds = { minX: box.x, minY: box.y, maxX: box.x + box.w, maxY: box.y + box.h };
        if (!canvas.width || !canvas.height || !boundsMeet(bounds, region)) continue;
        drawWithin(ctx, canvas, box, region);
        drawn = true;
      }
    }
    ctx.restore();
    if (needsInvert) invertPdfArea(ctx, geometry.width, geometry.height, target?.region);
  }

  /**
   * A rotated page (Rotate page): its paper or PDF page painted as it lies,
   * turned into the page. The PDF is asked for at its own size, so the
   * rasters it already had are the ones drawn.
   */
  private paintTurned(
    ctx: CanvasRenderingContext2D,
    backdrop: Backdrop,
    geometry: PageGeometry,
    weight: number,
    target?: Parameters<BackdropPainter["paint"]>[4],
  ): void {
    const turn = turnOf(backdrop);
    const source = turnedSize(geometry, turn);
    const { turn: _turn, ...plain } = backdrop;
    // A grid's phase runs on over joined pages, which a rotated page never is.
    const { region, phase: _phase, ...rest } = target ?? { deviceScale: this.scale };
    const local = region && unturnBounds(region, turn, source.width, source.height);
    ctx.save();
    ctx.transform(...turnMatrix(turn, source.width, source.height));
    this.paint(ctx, plain, source, weight, {
      ...rest,
      ...(local ? { region: local } : {}),
    });
    ctx.restore();
  }

  /** A cover's picture over its design, when it has one and a painter is set. */
  private paintCoverPicture(
    ctx: CanvasRenderingContext2D,
    backdrop: Backdrop,
    geometry: PageGeometry,
    deviceScale: number,
  ): void {
    const path = coverPictureOf(backdrop);
    if (path && this.pictures) {
      this.pictures.paintCover(ctx, path, geometry.width, geometry.height, deviceScale);
    }
  }

  /** For the diagnostic HUD: see {@link PdfBackdropCache.diagnostics}. */
  diagnostics(): string {
    return this.pdf?.diagnostics() ?? "pdf=-";
  }

  /** The contract's asynchronous form: waits for the raster. */
  async draw(
    ctx: CanvasRenderingContext2D,
    backdrop: Backdrop,
    geometry: PageGeometry,
  ): Promise<void> {
    if (backdrop.kind !== "pdf") {
      const turn = turnOf(backdrop);
      const source = turnedSize(geometry, turn);
      const { turn: _turn, ...plain } = backdrop;
      ctx.save();
      if (turn !== 0) ctx.transform(...turnMatrix(turn, source.width, source.height));
      drawSynthetic(ctx, plain, source, this.theme);
      this.paintCoverPicture(ctx, plain, source, this.scale);
      ctx.restore();
      return;
    }
    if (!this.pdf) {
      drawMissingSource(ctx, geometry, this.theme, missingLabel(backdrop.path));
      return;
    }
    if (backdrop.annotations === false) this.pdf.skipAnnotations(backdrop.path);
    const at = sourceOf(backdrop, geometry);
    const entry = await this.pdf.resolve(backdrop.path, backdrop.page, this.scale, {
      geometry: at.geometry,
    });
    const frame = backdrop.frame;
    ctx.save();
    if (frame) ctx.translate(frame.x, frame.y);
    if (at.turn !== 0) ctx.transform(...turnMatrix(at.turn, at.geometry.width, at.geometry.height));
    this.paintEntry(ctx, entry, at.geometry, this.theme);
    ctx.restore();
  }

  /** Paint a rasterised page on `paper`; whether any PDF pixels (or its label) went down. */
  private paintEntry(
    ctx: CanvasRenderingContext2D,
    entry: PdfEntry,
    geometry: PageGeometry,
    paper: PaperTheme,
    frame?: PdfFrame,
    region?: Bounds,
    paperColor?: string,
  ): boolean {
    if (!entry.ok) {
      // The page still exists and the ink is still drawn over it.
      drawMissingSource(ctx, geometry, paper, entry.reason);
      return true;
    }
    fillPaper(ctx, geometry, paper, paperColor);
    const { canvas } = entry;
    if (canvas.width === 0 || canvas.height === 0) return false;
    let box = entry.box;
    if (!box) {
      // Contain: a PDF page whose aspect differs from the notebook's page size is
      // centred rather than stretched — stretched slides read as a rendering bug.
      // A widened page (Add space) fits it into its frame instead of the whole page.
      const f = frame ?? { x: 0, y: 0, width: geometry.width, height: geometry.height };
      const k = Math.min(f.width / canvas.width, f.height / canvas.height);
      const w = canvas.width * k;
      const h = canvas.height * k;
      box = { x: f.x + (f.width - w) / 2, y: f.y + (f.height - h) / 2, w, h };
    }
    if (this.level === null) {
      this.paintThumbnailEntry(ctx, canvas, box, region);
    } else {
      drawWithin(ctx, canvas, box, region);
    }
    return true;
  }

  /**
   * Draw a thumbnail PDF raster via progressive halving steps when shrinking
   * >1.6x so WebKit's 2x2 bilinear filter preserves fine text clarity.
   */
  private paintThumbnailEntry(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement | ImageBitmap,
    box: { x: number; y: number; w: number; h: number },
    region?: Bounds,
  ): void {
    let source: CanvasImageSource = canvas;
    const scratch: HTMLCanvasElement[] = [];
    try {
      if (!region && typeof ctx.getTransform === "function" && typeof createEl === "function") {
        const m = ctx.getTransform();
        const dstW = Math.max(1, Math.round(box.w * Math.hypot(m.a, m.b)));
        const dstH = Math.max(1, Math.round(box.h * Math.hypot(m.c, m.d)));
        const steps = downsampleSteps(canvas.width, canvas.height, dstW, dstH);
        for (const step of steps) {
          const next = createEl("canvas");
          next.width = step.width;
          next.height = step.height;
          const nextCtx = next.getContext("2d");
          if (!nextCtx) {
            next.width = next.height = 0;
            break;
          }
          nextCtx.imageSmoothingEnabled = true;
          nextCtx.imageSmoothingQuality = "high";
          nextCtx.drawImage(source, 0, 0, step.width, step.height);
          scratch.push(next);
          source = next;
        }
      }
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      drawWithin(ctx, source, box, region);
      ctx.restore();
    } finally {
      for (const temp of scratch) {
        temp.width = 0;
        temp.height = 0;
      }
    }
  }
}

/** The render area of a PDF backdrop on a page: its frame goes with it. */
function areaFor(backdrop: PdfBackdrop, geometry: PageGeometry): PdfRenderArea {
  return backdrop.frame ? { geometry, frame: backdrop.frame } : { geometry };
}

/**
 * A PDF page on a page with a margin, as the page it was before the margin:
 * the frame's own size, no frame, and `region` moved into the frame. Its
 * rasters are then the ones that page had, so adding or resizing a margin
 * never renders the PDF again and the slide stays on screen while the
 * margin's width is dragged (it went blank at every step, Joost 2026-11-02).
 */
function inFrame(
  backdrop: PdfBackdrop,
  geometry: PageGeometry,
  region?: Bounds,
): { backdrop: PdfBackdrop; geometry: PageGeometry; region?: Bounds } {
  const frame = backdrop.frame;
  if (!frame) return { backdrop, geometry, ...(region ? { region } : {}) };
  const { frame: _frame, ...plain } = backdrop;
  const local = region && {
    minX: Math.max(0, region.minX - frame.x),
    minY: Math.max(0, region.minY - frame.y),
    maxX: Math.min(frame.width, region.maxX - frame.x),
    maxY: Math.min(frame.height, region.maxY - frame.y),
  };
  return {
    backdrop: plain,
    geometry: { ...geometry, width: frame.width, height: frame.height },
    ...(local ? { region: local } : {}),
  };
}

/**
 * A PDF page as its source lies: in its frame ({@link inFrame}), then turned
 * back if the page was rotated (Rotate page), with `region` taken along.
 * What the PDF cache is asked for, so a rotated page uses the rasters it
 * always had; {@link BackdropPainter.paint} draws them turned.
 */
function sourceOf(
  backdrop: PdfBackdrop,
  geometry: PageGeometry,
  region?: Bounds,
): { backdrop: PdfBackdrop; geometry: PageGeometry; region?: Bounds; turn: number } {
  const at = inFrame(backdrop, geometry, region);
  const turn = turnOf(at.backdrop);
  if (turn === 0) return { ...at, turn };
  const { turn: _turn, ...plain } = at.backdrop;
  const source = turnedSize(at.geometry, turn);
  return {
    backdrop: plain,
    geometry: source,
    ...(at.region ? { region: unturnBounds(at.region, turn, source.width, source.height) } : {}),
    turn,
  };
}

function missingLabel(path: string): string {
  return t("view.pdf.missingSource", { path });
}
