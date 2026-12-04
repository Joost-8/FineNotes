/**
 * When the page in view is read for misspelt and misread words: one waiting
 * check at a time. Each pen lift sets it again for {@link CHECK_QUIET_MS}
 * (`write-hold.ts`) and each pen landing cancels it, so writing on restarts
 * the wait and a word still being written is never read as finished.
 */
/** How long the page in view must stay before it is checked for misread words, ms. */
export const SETTLE_MS = 1500;

export class WordCheckTimer {
  private id: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly run: () => void) {}

  /** Check in `ms`, in place of any check already waiting. */
  in(ms: number): void {
    this.cancel();
    this.id = setTimeout(() => {
      this.id = null;
      this.run();
    }, ms);
  }

  /** A page came into view, or checking was switched on: check once the reader settles on it. */
  settle(): void {
    this.in(SETTLE_MS);
  }

  /** Nothing waits any more. */
  cancel(): void {
    if (this.id !== null) clearTimeout(this.id);
    this.id = null;
  }

  /** Whether a check is waiting. */
  get waiting(): boolean {
    return this.id !== null;
  }
}
