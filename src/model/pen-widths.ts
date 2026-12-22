/**
 * The ends of the pens' widths (FineNotes#7: "allow values below 0.44 mm";
 * FineNotes#24: a width of your own). The steps between them, and the
 * numbers they are shown as, are in `width-scale.ts`.
 *
 * Why 0.2 mm: measured on canvas, a line narrower than about one device
 * pixel is drawn grey, not ink-coloured. 0.2 mm is 1.5 device px on an iPad
 * at fit-to-page (solid ink), and 0.8 px on a 1x desktop screen at fit
 * (greyish until zoomed in). Thinner would be grey on the iPad too.
 *
 * Pure: no DOM, no Obsidian.
 */

import { mmToPage } from "./units";

/** The thinnest pen, in mm. */
export const FINE_PEN_MIN_MM = 0.2;

/**
 * The widest width that can be typed in, in mm. The presets stop at 12 page
 * px (2.5 mm); a highlighter is drawn four times its width, so 5 mm is a
 * very fat marker already.
 */
export const MAX_PEN_MM = 5;

/** `mm` as page px, to a hundredth: what a stroke stores. */
function penWidth(mm: number): number {
  return Math.round(mmToPage(mm) * 100) / 100;
}

/** The thinnest pen width in page px. */
export const FINE_PEN_MIN = penWidth(FINE_PEN_MIN_MM);

/** The widest width, in page px. */
export const MAX_PEN_WIDTH = penWidth(MAX_PEN_MM);

/** The stop nearest `width` (the slider's thumb for a width set elsewhere). */
export function nearestStop(stops: readonly number[], width: number): number {
  let best = 0;
  for (let i = 1; i < stops.length; i++) {
    if (Math.abs(stops[i] - width) < Math.abs(stops[best] - width)) best = i;
  }
  return best;
}

/**
 * The width a stroke is drawn at before the pen type's multiplier: the
 * chosen one, but never under `floor` (the highlighter's thinnest preset,
 * when the pen was set thinner: pen and highlighter share one width).
 */
export function chosenWidth(size: number, floor: number): number {
  return Math.max(floor, size);
}
