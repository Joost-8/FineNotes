/**
 * The pen pill's colour row as geometry (PURE): where it fades, how far it
 * scrolls to show a swatch, which place a held swatch is over, and when it
 * has been dragged off the pill (which removes it, as an app leaves the
 * Dock). `swatch-drag.ts` is the input and the drawing.
 */

/** A box in client px. */
export interface ClientBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far past the pill a held swatch must be let go to leave the row, CSS px. */
export const OFF_BAR_PX = 28;

/** Whether a swatch let go at (`x`, `y`) has left the pill `bar`. */
export function offBar(bar: ClientBox, x: number, y: number, margin = OFF_BAR_PX): boolean {
  return (
    x < bar.left - margin ||
    x > bar.right + margin ||
    y < bar.top - margin ||
    y > bar.bottom + margin
  );
}

/** A point in client px, less how far its row is scrolled. */
export interface SlotPoint {
  x: number;
  y: number;
}

/** The place nearest (`x`, `y`) among `slots`, in a row, a column or a grid; -1 with none. */
export function nearestSlot(slots: readonly SlotPoint[], x: number, y: number): number {
  let best = -1;
  let least = Infinity;
  slots.forEach((slot, i) => {
    const d = Math.hypot(slot.x - x, slot.y - y);
    if (d < least) {
      least = d;
      best = i;
    }
  });
  return best;
}

/** How close to a scrolled row's end a held swatch scrolls it, CSS px. */
export const EDGE_SCROLL_PX = 24;

/** How far a frame scrolls a row under a swatch held at `at`, its box `start`..`end`: towards the end it is at. */
export function edgeScroll(at: number, start: number, end: number, step = 5): number {
  // A row too short for two ends scrolls by neither.
  if (end - start < EDGE_SCROLL_PX * 3) return 0;
  if (at < start + EDGE_SCROLL_PX) return -step;
  if (at > end - EDGE_SCROLL_PX) return step;
  return 0;
}

/** Which ends of a scrolled row hide more colours, and so fade. Half a px is rounding. */
export function hiddenEnds(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
): { start: boolean; end: boolean } {
  return {
    start: scrollLeft > 0.5,
    end: scrollLeft + clientWidth < scrollWidth - 0.5,
  };
}

/**
 * The scroll that shows the item at [`itemLeft`, `itemLeft + itemWidth`]
 * (offsets inside the row) with as little movement as possible, keeping
 * `inset` px clear of a faded edge. Unchanged when it already shows.
 */
export function scrollToShow(
  scrollLeft: number,
  clientWidth: number,
  itemLeft: number,
  itemWidth: number,
  inset = 0,
): number {
  const start = itemLeft - inset;
  const end = itemLeft + itemWidth + inset;
  if (start < scrollLeft) return Math.max(0, start);
  if (end > scrollLeft + clientWidth) return end - clientWidth;
  return scrollLeft;
}

/**
 * Where an arrow on a row's cut end scrolls it (`dir` -1 back, 1 on): by
 * what shows, less the two faded `inset`s, so the item cut at the far end
 * comes in whole; never past either end.
 */
export function pageScroll(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
  dir: -1 | 1,
  inset = 0,
): number {
  const step = Math.max(1, clientWidth - 2 * inset);
  const max = Math.max(0, scrollWidth - clientWidth);
  return Math.min(max, Math.max(0, scrollLeft + dir * step));
}
