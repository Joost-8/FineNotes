/**
 * A pen over paper that a finger scrolls: the pen writes, the finger scrolls.
 *
 * Such paper says `touch-action: pan-y`, which means the pen as well as the
 * finger: Chromium takes a pen's downward stroke for a scroll and ends it in
 * `pointercancel` (#644, a pen display on Windows). Cancelling the pen's touch
 * events keeps the stroke. Safari marks those events (`touchType`,
 * `stylus-touch.ts`); Chromium does not, but it sends them right after the
 * pen's `pointerdown`, on a computer without a touch screen too.
 *
 * Pure: `view/pen-scroll-guard.ts` listens.
 */

/** What a touch landed on: the paper, something to tap or type in, or what scrolls by itself (a tall menu, a full text box). */
export type TouchSpot = "paper" | "control" | "scroller";

/** Which pens are on the glass, and so which touch events are not a scroll. */
export class PenContact {
  private readonly pens = new Set<number>();
  private lastDown = "";

  down(pointerId: number, pointerType: string): void {
    this.lastDown = pointerType;
    if (pointerType === "pen") this.pens.add(pointerId);
  }

  /** The pointer lifted or was cancelled. */
  end(pointerId: number): void {
    this.pens.delete(pointerId);
  }

  /**
   * Whether to cancel a touch event of `type` with `touches` contacts on the
   * glass. While a pen is down that is every one, the resting hand's too.
   */
  cancels(type: string, touches: number, spot: TouchSpot): boolean {
    // A finger landing alone: a pen still counted here lifted unheard.
    if (type === "touchstart" && touches === 1 && this.lastDown === "touch") this.pens.clear();
    if (this.pens.size === 0 || spot === "scroller") return false;
    // A control needs the click its touchstart makes; a drag from it is still no scroll.
    return type === "touchmove" || (type === "touchstart" && spot === "paper");
  }
}
