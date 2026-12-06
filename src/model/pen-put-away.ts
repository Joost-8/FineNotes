/**
 * Putting a pen type away (PURE): hold a pen in the pen's row and drag it
 * off the pill, and the row closes behind it; on the way its ghost turns
 * into a crossed-out eye. It waits under Hidden pens in the pen menu (a tap
 * on the pen in hand); a tap there takes it, and dragging it from there onto
 * the row, or moving it within the row while in hand, brings it back for
 * good. The list is kept with
 * the settings (`penTypesHidden`), so it holds in every notebook.
 */

/** How far past the pill's edge, CSS px, a held pen has to go to be put away. */
export const PUT_AWAY_PX = 36;

/** A box on screen, as `getBoundingClientRect` gives it. */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Whether a pen dragged to (`x`, `y`) has left the pill far enough to be put away. */
export function offPill(x: number, y: number, pill: ScreenBox, margin = PUT_AWAY_PX): boolean {
  return (
    x < pill.left - margin ||
    x > pill.right + margin ||
    y < pill.top - margin ||
    y > pill.bottom + margin
  );
}

/**
 * The put-away list with `id` added, or `null` when it cannot go: the pen
 * in hand stays (the row would only show it again), and so does the last
 * pen the row has besides it.
 */
export function putAway<T extends string>(
  hidden: readonly T[] | undefined,
  id: T,
  inHand: T,
  shown: readonly T[],
): T[] | null {
  if (id === inHand) return null;
  if (!shown.includes(id)) return null;
  // The row keeps one pen besides the one in hand, or it would go, and a
  // folded pill would lose its way to the pen menu with it.
  if (shown.filter((each) => each !== inHand).length <= 1) return null;
  const now = (hidden ?? []).filter((each) => each !== id);
  return [...now, id];
}

/** The put-away list without `id`, or `null` when `id` was not put away. */
export function bringBack<T extends string>(hidden: readonly T[] | undefined, id: T): T[] | null {
  if (!hidden?.includes(id)) return null;
  return hidden.filter((each) => each !== id);
}

/**
 * The put-away pens in the row's order, for Hidden pens in the pen menu.
 * Only the row's own pen lists them: a pen pinned to the bar or a saved pen
 * has no row to bring one back to (`ownButton`), and a type on the bar as a
 * button of its own (`onBar`) is not the row's to hide.
 */
export function putAwayPens<T extends string>(
  order: readonly T[],
  hidden: readonly T[] | undefined,
  inHand: T,
  ownButton = false,
  onBar: ReadonlySet<T> = new Set(),
): T[] {
  if (ownButton || !hidden || hidden.length === 0) return [];
  return order.filter((id) => id !== inHand && hidden.includes(id) && !onBar.has(id));
}

/**
 * A put-away pen dragged from the pen menu back onto the row, let go in
 * `gap` among the pens the row shows (`shown`, in row order): the put-away
 * list without it, and the order with it standing in that gap. `null` when
 * `id` was not put away.
 */
export function bringBackAt<T extends string>(
  order: readonly T[],
  hidden: readonly T[] | undefined,
  id: T,
  shown: readonly T[],
  gap: number,
): { hidden: T[]; order: T[] } | null {
  const back = bringBack(hidden, id);
  if (!back) return null;
  const rest = shown.filter((each) => each !== id);
  const without = order.filter((each) => each !== id);
  const before = rest[Math.max(0, Math.round(gap))];
  const last = rest[rest.length - 1];
  let at = without.length;
  if (before !== undefined) at = without.indexOf(before);
  else if (last !== undefined) at = without.indexOf(last) + 1;
  if (at < 0) at = without.length;
  return { hidden: back, order: [...without.slice(0, at), id, ...without.slice(at)] };
}
