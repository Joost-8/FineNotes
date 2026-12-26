/**
 * The pen pill's row of colours. Every colour in it can be moved, replaced
 * and deleted (discussions #353 and #523), the settings' own included: the
 * default colour and the custom colours, which join every pen's row.
 *
 * How a row is stored (`penInks[…].colors`, `penColors`), so that rows saved
 * before #523 read exactly as they did:
 * - a settings colour the list does not name stands at the front of the row;
 * - one the list does name stands where the list has it (it was moved);
 * - `-#rrggbb` says a settings colour was deleted from this pen's row. An
 *   older FineNotes does not read that as a colour, and shows it again.
 *
 * Pure: no DOM, no Obsidian.
 */

import { parseHexColor, sameColor, uniqueColors } from "./colors";
import type { PenInks } from "./pen-inks";

/** Colours the pen's row holds before it is first edited (it shows six at a time; styles.css). */
export const PEN_ROW_SIZE = 5;

/** The most colours a pen type's row holds, the settings' included; more scroll. */
export const PEN_ROW_MAX = 24;

/** The most settings colours that join a row: one less than a new row holds. */
const SETTINGS_COLORS_MAX = PEN_ROW_SIZE - 1;

/** The settings' colours that join the pen's row: the default ink colour, then the custom ones. */
export function settingsPenColors(defined: readonly unknown[]): string[] {
  return uniqueColors(defined).slice(0, SETTINGS_COLORS_MAX);
}

/** The colour an entry of a stored row says was deleted from it, or null. */
function deletedColor(entry: unknown): string | null {
  return typeof entry === "string" && entry.startsWith("-") ? parseHexColor(entry.slice(1)) : null;
}

/** A stored row, cleaned: its colours, then its deleted settings colours, each once. */
export function storedRowOf(raw: readonly unknown[]): string[] {
  const deleted = uniqueColors(raw.map(deletedColor)).slice(0, PEN_ROW_MAX);
  return [...uniqueColors(raw).slice(0, PEN_ROW_MAX), ...deleted.map((c) => `-${c}`)];
}

/**
 * The colours the row shows, at most {@link PEN_ROW_MAX}. A row never edited
 * (`stored` absent) is topped up from `fill` (the built-in palette) to
 * {@link PEN_ROW_SIZE}; a stored one is not, so a deleted colour stays away.
 */
export function readPenRow(
  defined: readonly unknown[],
  stored: readonly unknown[] | undefined,
  fill: readonly string[],
): string[] {
  const settings = settingsPenColors(defined);
  if (!Array.isArray(stored)) return uniqueColors([...settings, ...fill]).slice(0, PEN_ROW_SIZE);
  const own = uniqueColors(stored);
  const deleted = uniqueColors(stored.map(deletedColor));
  const front = settings.filter((c) => !own.includes(c) && !deleted.includes(c));
  const row = [...front, ...own].slice(0, PEN_ROW_MAX);
  // A row is never empty: the pen writes with something.
  return row.length > 0 ? row : settings.slice(0, 1);
}

/**
 * `row` as it is stored. Settings colours still at its front, in their order,
 * are left out: they keep following the settings.
 */
export function storePenRow(defined: readonly unknown[], row: readonly string[]): string[] {
  const settings = settingsPenColors(defined);
  const colors = uniqueColors(row);
  const kept = settings.filter((c) => colors.includes(c));
  const inFront = kept.every((c, i) => colors[i] === c);
  const deleted = settings.filter((c) => !colors.includes(c)).map((c) => `-${c}`);
  return [...(inFront ? colors.slice(kept.length) : colors), ...deleted];
}

/**
 * The row once `color` is chosen. A colour already in it changes nothing, so
 * a pick stays where it is. `replace` is the swatch whose picker chose it,
 * which is changed in place, as GoodNotes edits the swatch it opened from.
 * Otherwise the new colour joins the end, as GoodNotes' "+" adds one, unless
 * the row is full.
 */
export function pickPenColor(row: readonly string[], color: string, replace?: string): string[] {
  const hex = parseHexColor(color);
  if (!hex || row.includes(hex)) return [...row];
  if (replace && row.some((c) => sameColor(c, replace))) {
    return row.map((c) => (sameColor(c, replace) ? hex : c));
  }
  return row.length < PEN_ROW_MAX ? [...row, hex] : [...row];
}

/** Whether `color` can leave `row`: any of its colours but the last one left. */
export function removablePenColor(row: readonly string[], color: string): boolean {
  return row.length > 1 && row.some((c) => sameColor(c, color));
}

/** `row` without `color`, unless that is the only colour in it. */
export function removePenColor(row: readonly string[], color: string): string[] {
  return removablePenColor(row, color) ? row.filter((c) => !sameColor(c, color)) : [...row];
}

/**
 * `row` with the colours `shown` put in that order, each in a slot one of
 * them held: a pill too short for the whole row shows some of it, and the
 * colours it does not show stay where they are. A colour not in the row is
 * passed over.
 */
export function reorderPenColors(row: readonly string[], shown: readonly string[]): string[] {
  const order = uniqueColors(shown).filter((c) => row.some((r) => sameColor(r, c)));
  let next = 0;
  return row.map((c) => (order.some((o) => sameColor(o, c)) ? order[next++] : c));
}

/**
 * The colour to write with once `color` leaves `row`: the swatch before it,
 * or after it when it was first; null when it was the only one.
 */
export function colorAfterRemoving(row: readonly string[], color: string): string | null {
  const at = row.findIndex((c) => sameColor(c, color));
  if (at < 0) return null;
  return row[at - 1] ?? row[at + 1] ?? null;
}

/** What the bar takes on when a colour is picked over one of the settings' colours. */
export interface SettingsSwap {
  /** The settings' colours with it replaced: the default colour first, then the custom ones. */
  defined: string[];
  /** The row, the new colour in the old one's place. */
  row: string[];
}

/**
 * The swap for `color` picked from swatch `replace` of `row`; null unless
 * `replace` is one of the settings' colours and the colour changes. Picking
 * over one changes that setting (design ruling 2026-11-29), and so the other
 * pens' rows too ({@link swapInInks}).
 */
export function settingsSwatchSwap(
  row: readonly string[],
  defined: readonly string[] = [],
  color: string,
  replace?: string,
): SettingsSwap | null {
  const hex = parseHexColor(color);
  const old = replace ? settingsPenColors(defined).find((c) => sameColor(c, replace)) : undefined;
  if (!old || !hex || hex === old) return null;
  return { defined: swapped(uniqueColors(defined), old, hex), row: swapped(row, old, hex) };
}

/** `list` with `to` in the place of `from`, and nowhere else. */
function swapped(list: readonly string[], from: string, to: string): string[] {
  if (!list.includes(from)) return [...list];
  return list.filter((c) => c !== to).map((c) => (c === from ? to : c));
}

/**
 * Every pen type's stored row once settings colour `from` became `to`: where
 * a row placed or deleted the old one, that now goes for the new one.
 */
export function swapInInks(inks: PenInks, from: string, to: string): PenInks {
  const old = parseHexColor(from);
  const hex = parseHexColor(to);
  if (!old || !hex) return inks;
  const out: PenInks = { ...inks };
  for (const [type, ink] of Object.entries(inks) as [keyof PenInks, PenInks[keyof PenInks]][]) {
    if (!ink?.colors) continue;
    const colors = swapped(swapped(ink.colors, old, hex), `-${old}`, `-${hex}`);
    out[type] = { ...ink, colors };
  }
  return out;
}
