/**
 * Putting a pen type away (PURE): hold a pen in the pen's row and drag it
 * off the pill, and the row closes behind it. It waits under More pens in
 * the pen menu (a tap on the pen in hand); a tap there takes it, and moving
 * it within the row again brings it back for good. The list is kept with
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

/** The put-away pens in the row's order, for More pens in the pen menu. */
export function putAwayPens<T extends string>(
  order: readonly T[],
  hidden: readonly T[] | undefined,
  inHand: T,
): T[] {
  if (!hidden || hidden.length === 0) return [];
  return order.filter((id) => id !== inHand && hidden.includes(id));
}
