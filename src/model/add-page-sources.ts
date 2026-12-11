/**
 * Add page's two sources besides templates (FineNotes#443): "Scan document"
 * and "From a PDF or picture…". Both reuse the flows that already exist (the
 * scan sheet, Import PDF, a picture on a page of its own); this module says
 * where their pages go, by the popover's Before / After / Last page, and
 * which of the two a picked file is.
 */

import { isImagePath, normalizeMime } from "../canvas/image-raster";
import type { Page } from "./document";
import { type InsertPosition, insertIndexFor } from "./page-commands";
import { shapePageFor } from "./templates";

/**
 * Where new pages from Add page go: inserted from index `at`, shaped like
 * page `ref` (its size and paper colour).
 */
export interface PagePlace {
  ref: number;
  at: number;
}

/**
 * The place for `position`, relative to page `ref` of `pages`. The shape is
 * that of the page the popover was opened on, or beside a board the nearest
 * page that is not one, as the template cards take theirs (discussion #160):
 * a board's size is no page's.
 */
export function pagePlaceFor(
  position: InsertPosition,
  ref: number,
  pages: readonly Page[],
): PagePlace {
  const shape = shapePageFor(pages, ref);
  const at = shape ? pages.indexOf(shape) : -1;
  return {
    ref: at >= 0 ? at : Math.max(0, Math.min(pages.length - 1, ref)),
    at: insertIndexFor(position, ref, pages.length),
  };
}

/** What "From a PDF or picture…" lets the system picker offer. */
export const PAGE_SOURCE_ACCEPT = "application/pdf,.pdf,image/*";

export type PageSourceKind = "pdf" | "image";

/**
 * A picked file as a page source: by its type, else by its name (the iPad's
 * Files app can hand over a file with no type). `null` for anything else.
 */
export function pageSourceKind(file: { name: string; type: string }): PageSourceKind | null {
  const type = normalizeMime(file.type);
  if (type === "application/pdf" || /\.pdf$/i.test(file.name)) return "pdf";
  if (type.startsWith("image/") || isImagePath(file.name)) return "image";
  return null;
}
