/**
 * Geometry and animation mode for gliding the page beside an opening or
 * closing side panel (`PageSidebar`, `SearchPanel`). Mirrors `InkSurface.layout()`
 * so the transform lands on the settled layout with no snap, and keeps the
 * stage's scale at or above 1 so the rasterised surface never pulls away from
 * the pane's edges mid-slide.
 */

import {
  type DocumentLayout,
  columnScrollRangeX,
  columnScrollRangeY,
  shownBoxes,
} from "../canvas/page-layout";
import { MAX_SCALE, fitPageZoom, nextZoomFloor, zoomKeepingScale } from "../canvas/zoom";

/** Zoom ratio above the fit floor required to keep scale when a side panel opens. */
export const KEEP_SCALE_ZOOM_RATIO = 1.15;

/** Whether a pane resize should keep the page's current scale. */
export function shouldKeepScaleOnResize(
  zoomedIn: boolean,
  userZoom: number,
  priorMinZoom: number,
): boolean {
  return zoomedIn && userZoom > priorMinZoom * KEEP_SCALE_ZOOM_RATIO;
}

export interface PanelGlideInput {
  action: "open" | "close";
  side: "left" | "right";
  panelWidth: number;
  cssW: number;
  cssH: number;
  layout: DocumentLayout;
  pageIndex: number;
  scale: number;
  userZoom: number;
  minZoom: number;
  zoomInitialised: boolean;
  atZoomFloor: boolean;
  offsetX: number;
  scrollX: number;
  scrollY: number;
  trailY: number;
  inline: boolean;
  inlineEmbedded: boolean;
  inlineWidthLocked: boolean;
  keyboard: boolean;
  board: boolean;
}

export type PanelGlideMode = "forward-open" | "flip-open" | "forward-close" | "flip-close";

export interface PanelGlidePlan {
  mode: PanelGlideMode;
  nextScale: number;
  nextOffsetX: number;
  nextScrollY: number;
  /** Scale factor from current surface to target surface (`nextScale / scale`). */
  k: number;
  /** Horizontal translation (CSS px) for `transform-origin: 0 0`. */
  dx: number;
  /** Vertical translation (CSS px) for `transform-origin: 0 0`. */
  dy: number;
  /** Whether the surface visually moves or scales during the transition. */
  moves: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clampZoom(zoom: number, minZoom: number): number {
  if (!Number.isFinite(zoom)) return minZoom;
  return Math.min(MAX_SCALE, Math.max(minZoom, zoom));
}

/**
 * Plan the post-slide layout and glide mode for a side panel beside a
 * vertical column. Returns `null` for horizontal rows, boards, or empty
 * panes so callers fall back to `layout()` and `glideFrom()`.
 */
export function planPanelGlide(input: PanelGlideInput): PanelGlidePlan | null {
  const {
    action,
    side,
    panelWidth,
    cssW,
    cssH,
    layout,
    pageIndex,
    scale,
    userZoom,
    minZoom,
    zoomInitialised,
    atZoomFloor,
    offsetX,
    scrollX,
    scrollY,
    trailY,
    inline,
    inlineEmbedded,
    inlineWidthLocked,
    keyboard,
    board,
  } = input;

  if (board || layout.direction === "horizontal") return null;
  if (!(panelWidth > 0) || !(cssW > 0) || !(cssH > 0) || !(scale > 0)) return null;
  const box = layout.boxes[pageIndex];
  if (!box) return null;

  const nextW = action === "open" ? Math.max(1, cssW - panelWidth) : cssW + panelWidth;
  const fit = layout.fitWidth;
  const nextBase = fit > 0 ? (inline ? nextW / fit : Math.min(1, nextW / fit)) : 1;

  // Mirrors `floorForPane` + `updateZoomFloor` in `InkSurface.layout()`.
  let tallest = 0;
  for (const b of shownBoxes(layout)) tallest = Math.max(tallest, b.height);
  const newFloor = fitPageZoom(tallest, nextBase, cssH, inlineEmbedded ? 0 : undefined);
  const floorStep = nextZoomFloor({
    zoom: userZoom,
    floor: minZoom,
    newFloor,
    initialised: zoomInitialised,
    keyboard,
  });
  const nextMinZoom = floorStep.floor;
  let nextUserZoom = inlineWidthLocked ? 1 : floorStep.zoom;

  const zoomedIn = zoomInitialised && !atZoomFloor;
  if (shouldKeepScaleOnResize(zoomedIn, userZoom, minZoom)) {
    nextUserZoom = clampZoom(zoomKeepingScale(scale, nextBase, nextMinZoom), nextMinZoom);
  }
  const nextScale = nextBase * nextUserZoom;
  const k = nextScale / scale;

  // Mirrors `ensurePaperSize`, zoom-ratio scroll scaling, and `syncViewport` in `InkSurface.layout()`.
  const scaleChanged = zoomInitialised && Math.abs(k - 1) > 1e-6;
  const rawX = inlineWidthLocked ? 0 : scaleChanged ? scrollX * k : scrollX;
  const rawY = inlineWidthLocked ? 0 : scaleChanged ? scrollY * k : scrollY;

  const rangeX = columnScrollRangeX(layout, nextScale, nextW);
  const clampedX = clamp(rawX, rangeX.min, rangeX.max);
  const paperW = layout.width * nextScale;
  const nextOffsetX = paperW <= nextW ? (nextW - paperW) / 2 : -clampedX;

  const contentH = Math.ceil(layout.height * nextScale);
  const rangeY = columnScrollRangeY(layout, nextScale, nextW, cssH);
  const minY = rangeY ? rangeY.min : 0;
  const maxY = rangeY ? rangeY.max + trailY : Math.max(0, contentH - cssH + trailY);
  const nextScrollY = clamp(rawY, minY, maxY);

  const beforeX = offsetX + box.x * scale;
  const beforeY = box.y * scale - scrollY;

  const paneShiftX =
    action === "open" ? (side === "left" ? panelWidth : 0) : side === "left" ? -panelWidth : 0;
  const targetX = paneShiftX + nextOffsetX + box.x * nextScale;
  const targetY = box.y * nextScale - nextScrollY;

  const dx = targetX - beforeX * k;
  const dy = targetY - beforeY * k;
  const moves = Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5 || Math.abs(k - 1) >= 0.001;

  let mode: PanelGlideMode;
  if (action === "open") {
    // Shrinking: lay out the narrower pane first and glide from scale > 1 to 1.
    // Keeping or growing: overlay the panel and glide forward (scale >= 1).
    mode = k < 1 - 1e-4 ? "flip-open" : "forward-open";
  } else {
    // Growing: pin the narrower stage and glide forward (scale > 1) before layout.
    // Keeping or shrinking: overlay the closing panel and glide from scale >= 1 to 1.
    mode = k > 1 + 1e-4 ? "forward-close" : "flip-close";
  }

  return { mode, nextScale, nextOffsetX, nextScrollY, k, dx, dy, moves };
}
