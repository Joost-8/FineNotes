/**
 * What the arrange editor shows of a page (`arrange-modal.ts` `drawPage`): a
 * PDF page drawn once by pdf.js, or a page of paper with its ink, each as a
 * function that paints it into a box of any size.
 */

import { loadPdfJs } from "obsidian";
import { type BackdropPainter, renderPageThumbnail } from "../canvas/renderer";
import type { Page } from "../model/document";
import { withoutMargins } from "../model/page-margin";
import type { QuarterTurns } from "../model/page-turn";
import type { ImagePainter } from "../canvas/renderer";
import { releaseCanvas } from "./image-import";
import { pdfAssets, type PdfAssets } from "./pdf-worker";
import { openPdf } from "./pdf-password";

/** The longest edge of a PDF page's preview, px: sharp enough for a preview, small to hold. */
const PICTURE_EDGE = 1400;

export type PageDrawer = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) => void | Promise<void>;

/** A page drawn once and kept, for painting at any size until it is let go. */
export interface PagePicture {
  draw: PageDrawer;
  dispose(): void;
}

interface PdfPageLike {
  getViewport(params: { scale: number; rotation?: number }): {
    width: number;
    height: number;
    rotation: number;
  };
  render(params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }): { promise: Promise<void> };
  cleanup?: () => void;
}
interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  destroy(): Promise<void>;
}
interface PdfJsLike {
  getDocument(src: { data: Uint8Array } & PdfAssets): { promise: Promise<PdfDocumentLike> };
}

/**
 * Page `pageIndex` (from 0) of the PDF `bytes`, drawn on white. The bytes are
 * copied: pdf.js may take the buffer it is given. `label` names the PDF for the
 * password dialog (the user started this read). `turn` rotates the page
 * clockwise by that many quarter turns on top of its own rotation. Rejects when
 * unreadable or locked.
 */
export async function pdfPagePicture(
  bytes: ArrayBuffer,
  pageIndex: number,
  label?: string,
  turn: QuarterTurns = 0,
): Promise<PagePicture> {
  const lib = await loadPdfJs().then((value: unknown) => value as PdfJsLike);
  const doc = await openPdf(
    lib.getDocument({ data: new Uint8Array(bytes.slice(0)), ...pdfAssets() }),
    label,
  );
  try {
    const page = await doc.getPage(Math.min(doc.numPages, Math.max(1, pageIndex + 1)));
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(4, PICTURE_EDGE / Math.max(1, base.width, base.height));
    const viewport = page.getViewport(
      turn === 0 ? { scale } : { scale, rotation: (base.rotation + 90 * turn) % 360 },
    );
    // Obsidian's global createEl gives a detached canvas (see pdf-backdrop.ts).
    const canvas = createEl("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    page.cleanup?.();
    return {
      draw: (target, w, h) => {
        target.imageSmoothingQuality = "high";
        target.drawImage(canvas, 0, 0, w, h);
      },
      dispose: () => releaseCanvas(canvas),
    };
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}

/**
 * `page` as it is without its margins, its paper and ink, painted by
 * `painter` (a PDF page's own raster is not in it: lay a {@link pdfPagePicture}
 * under it with `transparent`).
 */
export function pageDrawer(
  page: Page,
  painter: BackdropPainter,
  options: {
    transparent?: boolean;
    images?: ImagePainter | null;
    highlighterAlpha?: number;
  } = {},
): PageDrawer {
  const bare = withoutMargins(page);
  return (ctx, w, h) => {
    const canvas = createEl("canvas");
    try {
      renderPageThumbnail(canvas, bare, painter, w, 1, {
        usePressure: false,
        ...(options.transparent ? { transparent: true } : {}),
        ...(options.images ? { images: options.images } : {}),
        ...(options.highlighterAlpha !== undefined
          ? { highlighterAlpha: options.highlighterAlpha }
          : {}),
      });
      ctx.drawImage(canvas, 0, 0, w, h);
    } finally {
      releaseCanvas(canvas);
    }
  };
}

/** A drawer that paints `first`, then `second` over it. */
export function layered(first: PageDrawer, second: PageDrawer): PageDrawer {
  return async (ctx, w, h) => {
    await first(ctx, w, h);
    await second(ctx, w, h);
  };
}
