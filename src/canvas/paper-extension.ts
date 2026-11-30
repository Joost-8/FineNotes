/**
 * Paper painted past a page's bottom edge while a resize drag is open
 * (`embed-inline-editor.ts`). It is drawn as a page of its own that starts at
 * y = 0, so only what continues seamlessly may be drawn: the paper fill and
 * the rulings that repeat over the whole page. Designed paper (a margin, a
 * blank band, printed lines, a texture, a framed margin) would repeat its
 * margin or printed items at the seam, so it extends as plain paper.
 * PURE: no DOM.
 */
import type { PageGeometry, SyntheticBackdrop } from "../model/document";
import { ruledArea } from "../model/paper-extras";
import { PHASED_RULINGS } from "./backdrop";

/** Whether the backdrop's rulings run on, phase-aligned, past the page's end. */
export function extendsSeamlessly(backdrop: SyntheticBackdrop, geometry: PageGeometry): boolean {
  if (backdrop.printed?.length) return false;
  if (backdrop.texture === "fine" || backdrop.texture === "heavy") return false;
  if (backdrop.frame || backdrop.marginPaper) return false;
  if (ruledArea(backdrop, geometry)) return false;
  return backdrop.kind === "blank" || PHASED_RULINGS.has(backdrop.kind);
}

/** The backdrop to draw the extension with: the page's own, or its plain paper. */
export function extensionBackdrop(
  backdrop: SyntheticBackdrop,
  geometry: PageGeometry,
): SyntheticBackdrop {
  if (extendsSeamlessly(backdrop, geometry)) return backdrop;
  const plain: SyntheticBackdrop = { kind: "blank" };
  if (backdrop.paperColor !== undefined) plain.paperColor = backdrop.paperColor;
  return plain;
}
