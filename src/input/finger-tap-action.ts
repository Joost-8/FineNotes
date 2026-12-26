/**
 * What a tap and a double tap with two fingers do, and a double tap with one
 * (discussion #522): undo, or take a tool in hand, as the dropdowns in
 * Settings › Writing say. Three fingers redo, with as many taps as undo takes.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { ActiveTool } from "../view/toolbar";
import { PALM_CONTACT_PX, PEN_QUIET_MS } from "./finger-hold";
import { type PlainTap, SURE_TAP_PEN_QUIET_MS } from "./multi-finger-tap";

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

/**
 * What a one-finger double tap does: fit the page (as ever, and the default),
 * switch Stylus only, or what two fingers can. Stylus only is not in the
 * two-finger lists: a writing hand comes down as two touches or more, so in
 * that mode only a lone finger can be told from it (`stylus-only-tap.ts`).
 */
export const ONE_FINGER_TAP_ACTIONS = ["fit", ...FINGER_TAP_ACTIONS, "stylus"] as const;

export type OneFingerTapAction = (typeof ONE_FINGER_TAP_ACTIONS)[number];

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

/** The stored one-finger choice; anything unknown is the page fit it always was. */
export function oneFingerTapActionOf(value: unknown): OneFingerTapAction {
  return (ONE_FINGER_TAP_ACTIONS as readonly unknown[]).includes(value)
    ? (value as OneFingerTapAction)
    : "fit";
}

/**
 * Whether a one-finger double tap counts: `first` and `second` its taps as they
 * lifted, `pen` when a pen was last on the glass and when it was last seen,
 * hovering included. Fitting the page costs nothing when it was not meant;
 * anything else must not come from the writing hand, so no palm and not just
 * after the pen. Switching Stylus only waits as long as it does while the mode
 * is on (`stylus-only-tap.ts`): a block being zoomed takes fingers in the mode.
 */
export function oneFingerTapCounts(
  action: OneFingerTapAction,
  first: PlainTap,
  second: PlainTap,
  pen: { touch: number | null; seen: number | null },
): boolean {
  if (action === "fit") return true;
  if (Math.max(first.contact ?? 0, second.contact ?? 0) > PALM_CONTACT_PX) return false;
  const [last, quiet] =
    action === "stylus" ? [pen.seen, PEN_QUIET_MS] : [pen.touch, SURE_TAP_PEN_QUIET_MS];
  return last === null || first.t - last >= quiet;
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

/** The choices that take a tool in hand. */
export type ToolTapAction = Exclude<FingerTapAction, "none" | "undo" | "redo">;

/**
 * The tool a tap puts in hand: its own, or from that one the tool used
 * `before` it, so the same tap goes there and back. With no tool before, the
 * pen or highlighter in use.
 */
export function tapTool(
  action: ToolTapAction,
  current: ActiveTool,
  before: ActiveTool | null,
  drawing: ActiveTool,
): ActiveTool {
  return action === "last" || action === current ? (before ?? drawing) : action;
}
