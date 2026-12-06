/**
 * Where a tool held on the bar lands when it is let go (`bar-direct-gestures.ts`):
 * back in the open pen row, into More tools (its toolbox button, or the open
 * More tools menu itself), on the bar, or nowhere.
 *
 * PURE: no DOM, no Obsidian.
 */

import type { BarBox } from "./bar-drop";

/** Where a carried tool would land. */
export type CarryTarget = "penRow" | "more" | "bar" | "none";

/** How far round the open pen row a pen still lands in it, in CSS px. */
export const PEN_ROW_PAD_PX = 8;
/** How far round the toolbox button a tool still goes into More tools. */
export const TOOLBOX_PAD_PX = 6;
/** How far off the bar a tool still lands on it; further, letting go cancels. */
export const BAR_HIT_PAD_PX = 28;

/** The boxes a carried tool can land in, on screen; a missing one is not there. */
export interface CarryBoxes {
  bar: BarBox;
  /** The open pen row, offered only while a pen from the bar is carried. */
  penRow?: BarBox | null;
  /** The toolbox button (More tools). */
  toolbox?: BarBox | null;
  /** The More tools menu, while it is open. */
  menu?: BarBox | null;
}

/** Whether (`x`, `y`) is inside `box` grown by `pad` on every side. */
export function inBox(box: BarBox, x: number, y: number, pad = 0): boolean {
  return x >= box.left - pad && x <= box.right + pad && y >= box.top - pad && y <= box.bottom + pad;
}

/**
 * Where a tool let go at (`x`, `y`) lands. `canTuck` says whether it may go
 * into More tools at all (not a pinned pen, not the toolbox itself, not under
 * Essentials). The open menu is tested before the bar: its top edge is within
 * the bar's margin, and a finger over the menu means the menu.
 */
export function carryTarget(
  x: number,
  y: number,
  boxes: CarryBoxes,
  canTuck: boolean,
): CarryTarget {
  if (boxes.penRow && inBox(boxes.penRow, x, y, PEN_ROW_PAD_PX)) return "penRow";
  if (canTuck) {
    if (boxes.menu && inBox(boxes.menu, x, y)) return "more";
    if (boxes.toolbox && inBox(boxes.toolbox, x, y, TOOLBOX_PAD_PX)) return "more";
  }
  if (inBox(boxes.bar, x, y, BAR_HIT_PAD_PX)) return "bar";
  return "none";
}
