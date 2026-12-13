/**
 * "Show when a scribble will erase" (Pen gestures): while the pen is down,
 * the stroke is drawn in a warning colour once lifting it would erase as a
 * scribble. PURE: no DOM, no Obsidian.
 */

import { hexToRgb } from "../model/colors";
import { relativeLuminance } from "../model/cover";

/** How often, ms, a stroke in progress is checked for whether it would erase. */
export const SCRIBBLE_PREVIEW_MS = 80;
/** A check taking longer than this (ms) indicates a slow device; back off the check interval. */
export const SCRIBBLE_SLOW_CHECK_MS = 2;
/** Longest interval (ms) when backing off on a slow device. */
export const SCRIBBLE_MAX_PREVIEW_MS = 250;
/** A stroke that would erase as a scribble is drawn red; a red pen's in blue instead. */
export const SCRIBBLE_WARNING_RED = "#e53935";
export const SCRIBBLE_WARNING_BLUE = "#1e88e5";

/**
 * On an e-ink screen, which shows no colour: a grey for dark ink, black for
 * any lighter ink. Both are among the 16 greys such a panel shows as they
 * are (multiples of 0x11), so the warning is never dithered into noise; red
 * on a black-and-white panel was a grey near any grey pen's.
 */
export const SCRIBBLE_WARNING_EINK_GREY = "#888888";
export const SCRIBBLE_WARNING_EINK_BLACK = "#000000";
/** Ink darker than this (relative luminance) is warned in grey; lighter, in black. */
const EINK_DARK_INK = 0.12;

/**
 * The warning colour for a scribble about to erase: red, unless the pen
 * already writes in a red; on an e-ink screen, a grey or black the pen's
 * ink is not.
 */
export function scribbleWarningColor(penColor: string, eink = false): string {
  const rgb = hexToRgb(penColor);
  if (eink) {
    if (rgb === null) return SCRIBBLE_WARNING_EINK_GREY;
    return relativeLuminance(penColor) < EINK_DARK_INK
      ? SCRIBBLE_WARNING_EINK_GREY
      : SCRIBBLE_WARNING_EINK_BLACK;
  }
  const reddish = rgb !== null && rgb.r >= 150 && rgb.r >= rgb.g * 1.6 && rgb.r >= rgb.b * 1.6;
  return reddish ? SCRIBBLE_WARNING_BLUE : SCRIBBLE_WARNING_RED;
}

/**
 * The answer for the stroke in progress, worked out at most every
 * {@link SCRIBBLE_PREVIEW_MS}: between checks the last answer stands.
 * On slow devices where a check itself takes longer than {@link SCRIBBLE_SLOW_CHECK_MS},
 * the interval backs off (up to {@link SCRIBBLE_MAX_PREVIEW_MS}) so wet frames stay responsive
 * while fast tablets keep the exact 80 ms cadence.
 */
export class ScribblePreviewGate {
  private on = false;
  private at = -Infinity;
  private interval = SCRIBBLE_PREVIEW_MS;

  /** Whether the stroke would erase now; `check` runs only when the last answer is stale. */
  ask(now: number, check: () => boolean, clock?: () => number): boolean {
    if (now - this.at < this.interval) return this.on;
    this.at = now;
    const t0 = clock ? clock() : 0;
    this.on = check();
    if (clock) {
      const elapsed = clock() - t0;
      this.interval =
        elapsed > SCRIBBLE_SLOW_CHECK_MS
          ? Math.min(SCRIBBLE_MAX_PREVIEW_MS, Math.max(SCRIBBLE_PREVIEW_MS, elapsed * 20))
          : SCRIBBLE_PREVIEW_MS;
    }
    return this.on;
  }

  /** A new stroke: the next question is checked afresh. */
  reset(): void {
    this.on = false;
    this.at = -Infinity;
    this.interval = SCRIBBLE_PREVIEW_MS;
  }
}
