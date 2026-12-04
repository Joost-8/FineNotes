/**
 * A press held still past the lift: on Home a hold lifts an item to drag
 * it, and holding it still a while longer picks it instead (Joost,
 * 2026-12-04: "maintain it more then u get the selection menu"). Moving the
 * lifted item past {@link REST_SLOP_PX} makes it a drag for good.
 *
 * Pure: the caller runs the timer and passes the times and points.
 */

/** From the press going down, how long it must stay still to pick, ms. */
export const PICK_MS = 900;
/** How far a resting press may drift and still be resting, px. */
export const REST_SLOP_PX = 10;

export class HoldRest {
  private from: { x: number; y: number; at: number } | null = null;

  /** The press went down at (`x`, `y`) at `now`. */
  start(x: number, y: number, now: number): void {
    this.from = { x, y, at: now };
  }

  /** It moved: too far, and it will not pick any more. */
  move(x: number, y: number): void {
    const from = this.from;
    if (from && Math.hypot(x - from.x, y - from.y) > REST_SLOP_PX) this.from = null;
  }

  /** It ended, or became something else. */
  stop(): void {
    this.from = null;
  }

  /** Whether it is still resting where it went down. */
  get resting(): boolean {
    return this.from !== null;
  }

  /** ms from `now` until it picks, or `null` once it has moved or stopped. */
  dueIn(now: number): number | null {
    return this.from ? Math.max(0, this.from.at + PICK_MS - now) : null;
  }
}
