/**
 * What a tap and a double tap with two fingers do (discussion #522): undo,
 * or take a tool in hand, as the two dropdowns in Settings › Writing say.
 * Three fingers redo, with as many taps as undo takes.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { ActiveTool } from "../view/toolbar";

/** What a two-finger tap does, as the settings store it. */
export const FINGER_TAP_ACTIONS = [
  "none",
  "undo",
  "redo",
  "last",
  "pen",
  "highlighter",
  "eraser",
  "select",
  "text",
  "shape",
  "pan",
] as const;

export type FingerTapAction = (typeof FINGER_TAP_ACTIONS)[number];

/** The two choices: one tap, and a double one. */
export interface FingerTaps {
  once: FingerTapAction;
  twice: FingerTapAction;
}

/** A stored choice as one, or `fallback` when it is not one. */
export function fingerTapActionOf(value: unknown, fallback: FingerTapAction): FingerTapAction {
  return (FINGER_TAP_ACTIONS as readonly unknown[]).includes(value)
    ? (value as FingerTapAction)
    : fallback;
}

/**
 * The stored double-tap choice. Until 3.1 it was a switch, `fingerTapUndo`:
 * a vault that had it off keeps its double tap doing nothing. The old key is
 * left in the settings file, for a device that has not updated yet.
 */
export function storedDoubleTap(saved: Readonly<Record<string, unknown>>): FingerTapAction {
  const before = saved.fingerTapUndo === false ? "none" : "undo";
  return fingerTapActionOf(saved.twoFingerDoubleTap, before);
}

/**
 * Which taps count: a double one, every single one at once, or both, where a
 * single one waits to see whether a second follows.
 */
export type TapMode = "double" | "single" | "both";

/** How taps of two or of three fingers are told, for these choices. */
export function tapModeOf(taps: FingerTaps, fingers: number): TapMode {
  if (fingers >= 3) return taps.once === "undo" ? "single" : "double";
  if (taps.once === "none") return "double";
  return taps.twice === "none" || taps.twice === taps.once ? "single" : "both";
}

/** What a finished tap does: `count` is 1 for a single one, 2 for a double. */
export function tapActionOf(taps: FingerTaps, fingers: number, count: number): FingerTapAction {
  if (fingers >= 3) return taps.once === "none" && taps.twice === "none" ? "none" : "redo";
  return count === 1 ? taps.once : taps.twice;
}

/** How many taps undo, for the hint that teaches the gesture; 0 when none do. */
export function tapsToUndo(taps: FingerTaps): 0 | 1 | 2 {
  if (taps.once === "undo") return 1;
  return taps.twice === "undo" ? 2 : 0;
}

/**
 * The tool a tap puts in hand: its own, or from that one the tool used
 * `before` it, so the same tap goes there and back. With no tool before, the
 * pen or highlighter in use.
 */
export function tapTool(
  action: Exclude<FingerTapAction, "none" | "undo" | "redo">,
  current: ActiveTool,
  before: ActiveTool | null,
  drawing: ActiveTool,
): ActiveTool {
  return action === "last" || action === current ? (before ?? drawing) : action;
}
