/**
 * Where a table's bar and its fill panel go. The panel: above the table's bar, else below the
 * table, so the rows being coloured stay in sight; else right under the bar.
 * The custom colour is much taller than the swatches, so where nothing holds
 * it whole its colour square gives way, then the panel takes its low layout,
 * two columns wide (an iPad's keyboard in landscape leaves some 250 px). At
 * last it lies over the bar: its foot, where the colour is taken, is always
 * in sight.
 *
 * Pure: no DOM, no Obsidian.
 */

export interface FillPanelRoom {
  /** What can be seen, from under the toolbar to the top of the keyboard, client px. */
  top: number;
  end: number;
  barTop: number;
  barHeight: number;
  /** From the bar's top to the table's foot; 0 with the bar under the cell. */
  foot: number;
  /** The panel's height with nothing given way, and how much of it can. */
  height: number;
  give: number;
}

export interface FillPanelSpot {
  /** From the bar's top, px. */
  top: number;
  /** How much lower the colour square is drawn, px. */
  less: number;
  /** Below the table: it follows the table's foot. */
  underTable: boolean;
  /** It lies over the bar: there is no room beside it. */
  covers: boolean;
}

/** The panel's gap to the bar, the table and the view's edge, CSS px. */
export const FILL_PANEL_GAP_PX = 6;

export function placeFillPanel(at: FillPanelRoom): FillPanelSpot {
  const gap = FILL_PANEL_GAP_PX;
  const { barTop, foot, height } = at;
  const spots = [
    { room: barTop - at.top, below: null, underTable: false },
    ...(foot > 0 ? [{ room: at.end - (barTop + foot), below: foot, underTable: true }] : []),
    { room: at.end - (barTop + at.barHeight), below: at.barHeight, underTable: false },
  ].map((spot) => ({ ...spot, room: spot.room - 2 * gap }));
  const spot =
    spots.find(({ room }) => room >= height) ?? spots.find(({ room }) => room >= height - at.give);
  if (spot) {
    const less = Math.max(0, height - spot.room);
    const top = spot.below === null ? -(height - less) - gap : spot.below + gap;
    return { top, less, underTable: spot.underTable, covers: false };
  }
  const less = Math.min(at.give, Math.max(0, height - (at.end - at.top - 2 * gap)));
  return { top: at.end - gap - (height - less) - barTop, less, underTable: false, covers: true };
}

/** `low`: the low layout's height, `null` where the view is too narrow for it. */
export function chooseFillPanel(
  at: FillPanelRoom,
  low: () => number | null,
): FillPanelSpot & { low: boolean } {
  const tall = placeFillPanel(at);
  const height = tall.covers ? low() : null;
  if (height === null) return { ...tall, low: false };
  return { ...placeFillPanel({ ...at, height, give: 0 }), low: true };
}

/** The bar's room to the view's right edge, CSS px. */
const BAR_EDGE_PX = 8;

/** The bar starts at the table's left edge, or further left so that its last button is in sight. */
export function barLeft(tableLeft: number, viewRight: number, width: number): number {
  const last = viewRight - width - BAR_EDGE_PX;
  // A table panned out of sight takes its bar along.
  return Math.max(0, tableLeft < viewRight ? Math.min(tableLeft, last) : tableLeft);
}
