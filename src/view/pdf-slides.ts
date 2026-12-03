/**
 * Rasterize PDF pages into synced JPEG slide images using Obsidian's bundled
 * pdf.js (`loadPdfJs`).
 *
 * Memory & sync safeguards (FineNotes discussion #383):
 * - **Streaming one page at a time:** each page is rasterized, encoded as an
 *   opaque JPEG (`JPEG_QUALITY` from `image-raster.ts`), written directly to
 *   the vault, and its canvas + encoded bytes are released before moving on,
 *   so 100+ slide decks never buffer encoded pages in JS heap.
 * - **Bounded single-canvas dimensions:** uses `slideRasterPlan` (no lower
 *   scale floor, capped at `SLIDE_LONG_SIDE` and `SLIDE_MAX_PIXELS`) with a
 *   half-scale retry if iOS WebKit refuses a canvas context.
 * - **Single preview document:** `PdfSlidePreviewer` opens the PDF once for
 *   the dialog's lifetime and cancels superseded render tasks on page change.
 * - **Atomic cleanup:** cancelling or failing mid-import trashes any slide
 *   files already written so no orphaned binaries sync across devices.
 */

import { type App, type TFile, loadPdfJs, normalizePath } from "obsidian";
import { JPEG_QUALITY } from "../canvas/image-raster";
import {
  type ImportedSlide,
  SLIDE_LONG_SIDE,
  SLIDE_MAX_PIXELS,
  slideAssetBaseName,
  slideRasterPlan,
} from "../model/slide-layout";
import { releaseCanvas, saveImageAttachment } from "./image-import";
import { type PdfAssets, pdfAssets } from "./pdf-worker";

interface PdfRenderTaskLike {
  promise: Promise<void>;
  cancel?: () => void;
}

interface PdfPageLike {
  getViewport(params: { scale: number }): { width: number; height: number };
  render(params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }): PdfRenderTaskLike;
  cleanup?: () => void;
}

interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  destroy(): Promise<void>;
}

interface PdfLoadingTaskLike {
  promise: Promise<PdfDocumentLike>;
  destroy?: () => Promise<void>;
}

interface PdfJsLike {
  getDocument(src: { data: Uint8Array } & PdfAssets): PdfLoadingTaskLike;
}

/** Longest edge in pixels for the dialog's live preview image. */
const PREVIEW_LONG_SIDE = 720;
/** MIME type and extension for opaque white-backed slide rasters. */
const SLIDE_MIME = "image/jpeg";
const SLIDE_EXT = "jpg";

/** Thrown when the user cancels a slide import mid-run. */
export class SlideImportCancelled extends Error {
  override readonly name = "AbortError";

  constructor() {
    super("Slide import cancelled");
  }
}

export interface StreamPdfSlidesOptions {
  /** Vault path of the notebook being created (used for attachment resolution). */
  notePath: string;
  /** Target folder for slide images (`attachments.images` or `settings.imagesFolder`). */
  folder?: string;
  /** Sanitised notebook stem used to name slide image files. */
  stem: string;
  /** Longest edge in pixels (defaults to `SLIDE_LONG_SIDE`). */
  longSide?: number;
  /** Called after each slide is rendered and saved. */
  onProgress?: (done: number, total: number) => void;
  /** Checked before/after each slide; stops and rolls back if true. */
  isCancelled?: () => boolean;
  /** Registers an immediate cancel callback for active pdf.js work. */
  registerCancel?: (cancel: (() => void) | null) => void;
}

export interface StreamPdfSlidesResult {
  slides: ImportedSlide[];
  /** Files created in the vault, kept so the caller can roll back if notebook creation fails. */
  created: TFile[];
}

function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function isCancelledRenderError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "RenderingCancelledException"
  );
}

async function renderPageToJpegBlob(
  page: PdfPageLike,
  longSide: number,
  onTask?: (task: PdfRenderTaskLike | null) => void,
): Promise<{ blob: Blob; width: number; height: number }> {
  const base = page.getViewport({ scale: 1 });
  let plan = slideRasterPlan(base.width, base.height, longSide, SLIDE_MAX_PIXELS);
  let canvas = createEl("canvas");
  canvas.width = plan.width;
  canvas.height = plan.height;
  try {
    let ctx = canvas.getContext("2d");
    // iOS WebKit answers null once canvas memory is tight: retry once at half edge.
    if (!ctx && Math.max(plan.width, plan.height) > 2) {
      releaseCanvas(canvas);
      plan = slideRasterPlan(
        base.width,
        base.height,
        Math.max(1, Math.floor(longSide / 2)),
        Math.max(1, Math.floor(SLIDE_MAX_PIXELS / 4)),
      );
      canvas = createEl("canvas");
      canvas.width = plan.width;
      canvas.height = plan.height;
      ctx = canvas.getContext("2d");
    }
    if (!ctx) throw new Error("Canvas unavailable");

    const viewport = page.getViewport({ scale: plan.scale });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, plan.width, plan.height);
    const task = page.render({ canvasContext: ctx, viewport });
    onTask?.(task);
    try {
      await task.promise;
    } finally {
      onTask?.(null);
    }
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("JPEG encoding failed"))),
        SLIDE_MIME,
        JPEG_QUALITY,
      ),
    );
    return { blob, width: plan.width, height: plan.height };
  } finally {
    releaseCanvas(canvas);
    page.cleanup?.();
  }
}

/**
 * Keeps a single pdf.js document open for the import modal's live preview,
 * cancelling superseded page renders and releasing the document on `dispose`.
 */
export class PdfSlidePreviewer {
  private docPromise: Promise<PdfDocumentLike> | null = null;
  private doc: PdfDocumentLike | null = null;
  private loadingTask: PdfLoadingTaskLike | null = null;
  private activeTask: PdfRenderTaskLike | null = null;
  private renderSeq = 0;
  private disposed = false;
  private disposePromise: Promise<void> | null = null;

  constructor(
    private readonly bytes: ArrayBuffer,
    private readonly longSide = PREVIEW_LONG_SIDE,
  ) {}

  /** Render 0-based `pageIndex` into a JPEG Object URL, or `null` if cancelled/disposed. */
  async renderPage(
    pageIndex: number,
  ): Promise<{ url: string; width: number; height: number } | null> {
    if (this.disposed) return null;
    this.cancelActive();
    const seq = this.renderSeq;
    let doc: PdfDocumentLike;
    let page: PdfPageLike;
    try {
      doc = await this.open();
      if (this.disposed || seq !== this.renderSeq) return null;
      const pageNumber = Math.min(Math.max(1, pageIndex + 1), Math.max(1, doc.numPages));
      page = await doc.getPage(pageNumber);
    } catch (error) {
      if (this.disposed || seq !== this.renderSeq) return null;
      throw error;
    }
    if (this.disposed || seq !== this.renderSeq) {
      page.cleanup?.();
      return null;
    }

    try {
      const { blob, width, height } = await renderPageToJpegBlob(page, this.longSide, (task) => {
        if (task && (this.disposed || seq !== this.renderSeq)) {
          task.cancel?.();
          return;
        }
        if (task || seq === this.renderSeq) {
          this.activeTask = task;
        }
      });
      if (this.disposed || seq !== this.renderSeq) return null;
      return { url: URL.createObjectURL(blob), width, height };
    } catch (error) {
      if (this.disposed || seq !== this.renderSeq || isCancelledRenderError(error)) return null;
      throw error;
    }
  }

  /** Cancel any in-flight preview render without closing the document. */
  cancelActive(): void {
    this.renderSeq++;
    const task = this.activeTask;
    this.activeTask = null;
    task?.cancel?.();
  }

  /** Cancel active work and destroy the underlying pdf.js document. */
  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.disposed = true;
    this.cancelActive();
    const doc = this.doc;
    const loading = this.loadingTask;
    const promise = this.docPromise;
    this.doc = null;
    this.loadingTask = null;
    this.docPromise = null;
    this.disposePromise = (async () => {
      if (doc) {
        await doc.destroy().catch(() => undefined);
      } else if (loading?.destroy) {
        await loading.destroy().catch(() => undefined);
      } else if (promise) {
        void promise.then((opened) => opened.destroy()).catch(() => undefined);
      }
    })();
    return this.disposePromise;
  }

  private open(): Promise<PdfDocumentLike> {
    if (this.disposed) return Promise.reject(new SlideImportCancelled());
    if (!this.docPromise) {
      this.docPromise = (async () => {
        const lib = await loadPdfJs().then((value: unknown) => value as PdfJsLike);
        if (this.disposed) throw new SlideImportCancelled();
        const task = lib.getDocument({ data: new Uint8Array(this.bytes.slice(0)), ...pdfAssets() });
        if (this.disposed) {
          void task.destroy?.().catch(() => undefined);
          throw new SlideImportCancelled();
        }
        this.loadingTask = task;
        const opened = await task.promise;
        if (this.disposed) {
          await opened.destroy().catch(() => undefined);
          throw new SlideImportCancelled();
        }
        this.doc = opened;
        return opened;
      })();
      this.docPromise.catch(() => {
        this.docPromise = null;
        this.loadingTask = null;
        this.doc = null;
      });
    }
    return this.docPromise;
  }
}

/** Trash slide image files created before a failure or cancellation. */
export async function trashCreatedFiles(app: App, files: readonly TFile[]): Promise<void> {
  for (const file of files) {
    try {
      if (app.vault.getAbstractFileByPath(file.path)) {
        await app.fileManager.trashFile(file);
      }
    } catch {
      // Best-effort cleanup: keep removing the remaining files.
    }
  }
}

/**
 * Rasterize the selected 0-based PDF page `indices` sequentially as opaque JPEGs,
 * writing each slide directly to the vault and freeing its canvas and bytes before
 * starting the next page. On cancellation or error, all created slide files are
 * trashed before rethrowing.
 */
export async function renderAndSavePdfSlides(
  app: App,
  bytes: ArrayBuffer,
  indices: readonly number[],
  options: StreamPdfSlidesOptions,
): Promise<StreamPdfSlidesResult> {
  if (indices.length === 0) return { slides: [], created: [] };
  if (options.isCancelled?.()) throw new SlideImportCancelled();

  const longSide = options.longSide ?? SLIDE_LONG_SIDE;
  const targetFolder = options.folder ? normalizePath(options.folder) : null;
  const folderExistedBefore = targetFolder
    ? app.vault.getFolderByPath(targetFolder) !== null
    : true;
  const lib = await loadPdfJs().then((value: unknown) => value as PdfJsLike);
  if (options.isCancelled?.()) throw new SlideImportCancelled();

  const loadingTask = lib.getDocument({ data: new Uint8Array(bytes.slice(0)), ...pdfAssets() });
  let activeTask: PdfRenderTaskLike | null = null;
  options.registerCancel?.(() => {
    activeTask?.cancel?.();
    void loadingTask.destroy?.().catch(() => undefined);
  });
  let doc: PdfDocumentLike | null = null;
  const slides: ImportedSlide[] = [];
  const created: TFile[] = [];
  try {
    doc = await loadingTask.promise;
    for (let i = 0; i < indices.length; i++) {
      if (options.isCancelled?.()) throw new SlideImportCancelled();
      const index = indices[i];
      if (index < 0 || index >= doc.numPages) continue;

      const page = await doc.getPage(index + 1);
      if (options.isCancelled?.()) {
        page.cleanup?.();
        throw new SlideImportCancelled();
      }
      const { blob, width, height } = await renderPageToJpegBlob(page, longSide, (task) => {
        activeTask = task;
        if (task && options.isCancelled?.()) task.cancel?.();
      });
      if (options.isCancelled?.()) throw new SlideImportCancelled();

      const encoded = await blob.arrayBuffer();
      if (options.isCancelled?.()) throw new SlideImportCancelled();
      const fileName = slideAssetBaseName(options.stem, index + 1);
      // Include .jpg so stems containing dots (e.g. "Lecture 1.2") keep their suffix and page number.
      const file = await saveImageAttachment(
        app,
        { bytes: encoded, mime: SLIDE_MIME, ext: SLIDE_EXT, width, height },
        `${fileName}.${SLIDE_EXT}`,
        options.notePath,
        options.folder,
      );
      created.push(file);
      if (options.isCancelled?.()) throw new SlideImportCancelled();
      slides.push({ path: file.path, width, height });
      options.onProgress?.(i + 1, indices.length);
      // Let progress updates paint and avoid blocking the main thread on large decks.
      await yieldMacrotask();
      if (options.isCancelled?.()) throw new SlideImportCancelled();
    }
    return { slides, created };
  } catch (error) {
    await trashCreatedFiles(app, created);
    if (!folderExistedBefore && targetFolder) {
      const empty = app.vault.getFolderByPath(targetFolder);
      if (empty && empty.children?.length === 0) {
        await app.fileManager.trashFile(empty).catch(() => undefined);
      }
    }
    // Normalize any cancellation-time rejection (e.g. AbortException from loadingTask.destroy)
    // to SlideImportCancelled so createNotebook does not show an error notice.
    if (options.isCancelled?.()) {
      throw new SlideImportCancelled();
    }
    throw error;
  } finally {
    options.registerCancel?.(null);
    if (doc) await doc.destroy().catch(() => undefined);
    else await loadingTask.destroy?.().catch(() => undefined);
  }
}
