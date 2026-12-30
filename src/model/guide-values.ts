/**
 * The numbers of the writing guides' look as a person sets them (PURE):
 * spacing in millimetres, thickness, opacity in percent. Each is a slider in
 * whole steps and a number that can be typed between them (discussion #634:
 * spacing went by whole page px, so 5.0 mm could not be chosen).
 */

import { mmToPage, pageToMm } from "./units";

export type GuideValueKey = "spacing" | "thickness" | "opacity";

export interface GuideValue {
  /** The slider's ends and step, and the ends a typed number is held to. */
  min: number;
  max: number;
  step: number;
  /** Decimals always shown, and the most that are kept of a typed number. */
  shown: number;
  kept: number;
  /** What stands after the number. */
  unit: string;
  /** The stored value as this number, and back. */
  of: (stored: number) => number;
  stored: (value: number) => number;
}

const same = (value: number): number => value;

export const GUIDE_VALUES: Readonly<Record<GuideValueKey, GuideValue>> = {
  // 8 to 128 page px, the range the guides always had, to a tenth of a mm.
  spacing: {
    min: 1.6,
    max: 26.3,
    step: 0.1,
    shown: 1,
    kept: 2,
    unit: "mm",
    of: pageToMm,
    stored: mmToPage,
  },
  thickness: { min: 0.5, max: 3, step: 0.1, shown: 1, kept: 2, unit: "", of: same, stored: same },
  opacity: {
    min: 5,
    max: 60,
    step: 1,
    shown: 0,
    kept: 0,
    unit: "%",
    of: (stored) => stored * 100,
    stored: (value) => value / 100,
  },
};

/** `value` as its field shows it: "5.0", and "6.35" where the tenth is not the whole of it. */
export function guideValueText(key: GuideValueKey, value: number): string {
  const { shown, kept } = GUIDE_VALUES[key];
  const exact = value.toFixed(kept);
  const short = value.toFixed(shown);
  return Number(exact) === Number(short) ? short : exact;
}

/**
 * A typed number (`5`, `5.0`, `5,0`, with or without its unit), held to the
 * range; `null` when it is no number.
 */
export function typedGuideValue(key: GuideValueKey, text: string): number | null {
  const { min, max, kept } = GUIDE_VALUES[key];
  const match = /^(\d+(?:[.,]\d*)?|[.,]\d+)\s*(?:mm|%)?$/i.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  return Math.min(max, Math.max(min, Number(value.toFixed(kept))));
}
