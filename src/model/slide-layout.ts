/**
 * Pure geometry and document builder for importing a PDF as slide images placed
 * on FineNotes paper with custom sizing and alignment.
 */

import {
  type AttachmentFolders,
  type InkDocument,
  type Page,
  type PageGeometry,
  isCoverRuling,
} from "./document";
import { newImageElement } from "./images";
import { type NotebookChoices, buildNewDocument } from "./new-notebook";
import { sizeGeometry, templateBackdrop } from "./templates";

/** Slide size as a percentage of the paper's usable area. */
export const SLIDE_WIDTH_MIN = 25;
export const SLIDE_WIDTH_MAX = 100;

/** Default longest edge in pixels for imported slide JPEGs. */
export const SLIDE_LONG_SIDE = 2000;
/** Hard single-canvas edge cap to stay inside WebKit hardware limits. */
export const SLIDE_HARD_MAX_EDGE = 4096;
/** Single-canvas pixel-area cap (4 MP, matching pdf-raster.ts whole-page bounds). */
export const SLIDE_MAX_PIXELS = 4_000_000;
/** Maximum PDF point-to-pixel scale for tiny source pages. */
export const SLIDE_MAX_SCALE = 4;
/** Maximum pages allowed per slide-image import to bound Obsidian Sync and iPad memory. */
export const SLIDE_MAX_PAGES = 150;
/**
 * Maximum UTF-8 byte length and UTF-16 code-unit length for a slide image base name.
 * Staying within 80 UTF-16 code units matches `attachmentBaseName`'s stem cap so
 * ` page N` is never sliced off long titles.
 */
const MAX_SLIDE_BASE_UTF8_BYTES = 120;
const MAX_SLIDE_BASE_UTF16_UNITS = 80;

/** Maximum page margin around the usable slide area, in page px. */
const MAX_MARGIN = 24;

export interface SlideLayout {
  /** Maximum slide size as a percentage of the usable paper area (25–100). */
  widthPercent: number;
  /** Horizontal alignment within the usable area: 0 = left, 0.5 = centre, 1 = right. */
  alignX: number;
  /** Vertical alignment within the usable area: 0 = top, 0.5 = middle, 1 = bottom. */
  alignY: number;
}

export const DEFAULT_SLIDE_LAYOUT: SlideLayout = {
  widthPercent: 94,
  alignX: 0.5,
  alignY: 0,
};

export interface SlidePlacement {
  geometry: PageGeometry;
  image: { x: number; y: number; w: number; h: number };
  /** Page margin in page px used for alignment snapping. */
  margin: number;
}

export interface ImportedSlide {
  /** Vault path of the rasterized slide image. */
  path: string;
  /** Natural pixel width of the slide image (or PDF point width). */
  width: number;
  /** Natural pixel height of the slide image (or PDF point height). */
  height: number;
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function clampUnit(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/** Normalize user-supplied slide layout values into valid bounds. */
export function clampSlideLayout(layout?: Partial<SlideLayout>): SlideLayout {
  return {
    widthPercent: clampInt(
      layout?.widthPercent ?? DEFAULT_SLIDE_LAYOUT.widthPercent,
      SLIDE_WIDTH_MIN,
      SLIDE_WIDTH_MAX,
      DEFAULT_SLIDE_LAYOUT.widthPercent,
    ),
    alignX: clampUnit(layout?.alignX ?? DEFAULT_SLIDE_LAYOUT.alignX, DEFAULT_SLIDE_LAYOUT.alignX),
    alignY: clampUnit(layout?.alignY ?? DEFAULT_SLIDE_LAYOUT.alignY, DEFAULT_SLIDE_LAYOUT.alignY),
  };
}

/** Standard margin inside `paper` for placing and snapping slide images, in page px. */
export function slidePageMargin(paper: PageGeometry): number {
  const pageW =
    Number.isFinite(paper.width) && paper.width > 0 ? Math.max(1, Math.round(paper.width)) : 794;
  const pageH =
    Number.isFinite(paper.height) && paper.height > 0
      ? Math.max(1, Math.round(paper.height))
      : 1123;
  return Math.min(MAX_MARGIN, Math.floor(Math.min(pageW, pageH) * 0.04));
}

/**
 * Compute the FineNotes page geometry and slide image rectangle for one PDF page.
 *
 * Preserves the exact chosen `paper` geometry (size and orientation), scales the
 * slide proportionally within `widthPercent` of the usable margin box, and places
 * it at `(alignX, alignY)` so every slide in the deck shares the same alignment.
 */
export function slidePlacement(
  source: { width: number; height: number },
  paper: PageGeometry,
  layout?: Partial<SlideLayout>,
): SlidePlacement {
  const { widthPercent, alignX, alignY } = clampSlideLayout(layout);
  const pageW =
    Number.isFinite(paper.width) && paper.width > 0 ? Math.max(1, Math.round(paper.width)) : 794;
  const pageH =
    Number.isFinite(paper.height) && paper.height > 0
      ? Math.max(1, Math.round(paper.height))
      : 1123;
  const srcW = Number.isFinite(source.width) && source.width > 0 ? source.width : 16;
  const srcH = Number.isFinite(source.height) && source.height > 0 ? source.height : 9;

  const margin = slidePageMargin({ width: pageW, height: pageH });
  const availW = Math.max(1, pageW - margin * 2);
  const availH = Math.max(1, pageH - margin * 2);

  const maxW = Math.max(1, Math.round(availW * (widthPercent / 100)));
  const maxH = Math.max(1, Math.round(availH * (widthPercent / 100)));

  const scale = Math.min(maxW / srcW, maxH / srcH);
  const slideW = Math.max(1, Math.round(srcW * scale));
  const slideH = Math.max(1, Math.round(srcH * scale));

  const slackX = Math.max(0, availW - slideW);
  const slackY = Math.max(0, availH - slideH);
  const x = margin + Math.round(slackX * alignX);
  const y = margin + Math.round(slackY * alignY);

  return {
    geometry: { width: pageW, height: pageH },
    image: { x, y, w: slideW, h: slideH },
    margin,
  };
}

/**
 * Convert a dragged slide position `(x, y)` in page coordinates back into normalized
 * `(alignX, alignY)` fractions in `[0, 1]` within the page's margin box.
 */
export function slideAlignFromPosition(
  x: number,
  y: number,
  placement: SlidePlacement,
  fallback: { alignX: number; alignY: number } = { alignX: 0.5, alignY: 0 },
): { alignX: number; alignY: number } {
  const { geometry, image, margin } = placement;
  const slackX = Math.max(0, geometry.width - margin * 2 - image.w);
  const slackY = Math.max(0, geometry.height - margin * 2 - image.h);
  const alignX = slackX > 0 ? clampUnit((x - margin) / slackX, fallback.alignX) : fallback.alignX;
  const alignY = slackY > 0 ? clampUnit((y - margin) / slackY, fallback.alignY) : fallback.alignY;
  return { alignX, alignY };
}

/**
 * Compute a safe pdf.js rasterization scale and pixel dimensions for one PDF page.
 *
 * Bounded by `maxEdge`, `maxPixels`, and `SLIDE_MAX_SCALE` with no artificial lower
 * floor, so oversized PDFs (e.g. 12000 × 9000 pt posters) still scale down inside
 * WebKit's single-canvas limits instead of allocating a 100+ MB canvas.
 */
export function slideRasterPlan(
  sourceWidth: number,
  sourceHeight: number,
  maxEdge = SLIDE_LONG_SIDE,
  maxPixels = SLIDE_MAX_PIXELS,
): { scale: number; width: number; height: number } {
  const w = Number.isFinite(sourceWidth) && sourceWidth > 0 ? sourceWidth : 1;
  const h = Number.isFinite(sourceHeight) && sourceHeight > 0 ? sourceHeight : 1;
  const edgeCap = Math.min(
    SLIDE_HARD_MAX_EDGE,
    Math.max(1, Number.isFinite(maxEdge) && maxEdge > 0 ? maxEdge : SLIDE_LONG_SIDE),
  );
  const pixelCap = Math.max(
    1,
    Number.isFinite(maxPixels) && maxPixels > 0 ? maxPixels : SLIDE_MAX_PIXELS,
  );
  const scale = Math.min(SLIDE_MAX_SCALE, edgeCap / Math.max(w, h), Math.sqrt(pixelCap / (w * h)));
  return {
    scale,
    width: Math.max(1, Math.min(edgeCap, Math.round(w * scale))),
    height: Math.max(1, Math.min(edgeCap, Math.round(h * scale))),
  };
}

/** Truncate `text` on whole Unicode code points so its UTF-8 bytes and UTF-16 units fit. */
export function truncateUtf8(
  text: string,
  maxBytes: number,
  maxCodeUnits = Number.POSITIVE_INFINITY,
): string {
  if (maxBytes <= 0 || maxCodeUnits <= 0) return "";
  const encoder = new TextEncoder();
  if (encoder.encode(text).byteLength <= maxBytes && text.length <= maxCodeUnits) return text;
  let out = "";
  let usedBytes = 0;
  for (const ch of text) {
    const size = encoder.encode(ch).byteLength;
    if (usedBytes + size > maxBytes || out.length + ch.length > maxCodeUnits) break;
    out += ch;
    usedBytes += size;
  }
  return out.trimEnd();
}

/**
 * Build a UTF-8 byte-safe and UTF-16 stem-safe base filename (no extension) for
 * slide `slideNumber` (1-based) so long, CJK, Cyrillic, or emoji PDF titles never
 * exceed filesystem/sync limits or lose their ` page N` suffix in `attachmentBaseName`.
 */
export function slideAssetBaseName(
  stem: string,
  slideNumber: number,
  maxUtf8Bytes = MAX_SLIDE_BASE_UTF8_BYTES,
  maxCodeUnits = MAX_SLIDE_BASE_UTF16_UNITS,
): string {
  const n = Math.max(1, Math.round(slideNumber));
  const suffix = ` page ${n}`;
  const suffixBytes = new TextEncoder().encode(suffix).byteLength;
  const roomBytes = Math.max(0, maxUtf8Bytes - suffixBytes);
  const roomUnits = Math.max(0, maxCodeUnits - suffix.length);
  const head = truncateUtf8(stem.trim(), roomBytes, roomUnits).trim();
  return head ? `${head}${suffix}` : `Page ${n}`;
}

/**
 * Build a notebook whose pages use the chosen paper size, orientation, and template,
 * with each rasterized PDF slide placed at the configured size and alignment.
 */
export function buildSlideNotebook(
  choices: NotebookChoices,
  title: string,
  attachments: AttachmentFolders | undefined,
  slides: readonly ImportedSlide[],
  layout?: Partial<SlideLayout>,
): InkDocument {
  const doc = buildNewDocument({ ...choices, type: "notebook", cover: "none" }, title, attachments);
  if (slides.length === 0) return doc;

  const paperGeometry = sizeGeometry(choices.size, choices.landscape);
  const ruling = isCoverRuling(choices.ruling) ? "blank" : choices.ruling;
  const paper = templateBackdrop(ruling, choices.paper);
  const normalized = clampSlideLayout(layout);

  // Append pages incrementally so `newImageElement` assigns document-unique ids (`i1`, `i2`, …).
  doc.pages = [];
  for (let index = 0; index < slides.length; index++) {
    const slide = slides[index];
    const placed = slidePlacement(slide, paperGeometry, normalized);
    const page: Page = {
      id: `p${index + 1}`,
      kind: "ink",
      geometry: placed.geometry,
      backdrop: { ...paper },
      strokes: [],
      images: [newImageElement(doc, slide.path, placed.image)],
      textBoxes: [],
    };
    doc.pages.push(page);
  }

  doc.view.width = doc.pages[0].geometry.width;
  return doc;
}
