/**
 * A scan as the paper of a page that is already there (Change template's
 * Scan document, FineNotes#443). Pure.
 *
 * The scan takes the place of the page's paper: as wide as that was, its
 * height by its own shape, the page's margin kept round it. What is written
 * on the page is never moved, and never cut off either: a scan lower than
 * the page was leaves blank paper below it, down to the lowest ink.
 */

import type { Page, PageGeometry, PdfBackdrop } from "./document";
import { marginFloor, marginOf } from "./page-margin";
import { paperGeometry } from "./paper-library";

/** The paper and size `page` gets for a scan of `size`, saved as the one-page PDF at `path`. */
export function scanPaperFor(
  page: Page,
  size: PageGeometry,
  path: string,
): { backdrop: PdfBackdrop; geometry: PageGeometry } {
  const { left, right, top, bottom } = marginOf(page);
  const scan = paperGeometry(size, page.geometry.width - left - right);
  const { frame: before, sheet, marginPaper, marginSpacing } = page.backdrop;
  const frame = { x: left, y: top, ...scan };
  const plain: PdfBackdrop = { kind: "pdf", path, page: 0, scan: true };
  const ink = marginFloor({ ...page, backdrop: { ...plain, frame } }).bottom;
  const below = Math.max(bottom, ink);
  const geometry = { width: page.geometry.width, height: top + scan.height + below };
  if (!before && below === 0) return { backdrop: plain, geometry };
  return {
    backdrop: {
      ...plain,
      frame,
      ...(sheet ? { sheet } : {}),
      ...(marginPaper ? { marginPaper } : {}),
      ...(marginPaper && marginSpacing !== undefined ? { marginSpacing } : {}),
    },
    geometry,
  };
}
