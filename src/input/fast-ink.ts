/**
 * Preview ink on a Viwoods tablet: what FineNotes tells FineNotes Viwoods
 * Companion, the small Android app that draws each stroke on the e-ink
 * panel at once with Viwoods' own fast-ink engine, before Obsidian has
 * drawn it (`viwoods-link.ts` sends it, `view/viwoods-companion.ts`
 * gathers it).
 *
 * The companion draws only where it is told, in screen px: the parts of
 * the pages on screen, less anything layered over them (a menu, a
 * popover, a floating toolbar), so a pen pressed on those draws no
 * preview. It draws in the pen's colour and width; once FineNotes has
 * painted a stroke, the preview of it is cleared.
 *
 * PURE: no DOM, no Obsidian.
 */

/** A rectangle in client (CSS) px. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A rectangle in screen px, whole: `[left, top, right, bottom]`. */
export type ScreenRect = readonly [number, number, number, number];

/** Where the companion may draw preview ink, and how. No regions: off. */
export interface PreviewState {
  regions: readonly ScreenRect[];
  /** `#rrggbb`. */
  color: string;
  /** The line's width, screen px. */
  width: number;
}

/** No preview anywhere. */
export const PREVIEW_OFF: PreviewState = { regions: [], color: "#000000", width: 1 };

/** The widest preview line drawn, screen px: past this a pen is a marker, and its preview a smear. */
export const MAX_PREVIEW_WIDTH = 40;

/** How far round a stroke its preview is cleared, screen px, besides half the line: the engine's own slack. */
const CLEAR_SLACK = 4;

/** The overlap of two boxes, or null when they do not overlap. */
export function intersectBox(a: Box, b: Box): Box | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

/** What is left of `box` with `hole` cut out of it: up to four boxes, none overlapping. */
export function subtractBox(box: Box, hole: Box): Box[] {
  const cut = intersectBox(box, hole);
  if (!cut) return [box];
  const out: Box[] = [];
  // A band above and below the hole, the full width; then left and right of it.
  if (cut.top > box.top) out.push({ ...box, bottom: cut.top });
  if (cut.bottom < box.bottom) out.push({ ...box, top: cut.bottom });
  if (cut.left > box.left)
    out.push({ left: box.left, top: cut.top, right: cut.left, bottom: cut.bottom });
  if (cut.right < box.right) {
    out.push({ left: cut.right, top: cut.top, right: box.right, bottom: cut.bottom });
  }
  return out;
}

/**
 * Where preview ink may be drawn, screen px: each page's part inside the
 * pane, less every hole, at `dpr` screen px per CSS px. Rounded inwards,
 * so the preview never reaches past a page's edge or under a hole.
 */
export function previewRegions(
  pages: readonly Box[],
  pane: Box,
  holes: readonly Box[],
  dpr: number,
): ScreenRect[] {
  if (!(dpr > 0) || !Number.isFinite(dpr)) return [];
  let parts: Box[] = [];
  for (const page of pages) {
    const shown = intersectBox(page, pane);
    if (shown) parts.push(shown);
  }
  for (const hole of holes) parts = parts.flatMap((part) => subtractBox(part, hole));
  const out: ScreenRect[] = [];
  for (const p of parts) {
    const rect = [
      Math.ceil(p.left * dpr),
      Math.ceil(p.top * dpr),
      Math.floor(p.right * dpr),
      Math.floor(p.bottom * dpr),
    ] as const;
    if (rect[2] > rect[0] && rect[3] > rect[1]) out.push(rect);
  }
  return out;
}

/** A page's place in the layout, layout px. */
export interface LayoutBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where the pages are drawn, client px: the layout at `scale` CSS px per
 * layout px, moved right by `offsetX` (the centring and any sideways
 * scroll) and up by the scroll `scrollY` (layout px), in a pane whose
 * top-left corner is at `pane`.
 */
export function pagesOnScreen(
  boxes: readonly LayoutBox[],
  pane: Box,
  offsetX: number,
  scrollY: number,
  scale: number,
): Box[] {
  const x = pane.left + offsetX;
  const y = pane.top - scrollY * scale;
  return boxes.map((b) => ({
    left: x + b.x * scale,
    top: y + b.y * scale,
    right: x + (b.x + b.width) * scale,
    bottom: y + (b.y + b.height) * scale,
  }));
}

/**
 * The preview line's width, screen px, for a pen `size` page px wide at
 * `scale` CSS px per page px: as wide as FineNotes will draw it, within
 * one px and {@link MAX_PREVIEW_WIDTH}.
 */
export function previewWidth(size: number, scale: number, dpr: number): number {
  const width = size * scale * dpr;
  if (!Number.isFinite(width)) return 1;
  return Math.min(MAX_PREVIEW_WIDTH, Math.max(1, Math.round(width * 10) / 10));
}

/**
 * The screen rect to clear once a stroke whose pen samples spanned
 * `bounds` (client px) is painted: the samples' bounds, grown by half the
 * preview line and a little slack, rounded outwards.
 */
export function strokeClearRect(bounds: Box, width: number, dpr: number): ScreenRect {
  const pad = width / 2 + CLEAR_SLACK;
  return [
    Math.floor(bounds.left * dpr - pad),
    Math.floor(bounds.top * dpr - pad),
    Math.ceil(bounds.right * dpr + pad),
    Math.ceil(bounds.bottom * dpr + pad),
  ];
}

/** Whether two states would draw the same. */
export function samePreviewState(a: PreviewState, b: PreviewState): boolean {
  if (a.regions.length !== b.regions.length) return false;
  if (a.regions.length === 0) return true;
  if (a.color !== b.color || a.width !== b.width) return false;
  return a.regions.every((r, i) => r.every((v, k) => v === b.regions[i][k]));
}
