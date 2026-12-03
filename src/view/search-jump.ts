/**
 * Going to a search result takes a while (the page's text is read before
 * its words can be lit), and only the result pressed last may move the
 * view: an earlier one finishing late flew it back (discussion #400).
 * Touching or scrolling the page ends it too: the view is the reader's then.
 *
 * No Obsidian.
 */

/** How long a jump that has finished may still be gliding, ms (`GLIDE_MS`, with room). */
const STILL_GLIDING_MS = 600;

export class SearchJump {
  private live: AbortController | null = null;
  private target = -1;
  private ended = -Infinity;

  /**
   * A jump to page `index` starts, and any before it is over. `alive` says
   * whether it is still the one wanted; `moving`, that the view may still
   * be on its way to another page, so the page it shows now is not where it
   * is going.
   */
  begin(
    index: number,
    surfaceEl: HTMLElement,
    time = performance.now(),
  ): { alive: () => boolean; moving: boolean } {
    const moving =
      this.target !== index && (this.live !== null || time - this.ended < STILL_GLIDING_MS);
    this.live?.abort();
    const jump = new AbortController();
    this.live = jump;
    this.target = index;
    const stop = (): void => {
      if (this.live === jump) this.cancel();
    };
    for (const type of ["pointerdown", "wheel"] as const) {
      surfaceEl.addEventListener(type, stop, {
        capture: true,
        passive: true,
        signal: jump.signal,
      });
    }
    return { alive: () => !jump.signal.aborted, moving };
  }

  /** The jump is over: it arrived, or it is not wanted any more. */
  cancel(time = performance.now()): void {
    if (!this.live) return;
    this.live.abort();
    this.live = null;
    this.ended = time;
  }
}
