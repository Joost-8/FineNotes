/**
 * Where things of a notebook are on screen, for the extension API. PURE.
 *
 * The surface moves the paper by a transform (`canvas/scroll-physics.ts`):
 * a layout point (x, y) is on screen at
 *   left = pane.left + offsetX + x * scale
 *   top  = pane.top + (y - scrollY) * scale
 * which is `InkSurface.toClient`. All results are CSS px, client coordinates.
 */

import type { ApiPen, NotebookState, ScreenRect } from "./extension-api";

/** What the surface hands over for the API (`InkSurface.apiSurface`). */
export interface ApiSurface {
  readonly view: PaperView;
  /** The pages the view shows, in layout space. */
  readonly boxes: readonly LayoutRect[];
  /** A board: one page as big as the pane. */
  readonly board: boolean;
  /** The pen a press would write with (`size` in page px), or null. */
  readonly pen: { tool: ApiPen["tool"]; color: string; size: number } | null;
}

/** The notebook at `path` as an extension sees it, from the surface's snapshot. */
export function notebookState(path: string, readOnly: boolean, surface: ApiSurface): NotebookState {
  const { view } = surface;
  const pen = surface.pen;
  return {
    path,
    pane: { ...view.pane },
    pages: surface.board ? [{ ...view.pane }] : pagesOnScreen(surface.boxes, view),
    zoom: view.scale,
    pen:
      pen === null || readOnly
        ? null
        : { tool: pen.tool, color: pen.color, width: pen.size * view.scale },
    readOnly,
  };
}

/** How the paper sits in the pane now. */
export interface PaperView {
  /** The pane's rectangle on screen. */
  readonly pane: ScreenRect;
  /** CSS px per layout px. */
  readonly scale: number;
  /** The paper's horizontal shift in the pane, CSS px. */
  readonly offsetX: number;
  /** The layout y at the pane's top. */
  readonly scrollY: number;
}

/** A rectangle in layout space (page px, the page's own `x`/`y` added). */
export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** `rect` on screen, with the paper as `view` has it. */
export function onScreen(rect: LayoutRect, view: PaperView): ScreenRect {
  return {
    left: view.pane.left + view.offsetX + rect.x * view.scale,
    top: view.pane.top + (rect.y - view.scrollY) * view.scale,
    width: rect.width * view.scale,
    height: rect.height * view.scale,
  };
}

/** Whether `a` and `b` share some area. */
export function overlaps(a: ScreenRect, b: ScreenRect): boolean {
  return (
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  );
}

/** The pages of `boxes` that show in the pane, on screen, in page order. */
export function pagesOnScreen(boxes: readonly LayoutRect[], view: PaperView): ScreenRect[] {
  return boxes.map((box) => onScreen(box, view)).filter((rect) => overlaps(rect, view.pane));
}

/**
 * A stroke's rectangle on screen: its points' bounds on its page (page px,
 * `minX`…`maxY`), the page at (`pageX`, `pageY`) in layout space, widened
 * by half the stroke's `width` (page px) on every side, so it covers the ink.
 */
export function strokeOnScreen(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  pageX: number,
  pageY: number,
  width: number,
  view: PaperView,
): ScreenRect {
  const pad = Math.max(0, width) / 2;
  return onScreen(
    {
      x: pageX + bounds.minX - pad,
      y: pageY + bounds.minY - pad,
      width: bounds.maxX - bounds.minX + 2 * pad,
      height: bounds.maxY - bounds.minY + 2 * pad,
    },
    view,
  );
}
