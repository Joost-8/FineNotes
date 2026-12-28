/**
 * Decoded pictures for placed images — the image counterpart of
 * `PdfBackdropCache`, and the `ImagePainter` the renderer draws them with.
 *
 * Painting is synchronous and never waits: a picture that is not decoded yet
 * paints a faint stand-in and is decoded in the background, and `onReady`
 * fires when it lands so the view can repaint the tiles it covers. A file
 * that is missing or will not decode paints a "missing image" placeholder —
 * the element itself is never dropped.
 *
 * The rules the ledger learned on the PDF cache hold here too:
 *
 * - **Quantised keys.** A picture is decoded at a power-of-two resolution
 *   (`decodeBucket`) that suits how large it is on screen, never at the
 *   continuous `size × devicePixelRatio × zoom` a pinch sweeps through, and
 *   never larger than its own pixels. A small SVG instead keeps its decoded
 *   vector source (bucket 0) and draws directly into each tile at every
 *   scale; a large or filtered one draws from buckets like any picture,
 *   because a vector source is redrawn whole for every tile it touches
 *   (`drawsSvgAsVector`). The same file placed twice shares its decodes:
 *   the key is the path.
 * - **Bounded.** A byte budget with LRU eviction. Evicting a decode never
 *   loses anything: the tiles it was drawn into keep their pixels, and a
 *   later tile simply decodes it again. The budget is soft over a hard cap:
 *   a decode drawn in the last moment is not evicted to make room, because
 *   with several large pictures sharing tiles, strict LRU could evict one to
 *   fit another, re-rasterise, evict the second to fit the first, and never
 *   settle — a decode loop no one could see on an iPad.
 * - **One at a time, mostly.** At most two decodes run at once — a 12 MP
 *   photo briefly needs ~48 MB decoded, and an iPad's web view is killed
 *   rather than slowed when memory runs out — and a request for a size no
 *   larger than one already in flight waits for that one instead.
 */

import type { App } from "obsidian";
import { LIGHT_PAPER } from "../canvas/backdrop";
import { cropOf, cropSourceRect, pictureLongSide } from "../canvas/image-crop";
import {
  bucketSize,
  chooseCachedBucket,
  decodeBucket,
  drawsSvgAsVector,
  imageDecodeBucket,
  drawImagePlaceholder,
  mimeForExtension,
  vectorSvgCost,
} from "../canvas/image-raster";
import type { ImagePainter } from "../canvas/renderer";
import { ByteLru } from "../canvas/tile-grid";
import type { ImageElement } from "../model/document";
import { coverDecodeLongSide, coverFitSource } from "../model/cover-picture";
import type { GifFiles } from "./gif-layer";
import { decodeToCanvas, loadImage, releaseCanvas } from "./image-import";
import { errorMessage } from "../util/errors";

/**
 * Decoded pictures kept at once (an SVG source is charged `vectorSvgCost`).
 * A 2048 px photo is ~12 MB decoded, a 1024 px one ~3 MB; the tiles hold
 * what is on screen anyway, so this only has to cover the pictures being
 * re-rasterised in the meantime.
 */
const SOFT_BUDGET = 48 * 1024 * 1024;
/** Never exceeded, recent use or not. */
const HARD_BUDGET = 128 * 1024 * 1024;
/** A decode drawn within this long is not evicted to meet {@link SOFT_BUDGET}. */
const RECENT_USE_MS = 1500;
const MAX_CONCURRENT_DECODES = 2;

interface Decoded {
  path: string;
  bucket: number;
  source: HTMLCanvasElement | HTMLImageElement;
  width: number;
  height: number;
  release: () => void;
  /** When a paint last drew it (ms, `performance.now()`). */
  lastUsed: number;
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

interface DecodeJob {
  path: string;
  bucket: number;
  generation: number;
}

function keyOf(path: string, bucket: number): string {
  return `${bucket}|${path}`;
}

export class VaultImageCache implements ImagePainter, GifFiles {
  /** A decode for `path` landed, or turned out missing. The view repaints what shows it. */
  onReady: ((path: string) => void) | null = null;
  /** Placeholder colour: the paper theme's marker. */
  marker = LIGHT_PAPER.marker;

  private readonly bitmaps = new ByteLru<Decoded>(HARD_BUDGET, (entry) => this.evicted(entry));
  /** path -> buckets currently cached, kept in step with the LRU. */
  private readonly buckets = new Map<string, Set<number>>();
  /** path -> why it could not be drawn. Cleared by {@link forget}. */
  private readonly misses = new Map<string, string>();
  /** path -> the largest bucket being decoded for it. */
  private readonly inflight = new Map<string, number>();
  /** SVGs too large or filtered to draw from vectors: they use bitmap buckets. */
  private readonly rasterSvgs = new Set<string>();
  /** path -> bumped by {@link forget}, so a decode of an older file is dropped. */
  private readonly generations = new Map<string, number>();
  private readonly queue: DecodeJob[] = [];
  /** path -> {@link prepare} calls waiting for a decode of it to finish. */
  private readonly waiters = new Map<string, Array<() => void>>();
  private active = 0;
  private destroyed = false;

  constructor(private readonly app: App) {}

  /**
   * Synchronous: draws what is decoded now and asks for anything better. A
   * cropped picture draws only its crop's part of the bitmap, mapped to the
   * decoded size; the file is never touched (`src/canvas/image-crop.ts`).
   */
  paintImage(ctx: CanvasRenderingContext2D, image: ImageElement, deviceScale: number): void {
    const px = deviceScale > 0 ? 1 / deviceScale : 1;
    if (this.misses.has(image.path)) {
      // `drawPlacedImage` mirrors a flipped picture; "Missing image" still reads forwards.
      ctx.save();
      if (image.flipX === true || image.flipY === true) {
        ctx.translate(image.w / 2, image.h / 2);
        ctx.scale(image.flipX === true ? -1 : 1, image.flipY === true ? -1 : 1);
        ctx.translate(-image.w / 2, -image.h / 2);
      }
      drawImagePlaceholder(ctx, image.w, image.h, true, px, this.marker);
      ctx.restore();
      return;
    }
    // A crop enlarges what is shown of the picture, so the decode must cover
    // the whole picture at that enlargement, not just the element's box.
    const wanted = this.wantedBucket(image, deviceScale);
    const choice = chooseCachedBucket(this.buckets.get(image.path) ?? [], wanted);
    const entry = choice.use === null ? undefined : this.bitmaps.get(keyOf(image.path, choice.use));
    if (entry) {
      entry.lastUsed = now();
      if (image.crop && entry.bucket === 0) {
        // A vector source is drawn whole, scaled so the crop fills the box,
        // and clipped to it. drawImage's source rectangle is in the image's
        // natural size, which an SVG with only a viewBox does not have (the
        // browser substitutes 300 x 150), so it would cut the wrong part.
        const crop = cropOf(image);
        const fullW = image.w / crop.w;
        const fullH = image.h / crop.h;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, image.w, image.h);
        ctx.clip();
        ctx.drawImage(entry.source, 0 - crop.x * fullW, 0 - crop.y * fullH, fullW, fullH);
        ctx.restore();
      } else if (image.crop) {
        const src = cropSourceRect(image.crop, entry.width, entry.height);
        if (src.sw > 0 && src.sh > 0) {
          ctx.drawImage(entry.source, src.sx, src.sy, src.sw, src.sh, 0, 0, image.w, image.h);
        }
      } else {
        ctx.drawImage(entry.source, 0, 0, image.w, image.h);
      }
    } else {
      drawImagePlaceholder(ctx, image.w, image.h, false, px, this.marker);
    }
    if (choice.decode || !entry) this.request(image.path, wanted);
  }

  /**
   * A cover's picture (`model/cover-picture.ts`) filling a `w` × `h` page,
   * as `object-fit: cover` would. Synchronous like {@link paintImage}, but
   * it draws no stand-in: while the picture decodes, or when its file is
   * missing, nothing is drawn and the cover's own design shows. Returns
   * whether it drew.
   */
  paintCover(
    ctx: CanvasRenderingContext2D,
    path: string,
    w: number,
    h: number,
    deviceScale: number,
  ): boolean {
    if (this.misses.has(path) || !(w > 0) || !(h > 0)) return false;
    const wanted = this.coverBucket(path, w, h, deviceScale);
    const choice = chooseCachedBucket(this.buckets.get(path) ?? [], wanted);
    const entry = choice.use === null ? undefined : this.bitmaps.get(keyOf(path, choice.use));
    if (choice.decode || !entry) this.request(path, wanted);
    if (!entry) return false;
    entry.lastUsed = now();
    const src = coverFitSource(entry.width, entry.height, w, h);
    if (!src) return false;
    if (entry.bucket === 0) {
      // A vector source is drawn whole, enlarged to cover, and clipped (see paintImage).
      const scale = Math.max(w / entry.width, h / entry.height);
      const dw = entry.width * scale;
      const dh = entry.height * scale;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      ctx.drawImage(entry.source, (w - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.restore();
    } else {
      ctx.drawImage(entry.source, src.sx, src.sy, src.sw, src.sh, 0, 0, w, h);
    }
    return true;
  }

  /**
   * Resolve once the cover picture at `path` can be painted on a `w` × `h`
   * page at `deviceScale` ({@link paintCover}), or is known to be missing.
   * For one-shot renders (Home's covers, PDF export). Never rejects.
   */
  async prepareCover(path: string, w: number, h: number, deviceScale: number): Promise<void> {
    for (let round = 0; round < 3 && !this.destroyed; round++) {
      if (this.misses.has(path)) return;
      // The first decode tells the picture's shape, which can ask for a sharper one.
      const wanted = this.coverBucket(path, w, h, deviceScale);
      const choice = chooseCachedBucket(this.buckets.get(path) ?? [], wanted);
      if (choice.use !== null && !choice.decode) return;
      const landed = new Promise<void>((resolve) => {
        const list = this.waiters.get(path) ?? [];
        list.push(resolve);
        this.waiters.set(path, list);
      });
      this.request(path, wanted);
      if (!this.inflight.has(path)) this.settle(path);
      await landed;
    }
  }

  /** The bucket a cover picture is drawn from: sharp enough to fill the page, cropped. */
  private coverBucket(path: string, w: number, h: number, deviceScale: number): number {
    let shape: { width: number; height: number } | undefined;
    for (const bucket of this.buckets.get(path) ?? []) {
      shape = this.bitmaps.peek(keyOf(path, bucket));
      if (shape) break;
    }
    const devicePx = coverDecodeLongSide(w, h, deviceScale, shape);
    return this.rasterSvgs.has(path) ? decodeBucket(devicePx) : imageDecodeBucket(path, devicePx);
  }

  /**
   * Resolve once every picture in `images` can be painted at `deviceScale`
   * without a stand-in — decoded at that size, or known to be missing. For
   * one-shot renders (PDF export), where a placeholder box would be baked
   * into the file. Never rejects; a decode that fails is simply a miss.
   */
  async prepare(images: readonly ImageElement[], deviceScale: number): Promise<void> {
    for (const image of images) {
      // A sticky note is painted, not decoded.
      if (image.sticky) continue;
      // More than one round: a decode already in flight for a smaller size is waited
      // for first, and only then is the size asked for queued.
      for (let round = 0; round < 3 && !this.destroyed; round++) {
        if (this.misses.has(image.path)) break;
        const wanted = this.wantedBucket(image, deviceScale);
        const choice = chooseCachedBucket(this.buckets.get(image.path) ?? [], wanted);
        if (choice.use !== null && !choice.decode) break;
        const landed = new Promise<void>((resolve) => {
          const list = this.waiters.get(image.path) ?? [];
          list.push(resolve);
          this.waiters.set(image.path, list);
        });
        this.request(image.path, wanted);
        if (!this.inflight.has(image.path)) this.settle(image.path);
        await landed;
      }
    }
  }

  /**
   * The file at `path` changed (created, modified, deleted, renamed): drop
   * everything decoded from it so the next paint reads it afresh. Returns
   * whether the cache knew the path — only then is a repaint worth it.
   */
  forget(path: string): boolean {
    const known = this.buckets.has(path) || this.misses.has(path) || this.inflight.has(path);
    this.generations.set(path, (this.generations.get(path) ?? 0) + 1);
    this.bitmaps.deleteWhere((entry) => entry.path === path);
    this.buckets.delete(path);
    this.misses.delete(path);
    this.inflight.delete(path);
    this.rasterSvgs.delete(path);
    // A decode of the old file will be dropped; waiters ask again.
    this.settle(path);
    return known;
  }

  /** The bytes of the GIF at `path`, to play it (`gif-layer.ts`), or null when it is not there or over `most`. */
  async readGif(path: string, most: number): Promise<ArrayBuffer | null> {
    const file = this.destroyed ? null : this.app.vault.getFileByPath(path);
    return file && file.stat.size <= most ? this.app.vault.readBinary(file) : null;
  }

  /** Changes each time the file at `path` does ({@link forget}). */
  versionOf(path: string): number {
    return this.generations.get(path) ?? 0;
  }

  destroy(): void {
    this.destroyed = true;
    this.onReady = null;
    this.queue.length = 0;
    this.bitmaps.clear();
    this.buckets.clear();
    this.misses.clear();
    this.inflight.clear();
    this.rasterSvgs.clear();
    for (const path of [...this.waiters.keys()]) this.settle(path);
  }

  /**
   * The bucket to draw `image` from at `deviceScale`. An SVG asks for its
   * vector source (0) until its first decode finds it too heavy for that.
   */
  private wantedBucket(image: ImageElement, deviceScale: number): number {
    const devicePx = pictureLongSide(image) * deviceScale;
    return this.rasterSvgs.has(image.path)
      ? decodeBucket(devicePx)
      : imageDecodeBucket(image.path, devicePx);
  }

  /** Wake every {@link prepare} waiting on `path`; they re-check what is cached. */
  private settle(path: string): void {
    const list = this.waiters.get(path);
    if (!list) return;
    this.waiters.delete(path);
    for (const resolve of list) resolve();
  }

  /**
   * Evict least-recently drawn decodes down to the soft budget, stopping at
   * the first one drawn within {@link RECENT_USE_MS}: the LRU is in order of
   * use, so everything after it is recent too. (The hard budget is the LRU's
   * own, and holds regardless.)
   */
  private trim(): void {
    const cutoff = now() - RECENT_USE_MS;
    for (const entry of [...this.bitmaps.values()]) {
      if (this.bitmaps.bytes <= SOFT_BUDGET || entry.lastUsed > cutoff) return;
      this.bitmaps.delete(keyOf(entry.path, entry.bucket));
    }
  }

  private evicted(entry: Decoded): void {
    entry.release();
    const set = this.buckets.get(entry.path);
    if (!set) return;
    set.delete(entry.bucket);
    if (set.size === 0) this.buckets.delete(entry.path);
  }

  private request(path: string, bucket: number): void {
    if (this.destroyed) return;
    if (this.inflight.has(path) && this.inflight.get(path)! >= bucket) return;
    this.inflight.set(path, bucket);
    this.queue.push({ path, bucket, generation: this.generations.get(path) ?? 0 });
    this.pump();
  }

  private pump(): void {
    while (!this.destroyed && this.active < MAX_CONCURRENT_DECODES) {
      const job = this.queue.shift();
      if (!job) return;
      if (job.generation !== (this.generations.get(job.path) ?? 0)) continue;
      this.active++;
      void this.decode(job).finally(() => {
        this.active--;
        this.pump();
      });
    }
  }

  private async decode(job: DecodeJob): Promise<void> {
    let decoded: Decoded | null = null;
    let byteCost = 0;
    let miss: string | null = null;
    /** The vector source turned out too heavy: no entry and no miss; the next paint asks for a bitmap. */
    let toRaster = false;
    try {
      const file = this.app.vault.getFileByPath(job.path);
      if (!file) {
        miss = `Missing image — ${job.path}`;
      } else {
        const mime = mimeForExtension(file.extension) ?? "";
        const bytes = await this.app.vault.readBinary(file);
        const svg = mime === "image/svg+xml";
        if (svg && job.bucket === 0 && !drawsSvgAsVector(bytes)) {
          toRaster = true;
        } else if (svg && job.bucket === 0) {
          const loaded = await loadImage(bytes, mime);
          decoded = {
            path: job.path,
            bucket: job.bucket,
            source: loaded.img,
            width: loaded.width,
            height: loaded.height,
            release: loaded.release,
            lastUsed: now(),
          };
          // Keep the vector source, never a whole enlarged SVG bitmap.
          byteCost = vectorSvgCost(bytes.byteLength, loaded.width, loaded.height);
        } else {
          // A vector file is drawn at the bucket's size, larger than its nominal one if need be.
          const { canvas } = await decodeToCanvas(bytes, mime, (w, h) =>
            bucketSize(w, h, job.bucket, svg),
          );
          decoded = {
            path: job.path,
            bucket: job.bucket,
            source: canvas,
            width: canvas.width,
            height: canvas.height,
            release: () => releaseCanvas(canvas),
            lastUsed: now(),
          };
          byteCost = canvas.width * canvas.height * 4;
        }
      }
    } catch (error) {
      miss = errorMessage(error);
    }

    const stale = this.destroyed || job.generation !== (this.generations.get(job.path) ?? 0);
    if (stale) {
      decoded?.release();
      this.settle(job.path);
      return;
    }
    if (toRaster) this.rasterSvgs.add(job.path);
    if (this.inflight.get(job.path) === job.bucket) this.inflight.delete(job.path);
    if (decoded) {
      this.bitmaps.set(keyOf(job.path, job.bucket), decoded, byteCost);
      let set = this.buckets.get(job.path);
      if (!set) {
        set = new Set();
        this.buckets.set(job.path, set);
      }
      set.add(job.bucket);
      this.trim();
    } else if (!toRaster) {
      this.misses.set(job.path, miss ?? "The picture could not be read");
    }
    this.onReady?.(job.path);
    this.settle(job.path);
  }
}
