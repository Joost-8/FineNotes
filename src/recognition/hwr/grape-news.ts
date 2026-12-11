/**
 * What Grape's download card says when the download is a new Grape replacing
 * one the writer already used: that a more accurate model is out, and, for a
 * writer who taught the older Grape their handwriting, a second button that
 * downloads it and learns their handwriting again in one go. PURE.
 */

import { t } from "../../i18n/translate";
import { LEARNED_SLOTS, type LearnedSettings, learnedSlot } from "./learned-model";

export interface GrapeNews {
  /** Offer "Download and learn my handwriting" beside Download. */
  learn: boolean;
}

/**
 * Null for a first download (nothing replaced, nothing new to say). Otherwise
 * the card says a new Grape is out; `learn` when a model was learned from an
 * older Grape, none from this one yet, and reading on this device is on.
 * `olderHere`: an older Grape's file is on this device.
 */
export function grapeNews(
  settings: LearnedSettings,
  base: string,
  olderHere: boolean,
): GrapeNews | null {
  const at = LEARNED_SLOTS.findIndex((slot) => slot.base === base);
  if (at <= 0) return null;
  const learnedOlder = LEARNED_SLOTS.slice(0, at).some((slot) => settings[slot.key] !== undefined);
  if (!olderHere && !learnedOlder) return null;
  return {
    learn:
      learnedOlder &&
      settings[LEARNED_SLOTS[at].key] === undefined &&
      settings.handwritingOnDevice !== false,
  };
}

/** Where the Grapes before `base` kept their file, under the plugin's folder. */
export function olderGrapeFiles(base: string): string[] {
  const at = LEARNED_SLOTS.findIndex((slot) => slot.base === base);
  return LEARNED_SLOTS.slice(0, Math.max(at, 0)).map((slot) => slot.model);
}

/** The card's words for a new Grape (`base`). */
export function grapeNewsText(
  base: string,
  size: string,
  host: string,
): { title: string; detail: string; learn: string } {
  return {
    title: t("ai.grape.newTitle"),
    detail: t("ai.grape.newDetail", { version: learnedSlot(base).version, size, host }),
    learn: t("ai.grape.downloadAndLearn"),
  };
}
