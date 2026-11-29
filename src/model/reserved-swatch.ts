/**
 * Every swatch in the pen's colour row is replaceable (discussion #353;
 * design ruling 2026-11-29), the reserved ones included: the default colour
 * (Settings › Default colour, black on a fresh install) and the custom
 * colours after it. A colour picked over one of those changes that setting;
 * before, the pick was added at the end of the row and the old colour stayed.
 *
 * Pure: no DOM, no Obsidian.
 */

import { parseHexColor, reservedPenColors, sameColor, uniqueColors } from "./colors";

/** What the bar takes on when a colour is picked over a reserved swatch. */
export interface ReservedSwap {
  /**
   * The settings' colours with the swatch replaced: the default colour first,
   * then the custom ones (`ToolbarOptions.reservedColors`).
   */
  defined: string[];
  /** The row's picked slots to keep. */
  picked: string[];
}

/**
 * The swap for `color` picked from swatch `replace` of `row`, whose reserved
 * slots come from `defined`; null unless `replace` is a reserved swatch and
 * the colour changes.
 *
 * The row's picked slots are kept as they were (without the new colour):
 * kept, they stop a never-edited row topping itself up from the palette,
 * which would bring the replaced colour back as a swatch of its own.
 */
export function reservedSwatchSwap(
  row: readonly string[],
  defined: readonly string[] = [],
  color: string,
  replace?: string,
): ReservedSwap | null {
  const reserved = reservedPenColors(defined);
  const at = replace ? reserved.findIndex((c) => sameColor(c, replace)) : -1;
  const hex = parseHexColor(color);
  if (at < 0 || !hex || sameColor(hex, reserved[at])) return null;
  const all = uniqueColors(defined);
  return {
    defined: all
      .map((c, i) => (i === at ? hex : c))
      .filter((c, i) => i === at || !sameColor(c, hex)),
    picked: row.slice(reserved.length).filter((c) => !sameColor(c, hex)),
  };
}
