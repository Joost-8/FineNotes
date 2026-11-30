/**
 * A laser pointer kept as a saved pen (FineNotes#374): its colour, the
 * width of its glowing line and whether its trail holds before it fades.
 * It lives in the saved pens' list as `{ type: "laser", … }`, so it takes a
 * key 1-8, a place in the saved pens' popover and a button on the bar as any
 * saved pen does. The laser in the pen's menu (and `L`) stays the default,
 * set in its pill.
 *
 * A laser's `size` is the width of its core in screen px, not page px: the
 * trail is drawn over the page at the same width at every zoom.
 *
 * Pure: no DOM, no Obsidian.
 */

import { t } from "../i18n/translate";
import { parseHexColor } from "./colors";

/** The `type` a saved laser has in the saved pens' list. */
export const LASER_PEN = "laser";

/** The default laser's core width, screen px (`LASER_WIDTH_PX` in `laser-trail.ts`; a test holds them together). */
export const LASER_DEFAULT_WIDTH = 2.4;

/** The widths a saved laser can have, screen px: fine, the default, broad, broadest. */
export const LASER_WIDTHS: readonly number[] = [1.6, LASER_DEFAULT_WIDTH, 3.6, 5.2];

/** A saved laser: a saved pen whose `type` is `"laser"`. */
export interface SavedLaser {
  type: typeof LASER_PEN;
  color: string;
  /** Core width, screen px; one of {@link LASER_WIDTHS}. */
  size: number;
  /** Hold the trail solid a moment, then fade it all at once; `false` fades behind the pen. */
  hold?: boolean;
  id?: string;
}

/** How a laser draws: what the surface paints with. */
export interface LaserLook {
  color: string;
  /** Core width, screen px. */
  width: number;
  hold: boolean;
}

/** Whether `pen` is a saved laser rather than a pen. */
export function isLaserPen(pen: { type: string } | null | undefined): pen is SavedLaser {
  return pen?.type === LASER_PEN;
}

/** Whether `size` is a width a saved laser can have. */
export function isLaserWidth(size: unknown): size is number {
  return typeof size === "number" && LASER_WIDTHS.some((w) => Math.abs(w - size) < 0.005);
}

/** A stored laser as a saved laser, or `null` when it is not one. The colour comes back as `#rrggbb`. */
export function savedLaserOf(value: Record<string, unknown>, id: string | null): SavedLaser | null {
  if (value.type !== LASER_PEN || typeof value.color !== "string") return null;
  const color = parseHexColor(value.color);
  if (!color || !isLaserWidth(value.size)) return null;
  const hold = typeof value.hold === "boolean" ? value.hold : true;
  const laser: SavedLaser = { type: LASER_PEN, color, size: value.size, hold };
  return id === null ? laser : { ...laser, id };
}

/** Whether a saved laser holds its trail; a laser saved without the flag does. */
export function laserHolds(laser: { hold?: boolean }): boolean {
  return laser.hold !== false;
}

/** A new saved laser, from the default laser's colour and hold. */
export function laserDraft(color: string, hold: boolean): SavedLaser {
  return { type: LASER_PEN, color, size: LASER_DEFAULT_WIDTH, hold };
}

/**
 * How the laser in hand draws: a saved laser's own look, or the default
 * laser's (`null` in hand: the pen menu's laser, `L`, Present).
 */
export function laserLook(inHand: SavedLaser | null | undefined, defaults: LaserLook): LaserLook {
  if (!inHand) return defaults;
  return { color: inHand.color, width: inHand.size, hold: laserHolds(inHand) };
}

/** What a saved laser is called in a list: "Laser pointer, holds" or "Laser pointer, fades". */
export function savedLaserLabel(laser: { hold?: boolean }): string {
  return t(laserHolds(laser) ? "toolbar.savedPen.laserHolds" : "toolbar.savedPen.laserFades");
}

/** The index of the width stop nearest `size`. */
export function laserWidthStop(size: number): number {
  let best = 0;
  LASER_WIDTHS.forEach((w, i) => {
    if (Math.abs(w - size) < Math.abs(LASER_WIDTHS[best] - size)) best = i;
  });
  return best;
}
