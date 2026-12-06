/**
 * Settings another device brings (discussion #353). A sync (Syncthing,
 * Obsidian Sync with plugin settings on) replaces FineNotes' settings file;
 * Obsidian then calls the plugin's `onExternalSettingsChange` and the
 * settings are read again.
 *
 * - The plugin keeps one settings object for good (`refillSettings`): open
 *   views, the settings tab, the key store and long jobs hold it, and a new
 *   object would leave their later changes out of every save.
 * - A pen change here still waiting to be saved stays over the synced file
 *   (`penSaveKeysOf`), so neither device's change is lost.
 * - A bar keeps its own copies of the per-pen settings and saves them whole,
 *   so it takes the synced ones (`syncToolState`), or its next pick would
 *   write the old ones back.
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

/** The settings the pen's save timer writes (`main.ts`, `LAST_PEN_SAVE_MS`). */
export const PEN_SAVE_KEYS = [
  "penInks",
  "penColors",
  "widthPresets",
  "eraserPresets",
  "penStabilization",
  "lastPen",
] as const;

/** This device's values of {@link PEN_SAVE_KEYS}, to keep over a synced file. */
export function penSaveKeysOf(settings: object): Record<string, unknown> {
  const from = settings as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of PEN_SAVE_KEYS) if (key in from) out[key] = from[key];
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * `target` holding exactly `fresh`'s settings, with `local` over them, and
 * returned. A nested record both hold (the API keys) is refilled in place
 * too, for whoever kept a reference to it.
 */
export function refillSettings<T extends object>(
  target: T,
  fresh: T,
  local: Record<string, unknown> = {},
): T {
  const into = target as Record<string, unknown>;
  const next = { ...(fresh as Record<string, unknown>), ...local };
  for (const key of Object.keys(into)) if (!(key in next)) delete into[key];
  for (const [key, value] of Object.entries(next)) {
    const held = into[key];
    if (isRecord(held) && isRecord(value) && held !== value) {
      for (const inner of Object.keys(held)) delete held[inner];
      Object.assign(held, value);
    } else into[key] = value;
  }
  return target;
}

/** The fields of a bar's state that it saves whole, besides the colours. */
const BAR_COPIES = [
  "widthPresets",
  "eraserPresets",
  "penTypeOrder",
  "penTypesHidden",
  "penStabilization",
] as const;

/**
 * Bring `state` (a bar's) up to `fresh` (the same bar state made from the
 * synced settings) for everything it saves whole; the colour rows follow
 * the pen in hand. True when anything changed, so an unchanged bar is left
 * alone mid-gesture.
 */
export function syncToolState<T extends object>(
  state: T,
  fresh: T,
  settings: { penInks?: unknown; penColors?: unknown; recentColors?: unknown },
  penType: string,
): boolean {
  const now = state as Record<string, unknown>;
  const made = fresh as Record<string, unknown>;
  const next: Record<string, unknown> = { ...syncedPens(settings, penType) };
  for (const key of BAR_COPIES) if (key in made) next[key] = made[key];
  const changed = Object.entries(next).some(
    ([key, value]) => JSON.stringify(now[key]) !== JSON.stringify(value),
  );
  if (changed) Object.assign(now, next);
  return changed;
}
