/**
 * Where a late stroke was held, for the debug overlay (FineNotes#427: on a
 * Wayland tablet whole strokes came in one move, after the lift).
 *
 * Chromium hands a page its pointer moves once a frame, and at once when the
 * pointer lifts; `pointerrawupdate` is not held for a frame. Read together:
 *
 * - raw events all along, a long wait between frames: the moves waited in the
 *   page, for a frame that did not come.
 * - `late` (an event's own time to its arrival) long, frames short: the stroke
 *   was held before the page. `late` trusts the system's event times.
 * - everything long: the page itself was busy.
 *
 * A pen resting on the glass also makes a long raw wait. It listens only
 * while the overlay is on: raw events cost a wake-up each, and it asks for a
 * frame all through a stroke, which may itself hide a missing one.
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
  /** The window that owes `frame`: a notebook can move to another. */
  private win: Window | null = null;
  private late = 0;
  private readonly hasRaw: boolean;

  constructor(private readonly el: HTMLElement) {
    this.hasRaw = "onpointerrawupdate" in el;
    el.addEventListener("pointerdown", this.onDown, { capture: true, passive: true });
    el.addEventListener("pointerrawupdate", this.onRaw, { capture: true, passive: true });
    el.addEventListener("pointerup", this.onEnd, { capture: true, passive: true });
    el.addEventListener("pointercancel", this.onEnd, { capture: true, passive: true });
  }

  destroy(): void {
    this.win?.cancelAnimationFrame(this.frame);
    this.el.removeEventListener("pointerdown", this.onDown, { capture: true });
    this.el.removeEventListener("pointerrawupdate", this.onRaw, { capture: true });
    this.el.removeEventListener("pointerup", this.onEnd, { capture: true });
    this.el.removeEventListener("pointercancel", this.onEnd, { capture: true });
  }

  /**
   * This stroke's raw events ("-" where there are none to hear) and frames,
   * each as how many and the longest wait between two, and how late its
   * latest event came.
   */
  line(): string {
    const raw = this.hasRaw ? this.raw.text() : "-";
    return `held raw=${raw} frames=${this.frames.text()} late=${Math.round(this.late)}ms`;
  }

  private readonly onDown = (event: PointerEvent): void => {
    if (event.pointerType === "touch") return;
    this.pointer = event.pointerId;
    const now = performance.now();
    this.frames.start(now);
    this.raw.start(now);
    this.late = Math.max(0, now - event.timeStamp);
    this.win?.cancelAnimationFrame(this.frame);
    this.win = this.el.ownerDocument.defaultView;
    this.frame = this.win?.requestAnimationFrame(this.onFrame) ?? 0;
  };

  private readonly onRaw = (event: Event): void => {
    if ((event as PointerEvent).pointerId !== this.pointer) return;
    const now = performance.now();
    this.raw.add(now);
    this.late = Math.max(this.late, now - event.timeStamp);
  };

  private readonly onFrame = (): void => {
    if (this.pointer === null) return;
    this.frames.add(performance.now());
    this.frame = this.win?.requestAnimationFrame(this.onFrame) ?? 0;
  };

  private readonly onEnd = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer) return;
    this.pointer = null;
    const now = performance.now();
    this.frames.close(now);
    this.raw.close(now);
    this.late = Math.max(this.late, now - event.timeStamp);
  };
}
