/**
 * The PDF page images a notebook holds, in their night colours too.
 *
 * With dark pages each tile used to be painted from the true page image and
 * then turned to its night colours, a trip to the graphics card and back that
 * takes the iPad about 10 ms a tile: a fast swipe dropped four times the
 * frames it does by day (#617). Turned once per page image, a tile is one
 * `drawImage`, as by day. The PDF worker makes the copy as it draws the page
 * (`pdf-worker.ts`); one that came without (drawn on this thread, or before
 * the pages went dark) is made here when it is first painted.
 *
 * The true images stay what `PdfBackdropCache` counts and evicts by. Copies
 * are kept beside them for the pages in view, the next ones and what was drawn
 * just now, and for others as far as {@link NIGHT_KEEP} goes; they go with
 * their page.
 */
import { nightPdfPass } from "../canvas/night-gl";
import type { PdfEntry, PdfRaster } from "./pdf-backdrop";

/** An image of a page: a canvas of this thread, or a bitmap from the PDF worker. */
export type PageImage = HTMLCanvasElement | ImageBitmap;

const MB = 1024 * 1024;
/** Bytes of copies kept: three A4 pages at their sharpest; on a device short of memory, one. */
export const NIGHT_KEEP = 48 * MB;
export const NIGHT_KEEP_LOW = 16 * MB;
/**
 * What was drawn within this many ms is still on screen, wanted or not: a page
 * at another zoom stands in for the one being drawn. Freed, its copy was made
 * again on this thread, 90 ms in the middle of a page turn.
 */
const RECENT_USE_MS = 1500;
/** After a copy could not be made, how long before the next is tried, ms. */
const RETRY_MS = 5000;

/** Give an image's memory back now; iOS holds canvas memory until then. */
export function releaseImage(image: PageImage): void {
  if ("close" in image) image.close();
  else image.width = image.height = 0;
}

/** What of the cache's entries matters here. */
interface HeldImage {
  path: string;
  page: number;
  entry: PdfEntry;
  lastUsed: number;
}

/** One PDF page, as {@link NightCopies.want} names it. */
export function pageOf({ path, page }: { path: string; page: number }): string {
  return `${page}:${path}`;
}

export class NightCopies {
  private dark = false;
  private keep: number;
  private retryAt = 0;
  /**
   * The pages in view and the next ones ({@link pageOf}): their copies are kept
   * whatever they take, at every zoom held, as any may stand in for another.
   */
  private wanted: ReadonlySet<string> = new Set();

  /** `held`: what the cache holds, least recently drawn first; `low`: little memory to use. */
  constructor(
    private readonly held: () => Iterable<HeldImage>,
    low = false,
  ) {
    this.keep = low ? NIGHT_KEEP_LOW : NIGHT_KEEP;
  }

  /** Whether copies are wanted. */
  get on(): boolean {
    return this.dark;
  }

  /** Want copies or not; whether that is a change. Unwanted ones are freed. */
  set(on: boolean): boolean {
    if (this.dark === on) return false;
    this.dark = on;
    if (!on) for (const { entry } of this.held()) drop(entry);
    return true;
  }

  /** Bytes the copies take. */
  get bytes(): number {
    let bytes = 0;
    for (const { entry } of this.held()) bytes += copyBytes(entry);
    return bytes;
  }

  /** `raster` in its night colours, made now if it is wanted and not there; else `null`. */
  of(raster: PdfRaster): PageImage | null {
    if (raster.dark) return raster.canvas;
    if (raster.night) return raster.night;
    if (!this.dark || performance.now() < this.retryAt) return null;
    const made = turned(raster.canvas);
    if (!made) {
      this.retryAt = performance.now() + RETRY_MS;
      return null;
    }
    raster.night = made;
    this.trim();
    return made;
  }

  /** A canvas was refused: keep fewer from now on. */
  low(): void {
    this.keep = NIGHT_KEEP_LOW;
    this.trim();
  }

  /** The pages in view and the next ones are now these. */
  want(pages: Iterable<{ path: string; page: number }>): void {
    this.wanted = new Set([...pages].map(pageOf));
    if (this.dark) this.trim();
  }

  /** Whether this page is in view or one of the next. */
  wants(of: { path: string; page: number }): boolean {
    return this.wanted.has(pageOf(of));
  }

  /** `entry` landed: a copy asked for before the pages went light is not kept. */
  landed(entry: PdfEntry): void {
    if (this.dark) this.trim();
    else drop(entry);
  }

  /** Free the copies of pages no longer wanted, the longest ago drawn first, down to what is kept. */
  private trim(): void {
    let bytes = this.bytes;
    const cutoff = performance.now() - RECENT_USE_MS;
    for (const held of this.held()) {
      if (bytes <= this.keep) return;
      const { entry, lastUsed } = held;
      if (lastUsed > cutoff || this.wants(held)) continue;
      bytes -= copyBytes(entry);
      drop(entry);
    }
  }
}

function copyBytes(entry: PdfEntry): number {
  return entry.ok && entry.night ? entry.night.width * entry.night.height * 4 : 0;
}

function drop(entry: PdfEntry): void {
  if (!entry.ok || !entry.night) return;
  releaseImage(entry.night);
  delete entry.night;
}

/** A copy of `image` in its night colours; `null` where it cannot be made. */
function turned(image: PageImage): HTMLCanvasElement | null {
  const { width, height } = image;
  if (width === 0 || height === 0) return null;
  const canvas = createEl("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // White under it, as under any PDF page: one may be see-through.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0);
    // Anything but "done" leaves the copy in doubt; the page itself is untouched.
    if (nightPdfPass.paint(ctx, width, height) === "done") return canvas;
  }
  releaseImage(canvas);
  return null;
}
