/**
 * When the page in view is read for misspelt and misread words: one waiting
 * check at a time. Each pen lift sets it again for {@link CHECK_QUIET_MS}
 * (`write-hold.ts`) and each pen landing cancels it, so writing on restarts
 * the wait and a word still being written is never read as finished.
 */

/** How long the page in view must stay before it is checked for misread words, ms. */
export const SETTLE_MS = 1500;

/** The timers a window has: the view's own in the app, a fake in tests. */
export type Timers = Pick<Window, "setTimeout" | "clearTimeout">;

export class WordCheckTimer {
  private id = 0;

  constructor(
    private readonly run: () => void,
    private readonly timers: () => Timers = () => window,
  ) {}

  /** Check in `ms`, in place of any check already waiting. */
  in(ms: number): void {
    this.cancel();
    this.id = this.timers().setTimeout(() => {
      this.id = 0;
      this.run();
    }, ms);
  }

  /** A page came into view, or checking was switched on: check once the reader settles on it. */
  settle(): void {
    this.in(SETTLE_MS);
  }

  /** Nothing waits any more. */
  cancel(): void {
    if (this.id !== 0) this.timers().clearTimeout(this.id);
    this.id = 0;
  }

  /** Whether a check is waiting. */
  get waiting(): boolean {
    return this.id !== 0;
  }
}
