/**
 * The pen colours another device's settings bring (discussion #353). A sync
 * (Syncthing, Obsidian Sync with plugin settings on) replaces FineNotes'
 * settings file; Obsidian then calls the plugin's `onExternalSettingsChange`
 * and the settings are read again. An open notebook's bar holds its own copy
 * of the pen rows, and would write it back over the other device's on the
 * next colour picked, so it takes them from the settings read.
 *
 * Pure: no DOM, no Obsidian.
 */

import { recentColorsOf } from "./colors";
import { type PenInks, penInksOf } from "./pen-inks";
import type { SavedPenType } from "./saved-pens";

export interface SyncedPens {
  penInks: PenInks;
  /** The pen in hand's row; absent: the built-in palette. */
  penColors: string[] | undefined;
  recentColors: string[];
}

/** What the bar shows of the settings' pen colours, with `penType` in hand. */
export function syncedPens(
  settings: { penInks?: unknown; penColors?: unknown; recentColors?: unknown },
  penType: string,
): SyncedPens {
  const inks = penInksOf(settings.penInks);
  const own = inks[penType as SavedPenType]?.colors;
  const shared = Array.isArray(settings.penColors)
    ? settings.penColors.filter((c): c is string => typeof c === "string")
    : undefined;
  return {
    penInks: inks,
    penColors: own ? [...own] : shared,
    recentColors: recentColorsOf(settings.recentColors),
  };
}

/**
 * Whether settings read from disk can stand for the plugin's: a sync writes
 * the file in steps, and an empty or half-written read must not reset every
 * setting to its default.
 */
export function usableSettings(raw: unknown): raw is Record<string, unknown> {
  return (
    typeof raw === "object" && raw !== null && !Array.isArray(raw) && Object.keys(raw).length > 0
  );
}
