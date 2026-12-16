/**
 * Renders a {@link LaserFrame} onto the laser overlay canvas: a half-resolution
 * neon glow behind a full-Retina white core traced through FineNotes' own
 * `inkRuns` / `traceRun` engine so pen-inherited lasers keep their pressure,
 * Pencil tilt, flat calligraphy nib, and chisel tip. Sustain mode batches all
 * glows into two Gaussian blur passes and fades via GPU CSS `opacity`;
 * continuous-fade mode batches disjoint sub-segment buckets clipped to the
 * active trail's dirty rect.
 */

import { type InkRun, inkRuns, radiusAt, traceRun } from "../ink/freehand";
import { TILT_MAX_FACTOR } from "../ink/tilt";
import {
  LASER_GLOW_PX,
  LASER_WIDTH_PX,
  type LaserFrame,
  type LaserPoint,
  type LaserStroke,
  continuousFade,
  splitContinuousBuckets,
} from "./laser-trail";

export interface LaserPaintOptions {
  color: string;
  ratio: number;
  scale: number;
  offsetX: number;
  scrollY: number;
  cssW: number;
  cssH: number;
  /** The white core's width, CSS px; the glow grows with it. Default {@link LASER_WIDTH_PX} (a saved laser's own, FineNotes#374). */
  width?: number;
}

/** Offscreen half-resolution scale for the neon glow (1/16th Retina pixels). */
const GLOW_SCALE = 0.5;
/** Number of fade buckets for continuous-fade (non-sustain) mode. */
const FADE_BUCKETS = 16;

interface CssRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PreparedStroke {
  stroke: LaserStroke;
  runs: readonly InkRun[] | null;
}

interface CachedRuns {
  flat: readonly number[];
  tilts: readonly number[] | undefined;
  runs: readonly InkRun[];
}

/** Stateful painter holding one reusable half-res offscreen glow canvas and run cache. */
export class LaserPainter {
  private glowCanvas: HTMLCanvasElement | null = null;
  /** The core width of the frame being painted, CSS px. */
  private core = LASER_WIDTH_PX;
  private glowDoc: Document | null = null;
  private lastPaintKey = "";
  private lastDirty: CssRect | null = null;
  private readonly runCache = new WeakMap<LaserStroke, CachedRuns>();

  /** Drops cached frame key and releases the offscreen glow canvas (WebKit keeps non-zero backing stores). */
  reset(): void {
    this.lastPaintKey = "";
    this.lastDirty = null;
    if (this.glowCanvas) this.glowCanvas.width = this.glowCanvas.height = 0;
    this.glowCanvas = null;
    this.glowDoc = null;
  }

  /** Clears the overlay canvas pixels, inline opacity, and internal painter caches. */
  clear(canvas: HTMLCanvasElement): void {
    this.reset();
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    canvas.setCssStyles({ opacity: "" });
  }

  paint(ctx: CanvasRenderingContext2D, frame: LaserFrame, opts: LaserPaintOptions): void {
    this.core = opts.width ?? LASER_WIDTH_PX;
    const { strokes, alpha, tip, sustain } = frame;
    if (!(alpha > 0) || strokes.length === 0) {
      if (this.lastPaintKey !== "" || this.lastDirty !== null) {
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        this.lastPaintKey = "";
        this.lastDirty = null;
      }
      return;
    }

    if (sustain) {
      const key = `${frame.version}|${opts.color}|${opts.ratio}|${opts.scale}|${opts.offsetX}|${opts.scrollY}|${opts.cssW}|${opts.cssH}|${this.core}`;
      if (key === this.lastPaintKey) return;
      this.lastPaintKey = key;
      this.lastDirty = null;
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      const glow = this.ensureGlowCanvas(ctx.canvas, opts.cssW, opts.cssH);
      const gctx = glow?.getContext("2d") ?? null;
      const prepared = strokes.map((stroke) => ({ stroke, runs: this.runsOf(stroke) }));
      this.paintUnified(ctx, gctx, glow, prepared, tip, opts);
      return;
    }

    const fromSustain = this.lastPaintKey !== "";
    this.lastPaintKey = "";
    const glow = this.ensureGlowCanvas(ctx.canvas, opts.cssW, opts.cssH);
    const gctx = glow?.getContext("2d") ?? null;
    this.paintContinuous(ctx, gctx, glow, strokes, tip, frame.now, fromSustain, opts);
  }

  private runsOf(stroke: LaserStroke): readonly InkRun[] | null {
    if (!stroke.pen || !stroke.flat || stroke.flat.length < 3) return null;
    const cached = this.runCache.get(stroke);
    if (cached && cached.flat === stroke.flat && cached.tilts === stroke.tilts) {
      return cached.runs;
    }
    const runs = inkRuns(stroke.flat, stroke.pen, false, stroke.tilts);
    this.runCache.set(stroke, { flat: stroke.flat, tilts: stroke.tilts, runs });
    return runs;
  }

  /**
   * Sustain mode: ALL glows painted in one batched path at a consistent halo
   * size on the half-res canvas, then ALL crisp Retina white cores at full
   * opacity (1.0) on top.
   */
  private paintUnified(
    ctx: CanvasRenderingContext2D,
    gctx: CanvasRenderingContext2D | null,
    glow: HTMLCanvasElement | null,
    prepared: readonly PreparedStroke[],
    tip: LaserFrame["tip"],
    opts: LaserPaintOptions,
  ): void {
    const { color, ratio, scale, offsetX, scrollY } = opts;

    if (gctx && glow) {
      gctx.clearRect(0, 0, glow.width, glow.height);
      gctx.save();
      gctx.lineCap = "round";
      gctx.lineJoin = "round";
      gctx.strokeStyle = color;
      gctx.fillStyle = color;
      gctx.shadowColor = color;
      const gx = (x: number): number => (x * scale + offsetX) * GLOW_SCALE;
      const gy = (y: number): number => (y - scrollY) * scale * GLOW_SCALE;

      const byHalo = new Map<number, LaserPoint[][]>();
      for (const { stroke } of prepared) {
        const haloW =
          Math.round(consistentHaloWidthPx(stroke, scale, this.core) * GLOW_SCALE * 2) / 2;
        let list = byHalo.get(haloW);
        if (!list) {
          list = [];
          byHalo.set(haloW, list);
        }
        list.push(stroke.points);
      }

      for (const [blurPx, minExtraPx, ratioExtra, passAlpha] of [
        [(LASER_GLOW_PX * this.core) / LASER_WIDTH_PX, 5.5, 0.28, 0.72],
        [5.5, 3.2, 0.16, 0.92],
      ] as const) {
        gctx.globalAlpha = passAlpha;
        gctx.shadowBlur = blurPx * GLOW_SCALE;
        for (const [haloW, runs] of byHalo) {
          const extra = Math.max(minExtraPx * GLOW_SCALE, haloW * ratioExtra);
          gctx.lineWidth = Math.max(1, haloW + extra);
          strokeSmoothBatch(gctx, runs, gx, gy);
        }
        if (tip) {
          this.drawTip(
            gctx,
            tip,
            scale * GLOW_SCALE,
            GLOW_SCALE,
            minExtraPx * 0.5 * GLOW_SCALE,
            gx,
            gy,
          );
        }
      }
      gctx.restore();
      blitGlow(ctx, glow);
    }

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = "#ffffff";
    const sx = (x: number): number => (x * scale + offsetX) * ratio;
    const sy = (y: number): number => (y - scrollY) * scale * ratio;
    for (const item of prepared) {
      this.drawCore(ctx, item, scale * ratio, ratio, sx, sy);
    }
    if (tip) this.drawTip(ctx, tip, scale * ratio, ratio, 0, sx, sy);
    ctx.restore();
  }

  /**
   * Continuous-fade mode (sustain OFF): splits each stroke once into disjoint
   * sub-segment fade buckets, batches glow paths per fade level inside the
   * dirty rect with one single blit to `ctx`, then paints crisp white cores
   * via `inkRuns` / `traceRun` (preserving pressure, tilt, nib, and chisel).
   * A held live tip stays at full opacity until lifted; lifted taps fade out.
   */
  private paintContinuous(
    ctx: CanvasRenderingContext2D,
    gctx: CanvasRenderingContext2D | null,
    glow: HTMLCanvasElement | null,
    strokes: readonly LaserStroke[],
    tip: LaserFrame["tip"],
    nowMs: number,
    fullClear: boolean,
    opts: LaserPaintOptions,
  ): void {
    const { color, ratio, scale, offsetX, scrollY, cssW, cssH } = opts;
    const coreScale = this.core / LASER_WIDTH_PX;
    let maxHaloCss = this.core;
    for (const stroke of strokes) {
      const tiltScale = stroke.tilts ? TILT_MAX_FACTOR : 1;
      maxHaloCss = Math.max(
        maxHaloCss,
        consistentHaloWidthPx(stroke, scale, this.core) * tiltScale,
      );
    }
    const padCss = Math.ceil(maxHaloCss + 18 * coreScale + 8);
    const dirty = trailBoundsCss(strokes, tip, scale, offsetX, scrollY, padCss, cssW, cssH);
    const clear = fullClear ? null : unionRect(dirty, this.lastDirty);
    if (clear) {
      const cx = Math.floor(clear.x * ratio);
      const cy = Math.floor(clear.y * ratio);
      const cw = Math.min(ctx.canvas.width - cx, Math.ceil((clear.x + clear.w) * ratio) - cx);
      const ch = Math.min(ctx.canvas.height - cy, Math.ceil((clear.y + clear.h) * ratio) - cy);
      if (cw > 0 && ch > 0) ctx.clearRect(cx, cy, cw, ch);
    } else {
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    this.lastDirty = dirty;
    if (!dirty) return;

    // Collect disjoint bucketed runs (`O(N)` total points) and fading single-point taps.
    const buckets = new Map<
      number,
      { alpha: number; items: Array<{ stroke: LaserStroke; pts: LaserPoint[] }> }
    >();
    const fadingDots: Array<{ point: LaserPoint; pen: LaserStroke["pen"]; alpha: number }> = [];

    for (let s = 0; s < strokes.length; s++) {
      const stroke = strokes[s];
      const pts = stroke.points;
      const isLiveStroke = tip !== null && s === strokes.length - 1;
      if (pts.length === 1) {
        if (!isLiveStroke) {
          const a = continuousFade(nowMs - pts[0].t);
          if (a > 0) fadingDots.push({ point: pts[0], pen: stroke.pen, alpha: a });
        }
        continue;
      }
      if (pts.length < 2) continue;
      for (const run of splitContinuousBuckets(pts, nowMs, FADE_BUCKETS)) {
        // Key by bucket step (distinguishing the full-1.0 head from fading step `FADE_BUCKETS`,
        // and low-alpha tails below `1/FADE_BUCKETS` by step 0) so dense strokes stay <= 17 buckets.
        const key =
          run.alpha >= 1 - 1e-6 ? FADE_BUCKETS + 1 : run.alpha < 1 / FADE_BUCKETS ? 0 : run.step;
        let entry = buckets.get(key);
        if (!entry) {
          entry = { alpha: run.alpha, items: [] };
          buckets.set(key, entry);
        } else if (key === 0 && run.alpha > entry.alpha) {
          entry.alpha = run.alpha;
        }
        entry.items.push({ stroke, pts: run.pts });
      }
      // Round the head of lifted strokes so lifting the pen never snaps the tip to a flat stump.
      if (!isLiveStroke) {
        const head = pts[pts.length - 1];
        const headAlpha = continuousFade(nowMs - head.t);
        if (headAlpha > 0) fadingDots.push({ point: head, pen: stroke.pen, alpha: headAlpha });
      }
    }

    const ordered = [...buckets.values()].sort((a, b) => a.alpha - b.alpha);
    const glowRings = [
      [16, 0.16],
      [9, 0.34],
      [4, 0.78],
    ] as const;

    // 1. Batched half-res neon glow inside the dirty rect (one clear + one blit per frame).
    if (gctx && glow) {
      const mx0 = Math.max(0, Math.round(dirty.x * GLOW_SCALE));
      const my0 = Math.max(0, Math.round(dirty.y * GLOW_SCALE));
      const mx1 = Math.min(glow.width, Math.round((dirty.x + dirty.w) * GLOW_SCALE));
      const my1 = Math.min(glow.height, Math.round((dirty.y + dirty.h) * GLOW_SCALE));
      const mw = mx1 - mx0;
      const mh = my1 - my0;

      if (mw > 0 && mh > 0) {
        const gx = (x: number): number => (x * scale + offsetX) * GLOW_SCALE;
        const gy = (y: number): number => (y - scrollY) * scale * GLOW_SCALE;
        gctx.clearRect(mx0, my0, mw, mh);
        gctx.save();
        gctx.beginPath();
        gctx.rect(mx0, my0, mw, mh);
        gctx.clip();
        gctx.lineCap = "butt";
        gctx.lineJoin = "round";
        gctx.strokeStyle = color;
        gctx.fillStyle = color;

        for (const [extraPx, passStrength] of glowRings) {
          for (const { alpha, items } of ordered) {
            gctx.globalAlpha = alpha * passStrength;
            const byHalo = new Map<number, LaserPoint[][]>();
            for (const { stroke, pts } of items) {
              const haloW =
                Math.round(consistentHaloWidthPx(stroke, scale, this.core) * GLOW_SCALE * 2) / 2;
              let list = byHalo.get(haloW);
              if (!list) {
                list = [];
                byHalo.set(haloW, list);
              }
              list.push(pts);
            }
            for (const [haloW, runs] of byHalo) {
              gctx.lineWidth = Math.max(1, haloW + extraPx * coreScale * GLOW_SCALE);
              strokeSmoothBatch(gctx, runs, gx, gy);
            }
          }
          for (const dot of fadingDots) {
            gctx.globalAlpha = dot.alpha * passStrength;
            this.drawTip(
              gctx,
              dot,
              scale * GLOW_SCALE,
              GLOW_SCALE,
              extraPx * 0.5 * coreScale * GLOW_SCALE,
              gx,
              gy,
            );
          }
          if (tip) {
            gctx.globalAlpha = passStrength;
            this.drawTip(
              gctx,
              tip,
              scale * GLOW_SCALE,
              GLOW_SCALE,
              extraPx * 0.5 * coreScale * GLOW_SCALE,
              gx,
              gy,
            );
          }
        }
        gctx.restore();

        const blitScale = ratio / GLOW_SCALE;
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = 1;
        ctx.drawImage(
          glow,
          mx0,
          my0,
          mw,
          mh,
          mx0 * blitScale,
          my0 * blitScale,
          mw * blitScale,
          mh * blitScale,
        );
        ctx.restore();
      }
    }

    // 2. Crisp Retina white core via `inkRuns`/`traceRun` (preserving pen pressure, tilt, nib, chisel).
    ctx.save();
    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = "#ffffff";
    const sx = (x: number): number => (x * scale + offsetX) * ratio;
    const sy = (y: number): number => (y - scrollY) * scale * ratio;

    for (const { alpha, items } of ordered) {
      ctx.globalAlpha = alpha;
      for (const { stroke, pts } of items) {
        const item = this.sliceForPts(stroke, pts);
        this.drawCore(ctx, item, scale * ratio, ratio, sx, sy);
      }
    }
    for (const dot of fadingDots) {
      ctx.globalAlpha = dot.alpha;
      this.drawTip(ctx, dot, scale * ratio, ratio, 0, sx, sy);
    }
    if (tip) {
      ctx.globalAlpha = 1;
      this.drawTip(ctx, tip, scale * ratio, ratio, 0, sx, sy);
    }
    ctx.restore();
  }

  private sliceForPts(stroke: LaserStroke, pts: LaserPoint[]): PreparedStroke {
    if (!stroke.pen) return { stroke: { ...stroke, points: pts }, runs: null };
    const flat: number[] = [];
    const hasTilt = stroke.tilts !== undefined;
    const tilts: number[] | undefined = hasTilt ? [] : undefined;
    for (const pt of pts) {
      flat.push(pt.x, pt.y, pt.p ?? 0.5);
      if (tilts) tilts.push(pt.a ?? Number.NaN);
    }
    return {
      stroke: { ...stroke, points: pts, flat, tilts },
      runs: inkRuns(flat, stroke.pen, false, tilts),
    };
  }

  private drawCore(
    ctx: CanvasRenderingContext2D,
    item: PreparedStroke,
    pxPerLayout: number,
    targetRatio: number,
    sx: (x: number) => number,
    sy: (y: number) => number,
  ): void {
    const { stroke, runs } = item;
    if (runs && runs.length > 0) {
      for (const run of runs) {
        this.drawInkRun(ctx, run, pxPerLayout, sx, sy);
      }
      return;
    }
    const w = stroke.pen ? Math.max(0.5, stroke.pen.size * pxPerLayout) : this.core * targetRatio;
    ctx.lineWidth = Math.max(0.5, w);
    strokeSmoothBatch(ctx, [stroke.points], sx, sy);
  }

  private drawInkRun(
    ctx: CanvasRenderingContext2D,
    run: InkRun,
    pxPerLayout: number,
    sx: (x: number) => number,
    sy: (y: number) => number,
  ): void {
    const scaledPts = new Array<number>(run.pts.length);
    for (let i = 0; i + 1 < run.pts.length; i += 2) {
      scaledPts[i] = sx(run.pts[i]);
      scaledPts[i + 1] = sy(run.pts[i + 1]);
    }
    const scaledRun: InkRun = {
      ...run,
      width: run.width * pxPerLayout,
      pts: scaledPts,
    };
    ctx.beginPath();
    traceRun(ctx, scaledRun);
    if (scaledRun.chisel) {
      ctx.fill();
    } else {
      ctx.lineWidth = Math.max(0.5, scaledRun.width);
      ctx.stroke();
    }
  }

  private drawTip(
    ctx: CanvasRenderingContext2D,
    tip: NonNullable<LaserFrame["tip"]>,
    pxPerLayout: number,
    targetRatio: number,
    extraRadiusPx: number,
    sx: (x: number) => number,
    sy: (y: number) => number,
  ): void {
    const r = tip.pen
      ? radiusAt(tip.point.p ?? 0.5, tip.pen) * pxPerLayout + extraRadiusPx
      : this.core * 0.5 * targetRatio + extraRadiusPx;
    ctx.beginPath();
    ctx.arc(sx(tip.point.x), sy(tip.point.y), Math.max(0.5, r), 0, Math.PI * 2);
    ctx.fill();
  }

  private ensureGlowCanvas(
    main: HTMLCanvasElement,
    cssW: number,
    cssH: number,
  ): HTMLCanvasElement | null {
    const w = Math.max(1, Math.round(cssW * GLOW_SCALE));
    const h = Math.max(1, Math.round(cssH * GLOW_SCALE));
    const doc = main.ownerDocument;
    if (!doc) return null;
    if (!this.glowCanvas || this.glowDoc !== doc) {
      if (this.glowCanvas) this.glowCanvas.width = this.glowCanvas.height = 0;
      const make = (doc as Document & { win?: { createEl?: typeof createEl } }).win?.createEl;
      this.glowCanvas =
        typeof make === "function"
          ? make("canvas")
          : typeof createEl === "function"
            ? createEl("canvas")
            : null;
      this.glowDoc = this.glowCanvas ? doc : null;
    }
    if (!this.glowCanvas) return null;
    if (this.glowCanvas.width !== w || this.glowCanvas.height !== h) {
      this.glowCanvas.width = w;
      this.glowCanvas.height = h;
    }
    return this.glowCanvas;
  }
}

function blitGlow(ctx: CanvasRenderingContext2D, glow: HTMLCanvasElement): void {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 1;
  ctx.drawImage(glow, 0, 0, glow.width, glow.height, 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

/**
 * Tight bounding box of active strokes and tip in CSS px, aligned to `1 / GLOW_SCALE`
 * (2 CSS px) so half-res glow crops and full-Retina clears match edge-for-edge.
 */
function trailBoundsCss(
  strokes: readonly LaserStroke[],
  tip: LaserFrame["tip"],
  scale: number,
  offsetX: number,
  scrollY: number,
  padCss: number,
  cssW: number,
  cssH: number,
): CssRect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    for (const pt of stroke.points) {
      const x = pt.x * scale + offsetX;
      const y = (pt.y - scrollY) * scale;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (tip) {
    const x = tip.point.x * scale + offsetX;
    const y = (tip.point.y - scrollY) * scale;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!(minX <= maxX)) return null;
  const align = 1 / GLOW_SCALE;
  const x0 = Math.max(0, Math.floor((minX - padCss) / align) * align);
  const y0 = Math.max(0, Math.floor((minY - padCss) / align) * align);
  const x1 = Math.min(cssW, Math.ceil((maxX + padCss) / align) * align);
  const y1 = Math.min(cssH, Math.ceil((maxY + padCss) / align) * align);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function unionRect(a: CssRect | null, b: CssRect | null): CssRect | null {
  if (!a) return b;
  if (!b) return a;
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Consistent halo width (CSS px) for a stroke: steady across nib angles and
 * pressure changes so the glow never flickers or slows down on iPad.
 */
function consistentHaloWidthPx(stroke: LaserStroke, scale: number, core: number): number {
  if (!stroke.pen) return core;
  const nominal = stroke.pen.thinning > 0 ? stroke.pen.size * 1.15 : stroke.pen.size;
  return Math.max(core, nominal * scale);
}

/** Batched smooth quadratic-Bezier stroke for one or more runs in a single draw call. */
function strokeSmoothBatch(
  ctx: CanvasRenderingContext2D,
  runs: readonly (readonly LaserPoint[])[],
  sx: (x: number) => number,
  sy: (y: number) => number,
): void {
  ctx.beginPath();
  for (const run of runs) {
    const first = run[0];
    if (!first) continue;
    const x0 = sx(first.x);
    const y0 = sy(first.y);
    if (run.length === 1) {
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + 0.01, y0);
    } else if (run.length === 2) {
      ctx.moveTo(x0, y0);
      ctx.lineTo(sx(run[1].x), sy(run[1].y));
    } else {
      ctx.moveTo(x0, y0);
      for (let i = 1; i < run.length - 1; i++) {
        const cx = sx(run[i].x);
        const cy = sy(run[i].y);
        const mx = (cx + sx(run[i + 1].x)) * 0.5;
        const my = (cy + sy(run[i + 1].y)) * 0.5;
        ctx.quadraticCurveTo(cx, cy, mx, my);
      }
      const last = run[run.length - 1];
      ctx.lineTo(sx(last.x), sy(last.y));
    }
  }
  ctx.stroke();
}
