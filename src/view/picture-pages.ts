/**
 * Scans and pictures as pages (FineNotes#443): the picture is the page, its
 * paper, not a loose picture on a blank one. The scans of one go become one
 * PDF with a page each (`import/image-pdf.ts`), which a notebook already
 * draws, exports and syncs like any PDF, so an older FineNotes shows it too.
 */

import { type App, Platform } from "obsidian";
import {
  type PdfPicture,
  jpegFitsPdf,
  picturePageSize,
  picturesPdf,
  rgbFromRgba,
} from "../import/image-pdf";
import type { InkDocument, Page } from "../model/document";
import { SetPageTemplate } from "../model/page-commands";
import { paperGeometry } from "../model/paper-library";
import { t } from "../i18n/translate";
import { type PreparedImage, imageMimeOf, loadImage, releaseCanvas } from "./image-import";
import { type SavedItem, scanFileName } from "../model/scan-commands";
import type { EncodedScan, PdfScan, ScanItem } from "./scan-io";
import { ScanSheet } from "./scan-sheet";

/** A picture's longest side in the PDF, in pixels: sharp on any iPad, never huge. */
const MAX_PICTURE_SIDE = 3000;
/** The longest side a drawing (SVG) is turned into pixels at: it has no pixels of its own. */
const DRAWING_SIDE = 2048;

/**
 * A picture ready for a PDF: a JPEG that needs nothing as it is, another
 * photo as JPEG, anything else as exact pixels (a WebP too, unless
 * `photos`: exact pixels make a WebP photo many times its size).
 */
export async function readPicture(
  bytes: ArrayBuffer,
  label: string,
  photos = false,
): Promise<PdfPicture> {
  const mime = imageMimeOf(bytes, label);
  const loaded = await loadImage(bytes, mime);
  const long = Math.max(loaded.width, loaded.height);
  const k = mime === "image/svg+xml" ? DRAWING_SIDE / long : Math.min(1, MAX_PICTURE_SIDE / long);
  const width = Math.max(1, Math.round(loaded.width * k));
  const height = Math.max(1, Math.round(loaded.height * k));
  const own = new Uint8Array(bytes);
  if (mime === "image/jpeg" && jpegFitsPdf(own, width, height)) {
    loaded.release();
    return { width, height, data: own, format: "jpeg" };
  }
  const canvas = createEl("canvas");
  try {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(t("notebooks.library.cannotDraw"));
    // See-through parts land on white, as on paper.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(loaded.img, 0, 0, width, height);
    if (mime === "image/jpeg" || (photos && mime === "image/webp")) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92),
      );
      if (blob) {
        return { width, height, data: new Uint8Array(await blob.arrayBuffer()), format: "jpeg" };
      }
    }
    const rgb = rgbFromRgba(ctx.getImageData(0, 0, width, height).data);
    return { width, height, data: rgb, format: "rgb" };
  } finally {
    loaded.release();
    releaseCanvas(canvas);
  }
}

/** The PDF made of scans before, by the first of them: Add tried again must not save a second. */
const made = new WeakMap<EncodedScan, { scans: readonly EncodedScan[]; pdf: PdfScan }>();

/** `scans` as one PDF, a page each in order, to be saved as `name`. */
export async function scansAsPdf(scans: readonly EncodedScan[], name: string): Promise<PdfScan> {
  const before = scans[0] && made.get(scans[0]);
  if (before?.scans.length === scans.length && before.scans.every((scan, i) => scan === scans[i])) {
    return before.pdf;
  }
  const pictures: PdfPicture[] = [];
  // One at a time: a decoded scan is tens of MB on an iPad.
  for (const scan of scans) pictures.push(await readPicture(scan.bytes, scan.mime, true));
  const pdf: PdfScan = {
    kind: "pdf",
    bytes: picturesPdf(pictures).buffer as ArrayBuffer,
    name: name.replace(/\.[a-z0-9]{2,5}$/i, ""),
    pages: pictures.map((picture, page) => ({ ...picturePageSize(picture), page })),
    fit: "width",
  };
  made.set(scans[0], { scans: [...scans], pdf });
  return pdf;
}

/**
 * What a finished scan sheet or Import PDF hands over, as pages: the photos
 * as one PDF, a PDF as it is. A `single` page takes no pages: its photos stay
 * pictures, and a PDF is left out, not to leave its file behind in the vault.
 */
export async function scansAsPages(
  items: readonly ScanItem[],
  name: string,
  single: boolean,
): Promise<ScanItem[]> {
  const photos = items.filter((item) => item.kind === "image");
  if (single) return photos;
  const pdfs = items.filter((item) => item.kind === "pdf");
  return photos.length > 0 ? [...pdfs, await scansAsPdf(photos, name)] : pdfs;
}

/** `item` as the file to save: a PDF under its own name, as it came; a photo has none. */
export function scanFile(item: ScanItem): PreparedImage & { name?: string } {
  if (item.kind === "image") return item;
  const { bytes, name } = item;
  return { bytes, name, mime: "application/pdf", ext: "pdf", width: 0, height: 0 };
}

/** `item`, saved at `path`, for `buildScanInsert`. */
export function savedScan(item: ScanItem, path: string): SavedItem {
  return item.kind === "image"
    ? { path, width: item.width, height: item.height }
    : { kind: "pdf", path, pages: item.pages, room: item.room, fit: item.fit };
}

/**
 * `pdf`, saved at `path`, as the paper of `page`: the page's width, the
 * scan's shape, what is written on it kept. It is this page's content, so a
 * page added after it does not repeat it as it would a template. Null when
 * the page has gone.
 */
export function scanAsPaper(
  doc: InkDocument,
  page: Page,
  pdf: PdfScan,
  path: string,
): SetPageTemplate | null {
  const size = pdf.pages[0];
  if (!size || !doc.pages.includes(page)) return null;
  return new SetPageTemplate(
    page,
    { kind: "pdf", path, page: 0 },
    paperGeometry(size, page.geometry.width),
  );
}

export interface PaperScanHost {
  /** The document while it may still be changed, or null: the view may have moved on meanwhile. */
  doc: () => InkDocument | null;
  save: (pdf: PdfScan) => Promise<string>;
  apply: (command: SetPageTemplate) => void;
}

/** The scan sheet for one scan that replaces the paper of `page`. Runs inside the tap. */
export function openPaperScan(app: App, page: Page, host: PaperScanHost): void {
  const sheet = new ScanSheet(app, {
    multiPage: false,
    replaces: true,
    insert: async (scans) => {
      const pdf = await scansAsPdf(scans, scanFileName(new Date()));
      if (!host.doc()) return false;
      const path = await host.save(pdf);
      const doc = host.doc();
      const command = doc && scanAsPaper(doc, page, pdf, path);
      if (!command) return false;
      host.apply(command);
      return true;
    },
  });
  sheet.open();
  sheet.pickPhoto(Platform.isMobile);
}
