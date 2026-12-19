/**
 * A pen's ink without waiting for the screen's frames (FineNotes#427: on a
 * Linux tablet under Wayland whole words came in after the lift).
 *
 * Chromium holds a page's `pointermove`s for its next frame and hands them
 * over, all in one, when the pointer lifts; the ink is drawn on a frame too.
 * Where frames stop coming while a pen writes, nothing shows until then.
 * That they do stop on the reporter's desktop is inferred, not measured. So
 * on Linux computers:
 *
 * - a pen's stroke is taken from `pointerrawupdate`, which waits for no frame
 *   and carries the same samples ({@link RawStroke});
 * - ink whose frame is late is drawn at once ({@link FrameWait}).
 *
 * Where frames do come, the second never happens and the first changes only
 * how many events a stroke arrives in.
 *
 * PURE: no DOM, no Obsidian.
 */

/** The parts of Obsidian's `Platform` read here. */
export interface FramelessPlatform {
  isLinux: boolean;
  isMobile: boolean;
}

/** Whether a pen's ink is not left to the screen's frames. Android calls itself Linux too: not there. */
export function writesFrameless(platform: FramelessPlatform): boolean {
  return platform.isLinux && !platform.isMobile;
}

/** Which of a stroke's two streams of moves counts: the raw one from its first event on. */
export class RawStroke {
  private pointer: number | null = null;

  /** A stroke began, or ended. */
  reset(): void {
    this.pointer = null;
  }

  /** A raw move of the pen that writes: from here on its `pointermove`s only repeat it. */
  hear(pointerId: number): void {
    this.pointer = pointerId;
  }

  /** Whether a `pointermove` of this pointer brings nothing new. */
  repeats(pointerId: number): boolean {
    return this.pointer === pointerId;
  }
}

/** A frame this late (ms) is not waited for: two of a 60 Hz screen's, and a little. */
export const LATE_FRAME_MS = 40;

/** How long ago the frame that is to draw the ink was asked for. */
export class FrameWait {
  private since = 0;
  private drawn = 0;

  constructor(private readonly on: boolean) {}

  /** A frame was asked for at `now`. */
  asked(now: number): void {
    this.since = now;
  }

  /** Whether the frame asked for is late at `now`, where that is watched. */
  late(now: number): boolean {
    return this.on && now - this.since >= LATE_FRAME_MS;
  }

  /** The ink was drawn at `now` without its frame; the next is waited for from here. */
  drew(now: number): void {
    this.since = now;
    this.drawn += 1;
  }

  /** For the debug overlay: how often a frame was not waited for; nothing where that is not watched. */
  hud(): string {
    return this.on ? ` unframed=${this.drawn}` : "";
  }
}
