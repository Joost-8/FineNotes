/**
 * Which part of the bar a button carried in Customize toolbar is over, when
 * the bar may stand on several lines (`toolbar.ts`, `wrapForEditing`).
 *
 * PURE: no DOM, no Obsidian.
 */

/** A box on screen, in CSS px. */
export interface BarBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far (`x`, `y`) is from `box`, 0 inside it. */
export function boxDistance(box: BarBox, x: number, y: number): number {
  const dx = Math.max(box.left - x, 0, x - box.right);
  const dy = Math.max(box.top - y, 0, y - box.bottom);
  return Math.hypot(dx, dy);
}

/** The number of the box nearest (`x`, `y`), the first of two as near; -1 for none. */
export function nearestBox(boxes: readonly BarBox[], x: number, y: number): number {
  let best = -1;
  let least = Infinity;
  boxes.forEach((box, i) => {
    const distance = boxDistance(box, x, y);
    if (distance < least) {
      best = i;
      least = distance;
    }
  });
  return best;
}

/**
 * Whether opening a gap changed the lines the bar's zones stand on: a zone
 * moved to another line, left the bar, or ran into the next one. `before`
 * and `after` are the zones' boxes in order; `right` is the bar's right edge.
 */
export function gapBreaksLines(
  before: readonly BarBox[],
  after: readonly BarBox[],
  right: number,
): boolean {
  return after.some((box, i) => {
    const was = before[i];
    if (was && Math.abs(was.top - box.top) > 1) return true;
    if (box.right > right + 0.5) return true;
    const next = after[i + 1];
    return next !== undefined && next.top < box.bottom && next.left < box.right - 0.5;
  });
}
