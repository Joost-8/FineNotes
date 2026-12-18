/**
 * Placing images on a page: fresh ids, where a new picture lands, and what a
 * duplicate looks like. Pure — no DOM, no Obsidian. The mutation itself is
 * always the existing `InsertImage` command (contracts/api.md §6, rule 3), so
 * a placed image undoes with the ink.
 */

import { mintedId } from "./dot-ids";
import type { Bounds, ImageElement, InkDocument, PageGeometry } from "./document";
import { foldedFrame, isFolded } from "./sticky-notes";

/** A new picture fits inside this fraction of the page's width and height. */
export const IMAGE_PLACE_FRACTION = 0.6;
/** A tiny picture is scaled up to at least this long side, page px, to be grabbable. */
export const IMAGE_MIN_PLACE_SIDE = 48;
/** How far down and right a duplicate lands from its original, page px. */
export const DUPLICATE_OFFSET = 24;

/**
 * The next free `i<N>` image id. Image ids are unique across the whole
 * document, as stroke and text-box ids are (see `duplicatePageAfter`), and are
 * seeded from the maximum rather than the count so a deleted image's id is
 * never minted again while its undo is still on the stack.
 */
export function nextImageId(doc: InkDocument): string {
  return mintedId(doc) ?? `i${maxImageNumber(doc) + 1}`;
}

/** The highest `N` among the document's `i<N>` image ids, 0 for none. */
function maxImageNumber(doc: InkDocument): number {
  let max = 0;
  for (const page of doc.pages) {
    for (const image of page.images) {
      const match = /^i(\d+)$/.exec(image.id);
      if (match) max = Math.max(max, Number(match[1]));
    }
  }
  return max;
}

/**
 * Where a picture of natural size `natural` lands on a page: fitted inside
 * {@link IMAGE_PLACE_FRACTION} of the page (never enlarged past its own pixel
 * size, except that a tiny one grows to {@link IMAGE_MIN_PLACE_SIDE}), aspect
 * kept, centred in the part of the page that is on screen (`visible`, page
 * space), and kept on the page.
 *
 * A picture with no usable natural size (an SVG without dimensions) is placed
 * square.
 */
export function placeImageBox(
  natural: { width: number; height: number },
  page: PageGeometry,
  visible?: Bounds | null,
  fraction = IMAGE_PLACE_FRACTION,
): { x: number; y: number; w: number; h: number } {
  const valid = natural.width > 0 && natural.height > 0;
  const nw = valid && Number.isFinite(natural.width) ? natural.width : 1;
  const nh = valid && Number.isFinite(natural.height) ? natural.height : 1;
  const maxW = Math.max(1, page.width * fraction);
  const maxH = Math.max(1, page.height * fraction);
  const fit = Math.min(maxW / nw, maxH / nh);
  let k = valid ? Math.min(1, fit) : fit;
  if (Math.max(nw, nh) * k < IMAGE_MIN_PLACE_SIDE) {
    k = Math.min(IMAGE_MIN_PLACE_SIDE / Math.max(nw, nh), fit);
  }
  const w = nw * k;
  const h = nh * k;

  const area = clipToPage(visible ?? null, page);
  const cx = (area.minX + area.maxX) / 2;
  const cy = (area.minY + area.maxY) / 2;
  return {
    x: clamp(cx - w / 2, 0, Math.max(0, page.width - w)),
    y: clamp(cy - h / 2, 0, Math.max(0, page.height - h)),
    w,
    h,
  };
}

/** The gap between pictures placed together, page px. */
export const IMAGE_GRID_GAP = 16;

/**
 * Where several pictures chosen at once land (FineNotes#211): one after
 * another in reading order, in a grid of near-square cells over the part of
 * the page on screen (`visible`, clipped to the page; the whole page without
 * it), each fitted inside its cell as {@link placeImageBox} fits one inside
 * the page (aspect kept, never enlarged past its own pixel size), centred in
 * its cell. One picture is placed as {@link placeImageBox} places it.
 */
export function placeImageGrid(
  naturals: readonly { width: number; height: number }[],
  page: PageGeometry,
  visible?: Bounds | null,
): { x: number; y: number; w: number; h: number }[] {
  const n = naturals.length;
  if (n === 0) return [];
  if (n === 1) return [placeImageBox(naturals[0], page, visible)];
  const area = clipToPage(visible ?? null, page);
  const areaW = area.maxX - area.minX;
  const areaH = area.maxY - area.minY;
  // Columns for cells as square as the area allows.
  const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * areaW) / Math.max(1, areaH)))));
  const rows = Math.ceil(n / cols);
  const gap = IMAGE_GRID_GAP;
  const cellW = Math.max(1, (areaW - gap * (cols + 1)) / cols);
  const cellH = Math.max(1, (areaH - gap * (rows + 1)) / rows);
  return naturals.map((natural, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cell: Bounds = {
      minX: area.minX + gap + col * (cellW + gap),
      minY: area.minY + gap + row * (cellH + gap),
      maxX: area.minX + gap + col * (cellW + gap) + cellW,
      maxY: area.minY + gap + row * (cellH + gap) + cellH,
    };
    // Fitted inside the whole cell: a cell is the "page" a picture fits in.
    const box = placeImageBox(natural, { ...page, width: cellW, height: cellH }, null, 1);
    return {
      x: clamp(cell.minX + (cellW - box.w) / 2, 0, Math.max(0, page.width - box.w)),
      y: clamp(cell.minY + (cellH - box.h) / 2, 0, Math.max(0, page.height - box.h)),
      w: box.w,
      h: box.h,
    };
  });
}

/**
 * New image elements for `paths`, at `boxes`, with fresh ids counted on from
 * {@link nextImageId}, so pictures placed together never share one.
 */
export function newImageElements(
  doc: InkDocument,
  paths: readonly string[],
  boxes: readonly { x: number; y: number; w: number; h: number }[],
): ImageElement[] {
  const first = maxImageNumber(doc) + 1;
  return paths.map((path, i) => ({
    ...newImageElement(doc, path, boxes[i]),
    id: mintedId(doc) ?? `i${first + i}`,
  }));
}

/** A new image element with a fresh id. */
export function newImageElement(
  doc: InkDocument,
  path: string,
  box: { x: number; y: number; w: number; h: number; rotation?: number },
): ImageElement {
  const image: ImageElement = {
    id: nextImageId(doc),
    path,
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
  };
  if (typeof box.rotation === "number" && box.rotation !== 0 && Number.isFinite(box.rotation)) {
    image.rotation = box.rotation;
  }
  return image;
}

/**
 * A copy of `image` with a fresh id, nudged down and right so it reads as a
 * second picture, and kept on the page where it fits. Both share one file:
 * a duplicate never copies the attachment. The copy shows the same part of
 * the picture (its crop), mirrored the same way; it is never locked. A
 * folded note is kept on the page by its icon, which is what shows.
 */
export function duplicateImage(
  doc: InkDocument,
  page: PageGeometry,
  image: ImageElement,
): ImageElement {
  const shown = isFolded(image) ? foldedFrame(image) : image;
  const x = clamp(
    image.x + DUPLICATE_OFFSET,
    Math.min(0, image.x),
    Math.max(image.x, page.width - shown.w),
  );
  const y = clamp(
    image.y + DUPLICATE_OFFSET,
    Math.min(0, image.y),
    Math.max(image.y, page.height - shown.h),
  );
  const copy = newImageElement(doc, image.path, { ...image, x, y });
  if (image.crop) copy.crop = { ...image.crop };
  if (image.flipX === true) copy.flipX = true;
  if (image.flipY === true) copy.flipY = true;
  // A snippet's copy opens the same slide.
  if (image.slide) copy.slide = { ...image.slide };
  // A note's copy is a note of the same colour, stuck on as the note is.
  if (image.sticky) {
    if (image.front === true) copy.front = true;
    copy.sticky = { ...image.sticky };
  }
  return copy;
}

/** The visible band clipped to the page; the whole page when it misses it. */
function clipToPage(visible: Bounds | null, page: PageGeometry): Bounds {
  const whole = { minX: 0, minY: 0, maxX: page.width, maxY: page.height };
  if (!visible) return whole;
  const clipped = {
    minX: Math.max(0, visible.minX),
    minY: Math.max(0, visible.minY),
    maxX: Math.min(page.width, visible.maxX),
    maxY: Math.min(page.height, visible.maxY),
  };
  return clipped.maxX > clipped.minX && clipped.maxY > clipped.minY ? clipped : whole;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
