/**
 * Each pen type's own ink: the colour it writes with, its row of colours in
 * the pen pill, and its width. Switching from the fountain pen to the
 * highlighter and back brings each one's colours and width back, as
 * GoodNotes keeps them per pen.
 *
 * PURE: plain records in and out; the toolbar holds them, the settings keep
 * them (`penInks`).
 */

import { parseHexColor } from "./colors";
import { storedRowOf } from "./pen-row";
import type { ShapeDash } from "./document";
import { readDash } from "./shape-style";
import { SAVED_PEN_TYPES, type SavedPenType } from "./saved-pens";

/** A pen type's ink: the colour in hand, its pill row's picked colours, and its width. */
export interface PenInk {
  color: string;
  /** The row as `pen-row.ts` stores it (`ToolbarState.penColors`); absent: the built-in palette. */
  colors?: string[];
  /**
   * The width chosen for it (`ToolbarState.size`, before the pen type's own
   * multiplier), page px. Absent on inks saved before widths were kept per
   * pen: such a pen takes the width in hand.
   */
  size?: number;
  /** The pen writes a dashed or dotted line (discussion #604); absent: solid. Never the highlighter's. */
  dash?: ShapeDash;
}

/** Every pen type's ink, as far as it has been used. */
export type PenInks = Partial<Record<SavedPenType, PenInk>>;

/** A highlighter that was never used starts yellow, as in GoodNotes. */
export const FIRST_HIGHLIGHTER_COLOR = "#fab005";

/** A width a file can hold: a finite positive number; anything else is none. */
function sizeOf(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : undefined;
}

/** A copy of `ink`, its row copied too, with only the keys it has. */
function copyInk(ink: PenInk, color = ink.color): PenInk {
  const out: PenInk = { color };
  if (ink.colors) out.colors = [...ink.colors];
  if (ink.size !== undefined) out.size = ink.size;
  if (ink.dash) out.dash = ink.dash;
  return out;
}

/**
 * The pen inks a stored value holds. Anything but a record is none; a pen
 * type this build does not know, or an entry without a readable colour, is
 * dropped; colours are normalised to `#rrggbb`.
 */
export function penInksOf(raw: unknown): PenInks {
  const out: PenInks = {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  const record = raw as Record<string, unknown>;
  for (const type of SAVED_PEN_TYPES) {
    if (!Object.prototype.hasOwnProperty.call(record, type)) continue;
    const entry = record[type];
    if (typeof entry !== "object" || entry === null) continue;
    const { color, colors, size, dash } = entry as Record<string, unknown>;
    const parsed = typeof color === "string" ? parseHexColor(color) : null;
    if (!parsed) continue;
    const ink: PenInk = { color: parsed };
    if (Array.isArray(colors)) ink.colors = storedRowOf(colors);
    const width = sizeOf(size);
    if (width !== undefined) ink.size = width;
    const line = type === "highlighter" ? undefined : readDash(dash);
    if (line) ink.dash = line;
    out[type] = ink;
  }
  return out;
}

/** `inks` with `type`'s ink set to `ink`, a copy. */
export function withPenInk(inks: PenInks, type: SavedPenType, ink: PenInk): PenInks {
  return { ...inks, [type]: copyInk(ink) };
}

/**
 * The ink `type` writes with: its own if it has been used, else `current`
 * (the pen in hand's), except that a highlighter starts yellow. An own ink
 * saved without a width takes the width in hand. A pen never used is solid,
 * whatever the pen in hand draws.
 */
export function penInkFor(inks: PenInks, type: SavedPenType, current: PenInk): PenInk {
  const own = inks[type];
  if (own) {
    const ink = copyInk(own);
    if (ink.size === undefined && current.size !== undefined) ink.size = current.size;
    return ink;
  }
  const { dash: _, ...solid } = current;
  return copyInk(solid, type === "highlighter" ? FIRST_HIGHLIGHTER_COLOR : current.color);
}

/** The pen `type` writes a dashed line with, if it does: never the highlighter. */
export function penDashOf(inks: PenInks | undefined, type: SavedPenType): ShapeDash | undefined {
  return type === "highlighter" ? undefined : inks?.[type]?.dash;
}

/**
 * The colour the highlighter would mark with now, whatever is in hand: the
 * colour in hand when the highlighter is the pen type, else its own (yellow
 * until it has been used). What a PDF text selection's Highlight lays down.
 */
export function highlighterColor(
  penType: string | undefined,
  color: string,
  inks: PenInks,
): string {
  if (penType === "highlighter") return color;
  return penInkFor(inks, "highlighter", { color }).color;
}

/**
 * Switch from pen type `from` to `to`: `from` keeps the ink it was writing
 * with (`current`), and `to` brings back its own. Returns the new inks and the
 * ink now in hand. The same type twice changes nothing.
 */
export function switchPenInk(
  inks: PenInks,
  from: SavedPenType,
  to: SavedPenType,
  current: PenInk,
): { inks: PenInks; ink: PenInk } {
  if (from === to) return { inks, ink: current };
  const kept = withPenInk(inks, from, current);
  return { inks: kept, ink: penInkFor(kept, to, current) };
}
