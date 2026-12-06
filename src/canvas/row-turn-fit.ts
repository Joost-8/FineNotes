/**
 * A row of pages at its zoom floor fits the page being read (`rowPageFloor`),
 * so pages of other shapes (a slide, an A4 page, a page with room beside it)
 * each have their own fit. Turning from one to another used to land at the
 * old page's zoom and re-fit once the view had come to rest: a second motion
 * after the turn (Joost's recording, 2026-12-06). Instead the zoom eases to
 * the new page's fit while the turn carries it into the middle, as one motion.
 *
 * During that motion the row is laid out for whichever of the two fits is the
 * smaller (its pages' slot gap is widest there), so neither neighbour shows on
 * the way, and the zoom stays at or under the floor it is held to, so the gap
 * never starts closing as it does zoomed in (`rowGapAtZoom`). Once the zoom
 * has arrived the row is laid out for the new page's fit, as at rest.
 *
 * PURE: no DOM.
 */

/** How long the turn's zoom and centring take, ms: about a page snap's visible part. */
export const ROW_TURN_FIT_MS = 420;

/** A change of fit smaller than this (0.5 %) is not worth a motion. */
export const ROW_TURN_FIT_EPSILON = 0.005;

/** What a turn to a page of another shape does to the zoom. */
export interface RowTurnFit {
  /** The zoom the turn eases to: the new page's fit. */
  to: number;
  /** The floor the row holds while it moves: the larger fit, so the zoom is never above it. */
  holdFloor: number;
  /** The floor the row's slot gap is laid out for while it moves: the smaller fit. */
  slotFloor: number;
}

/**
 * The fit a turn eases to, or null where the turn needs none: the view is not
 * at the floor (zoomed in, a turn keeps the zoom), or the new page fits at
 * the same zoom (within {@link ROW_TURN_FIT_EPSILON}).
 *
 * `turning`: a swipe came while an earlier turn was still easing, so the zoom
 * is between two fits. The new turn eases on from wherever the zoom is, even
 * to the fit it was already heading for (the swipe ended the earlier turn's
 * centring), never landing and re-fitting after.
 */
export function rowTurnFit(options: {
  zoom: number;
  floor: number;
  targetFloor: number;
  turning?: boolean;
}): RowTurnFit | null {
  const { zoom, floor, targetFloor, turning = false } = options;
  if (!(zoom > 0) || !(floor > 0) || !(targetFloor > 0)) return null;
  if (!Number.isFinite(zoom) || !Number.isFinite(floor) || !Number.isFinite(targetFloor)) {
    return null;
  }
  if (!turning) {
    if (Math.abs(zoom / floor - 1) > 1e-6) return null;
    if (Math.abs(targetFloor / floor - 1) <= ROW_TURN_FIT_EPSILON) return null;
  }
  return {
    to: targetFloor,
    holdFloor: Math.max(zoom, targetFloor),
    slotFloor: Math.min(zoom, targetFloor),
  };
}
