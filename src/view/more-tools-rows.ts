/**
 * A caret at the end of a More tools row whose tool has a menu of its own
 * (the ruler's kinds, the writing guides' look, the lasso's types): the same
 * chevron its bar button carries. A tap on the caret opens that menu; a tap
 * on the rest of the row does what the row always did (`toolbar.ts`,
 * `toggleAccessories`). Which tools have one is decided where the bar makes
 * their caret (`caretMenus` in `toolbar.ts`), never by a list here.
 */

import { setIcon } from "obsidian";

/** How wide the caret's strip at the row's end is, in CSS px: a finger's width. */
export const ROW_CARET_STRIP_PX = 44;

/**
 * Whether `x` falls on the caret strip of a row spanning `left`..`right`:
 * its right end, or its left end when the row runs right to left. PURE.
 */
export function onRowCaret(
  left: number,
  right: number,
  x: number,
  rtl = false,
  strip = ROW_CARET_STRIP_PX,
): boolean {
  const width = Math.min(strip, (right - left) / 2);
  return rtl ? x >= left && x <= left + width : x <= right && x >= right - width;
}

/** Give `row` its caret, at its end. */
export function addRowCaret(row: HTMLElement): void {
  row.addClass("has-caret");
  const caret = row.createSpan({ cls: "goodobsidian-accessory-icon goodobsidian-accessory-caret" });
  setIcon(caret, "chevron-down");
}

/**
 * Whether the click on `row` was a tap on its caret. Keyboard presses
 * (`detail` 0) never are: Enter on a row does the row's job, as on the bar.
 */
export function tapsRowCaret(row: HTMLElement, event: MouseEvent): boolean {
  if (!row.hasClass("has-caret") || event.detail === 0) return false;
  const target = event.target;
  if (target instanceof Element && target.closest(".goodobsidian-accessory-caret")) return true;
  const box = row.getBoundingClientRect();
  const rtl = row.win.getComputedStyle(row).direction === "rtl";
  return onRowCaret(box.left, box.right, event.clientX, rtl);
}
