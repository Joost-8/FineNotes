/**
 * The default colour's swatch in the pen's colour row is replaceable like
 * the others (discussion #353; design ruling 2026-11-29). It is the row's
 * first reserved slot, the colour Settings › Default colour names, so a
 * colour picked over it becomes the default colour; before, the pick was
 * added at the end of the row and black stayed.
 *
 * Pure: no DOM, no Obsidian.
 */

import { parseHexColor, reservedPenColors, sameColor } from "./colors";

/**
 * The new default colour when `picked` was chosen in the picker opened from
 * the default colour's swatch (`replace`, the first of `reserved`); null for
 * any other swatch, or when nothing changes.
 */
export function newDefaultColor(
  reserved: readonly string[],
  picked: string,
  replace?: string,
): string | null {
  const current = reserved[0];
  if (!current || !replace || !sameColor(replace, current)) return null;
  const hex = parseHexColor(picked);
  if (!hex || sameColor(hex, current)) return null;
  return hex;
}

/**
 * The row's picked slots to keep once the default colour's swatch became
 * `color`: the row as it was, after its reserved slots, without `color`.
 * Kept, they stop the row topping itself up from the palette, which would
 * bring the replaced black back as a swatch of its own.
 */
export function pickedAfterNewDefault(
  row: readonly string[],
  reservedCount: number,
  color: string,
): string[] {
  return row.slice(reservedCount).filter((c) => !sameColor(c, color));
}

/** `reserved` with its first slot, the default colour, set to `color`. */
export function withDefaultColor(reserved: readonly string[], color: string): string[] {
  return [color, ...reserved.slice(1).filter((c) => !sameColor(c, color))];
}

/** What the bar takes on when a colour is picked over the default colour's swatch. */
export interface DefaultSwap {
  color: string;
  /** The settings' colours as the bar holds them (`ToolbarOptions.reservedColors`). */
  defined: string[];
  /** The row's picked slots to keep. */
  picked: string[];
}

/**
 * The swap for `color` picked from swatch `replace` of `row`, whose reserved
 * slots come from `defined` (the default colour, then the custom ones); null
 * unless `replace` is the default colour's swatch and the colour changes.
 */
export function defaultSwatchSwap(
  row: readonly string[],
  defined: readonly string[] = [],
  color: string,
  replace?: string,
): DefaultSwap | null {
  const reserved = reservedPenColors(defined);
  const fresh = newDefaultColor(reserved, color, replace);
  if (!fresh) return null;
  return {
    color: fresh,
    defined: withDefaultColor(defined, fresh),
    picked: pickedAfterNewDefault(row, reserved.length, fresh),
  };
}
