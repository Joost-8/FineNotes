/**
 * Where a late stroke was held, for the debug overlay (FineNotes#427: on a
 * Wayland tablet whole strokes came in one move, after the lift).
 *
 * Chromium hands a page its pointer moves once a frame, and at once when the
 * pointer lifts. So a stroke in one late move was held either before the page
 * (the window system, the browser) or in the page, waiting for a frame that
 * did not come. `pointerrawupdate` is not held for a frame, so the two tell
 * apart: raw events all along but a long gap between frames is the second.
 *
 * It listens only while the overlay is on: raw events cost a wake-up each.
 */

/** Counts a stroke's arrivals by the clock on arrival. PURE. */
export class ArrivalGaps {
  private count = 0;
  private longest = 0;
  private last = 0;

  start(now: number): void {
    this.count = 0;
    this.longest = 0;
    this.last = now;
  }

  add(now: number): void {
    this.count += 1;
    this.close(now);
  }

  /** The stroke ended: the wait since the last arrival counts too. */
  close(now: number): void {
    this.longest = Math.max(this.longest, now - this.last);
    this.last = now;
  }

  text(): string {
    return `${this.count}/${Math.round(this.longest)}ms`;
  }
}

export class HeldInput {
  private readonly frames = new ArrivalGaps();
  private readonly raw = new ArrivalGaps();
  private pointer: number | null = null;
  private frame = 0;
  private readonly win: Window;

  constructor(private readonly el: HTMLElement) {
    this.win = el.ownerDocument.defaultView ?? window;
    el.addEventListener("pointerdown", this.onDown, { capture: true, passive: true });
    el.addEventListener("pointerrawupdate", this.onRaw, { capture: true, passive: true });
    el.addEventListener("pointerup", this.onEnd, { capture: true, passive: true });
    el.addEventListener("pointercancel", this.onEnd, { capture: true, passive: true });
  }

  destroy(): void {
    this.win.cancelAnimationFrame(this.frame);
    this.el.removeEventListener("pointerdown", this.onDown, { capture: true });
    this.el.removeEventListener("pointerrawupdate", this.onRaw, { capture: true });
    this.el.removeEventListener("pointerup", this.onEnd, { capture: true });
    this.el.removeEventListener("pointercancel", this.onEnd, { capture: true });
  }

  /** This stroke's raw events and frames, each as how many and the longest wait between two. */
  line(): string {
    return `held raw=${this.raw.text()} frames=${this.frames.text()}`;
  }

  private readonly onDown = (event: PointerEvent): void => {
    if (event.pointerType === "touch") return;
    this.pointer = event.pointerId;
    const now = performance.now();
    this.frames.start(now);
    this.raw.start(now);
    this.win.cancelAnimationFrame(this.frame);
    this.frame = this.win.requestAnimationFrame(this.onFrame);
  };

  private readonly onRaw = (event: Event): void => {
    if ((event as PointerEvent).pointerId === this.pointer) this.raw.add(performance.now());
  };

  private readonly onFrame = (): void => {
    if (this.pointer === null) return;
    this.frames.add(performance.now());
    this.frame = this.win.requestAnimationFrame(this.onFrame);
  };

  private readonly onEnd = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer) return;
    this.pointer = null;
    const now = performance.now();
    this.frames.close(now);
    this.raw.close(now);
  };
}
