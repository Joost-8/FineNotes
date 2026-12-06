/**
 * Long work done a slice at a time (FineNotes#275). Work written as a
 * generator yields where it may stop for a moment; run whole it is a plain
 * function (`finish`), run in the background it gives the event loop back
 * every few milliseconds (`runSliced`), so a pen that lands meanwhile is
 * heard at once. On an iPad before iPadOS 18.2 a main-thread stall during a
 * stroke is ink lost (ipad-input.md, 2026-10-01).
 *
 * PURE: the pause is passed in (no timers here); the clock may be.
 */

/** Work that yields where it may stop, and returns its result. */
export type Steps<T> = Generator<unknown, T, unknown>;

/** Run `steps` to the end at once. */
export function finish<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** Main-thread work between two pauses, ms: a 120 Hz Pencil samples every 8. */
export const SLICE_MS = 6;

export interface SliceOptions {
  /** Checked at each pause: true to give the work up. */
  stop?: () => boolean;
  sliceMs?: number;
  now?: () => number;
  /** Lets the event loop in: a timer of the window or worker the work runs in. */
  pause: () => Promise<void>;
}

/**
 * Run `steps` a slice at a time, the event loop let in between: the result,
 * or null when `stop` said to give up at a pause.
 */
export async function runSliced<T>(
  steps: Steps<T>,
  options: SliceOptions,
): Promise<{ value: T } | null> {
  const now = options.now ?? (() => performance.now());
  const { pause } = options;
  const sliceMs = options.sliceMs ?? SLICE_MS;
  let end = now() + sliceMs;
  for (;;) {
    const step = steps.next();
    if (step.done) return { value: step.value };
    if (now() < end) continue;
    await pause();
    if (options.stop?.()) return null;
    end = now() + sliceMs;
  }
}
