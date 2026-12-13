/**
 * The desk and the pages' edges drawn for an e-ink screen (`model/eink.ts`).
 *
 * A black-and-white e-ink panel shows 16 greys: 0x00, 0x11, … 0xff. Any
 * other colour the panel's driver dithers into a speckle of the two nearest,
 * which reads as noise and changes again with every redraw. And the soft
 * shadow under each page is a gradient across many greys, all dithered.
 * So on e-ink the desk is the nearest of the 16 greys, and each page lies
 * on it with a crisp line round it instead of a shadow.
 *
 * PURE: no DOM, no Obsidian.
 */

import { parseHexColor } from "../model/colors";

/** The step between two greys the panel shows as they are. */
const PANEL_STEP = 0x11;

/** `#rrggbb` of one grey level. */
function grey(level: number): string {
  const hex = level.toString(16).padStart(2, "0");
  return `#${hex}${hex}${hex}`;
}

/** A colour's lightness as the panel sees it, 0..255: Rec. 709 luma on the sRGB values. */
function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The grey of the panel's 16 nearest to `color` in lightness. `transparent`,
 * and anything that is not a hex colour, comes back as it was.
 */
export function panelGrey(color: string): string {
  const hex = parseHexColor(color);
  if (hex === null) return color;
  const n = Number.parseInt(hex.slice(1), 16);
  const level = luma((n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
  return grey(Math.round(level / PANEL_STEP) * PANEL_STEP);
}

/** The line round a page on the `desk` (a hex colour): black on a light desk, white on a dark one. */
export function pageOutline(desk: string): string {
  const hex = parseHexColor(desk);
  if (hex === null) return "#000000";
  const n = Number.parseInt(hex.slice(1), 16);
  return luma((n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff) < 0x80 ? "#ffffff" : "#000000";
}
