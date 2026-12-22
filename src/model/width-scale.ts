/**
 * The widths people see: a number from 1 (thinnest) to 10 (thickest) in
 * place of millimetres (FineNotes#586). Each tool has its own ten steps, as
 * page px, so 1 and 10 are always that tool's ends:
 *
 * - The pens' run through every preset (`SIZES`) and the fine widths below
 *   them, so most steps are where handwriting is.
 * - The highlighter's start at the thinnest preset (FineNotes#7).
 * - The eraser's run through its three presets.
 *
 * What is stored stays page px. A width between two steps, kept from before
 * the steps or typed, reads with one decimal ("4.4") and changes only when
 * the user changes it. A pen typed broader than step 10 goes on to 13.
 *
 * Pure: no DOM, no Obsidian.
 */

import { ERASER_MAX_SIZE, ERASER_MIN_SIZE } from "./eraser-sizes";
import { FINE_PEN_MIN, MAX_PEN_WIDTH } from "./pen-widths";
import { LASER_PEN, LASER_WIDTHS } from "./saved-laser";

interface Mark {
  number: number;
  /** Page px. */
  width: number;
}

export interface WidthScale {
  /** Page px of 1, 2, 3 and so on: what the slider stops at, thinnest first. */
  steps: readonly number[];
  /** The widest width there is, which only typing reaches when it is past the last step. */
  top: Mark;
}

/** The number of the broadest pen that can be typed. */
const TOP_PEN_NUMBER = 13;

export const PEN_SCALE: WidthScale = {
  steps: [FINE_PEN_MIN, 1.22, 1.46, 2, 2.5, 3, 4, 5, 8, 12],
  top: { number: TOP_PEN_NUMBER, width: MAX_PEN_WIDTH },
};

export const HIGHLIGHTER_SCALE: WidthScale = {
  steps: [2, 2.5, 3, 3.5, 4, 5, 6, 8, 10, 12],
  top: { number: TOP_PEN_NUMBER, width: MAX_PEN_WIDTH },
};

export const ERASER_SCALE: WidthScale = {
  steps: [ERASER_MIN_SIZE, 7, 10, 16, 24, 36, 48, 70, 95, ERASER_MAX_SIZE],
  top: { number: 10, width: ERASER_MAX_SIZE },
};

/** A saved laser's four widths, screen px. */
const LASER_SCALE: WidthScale = {
  steps: LASER_WIDTHS,
  top: { number: LASER_WIDTHS.length, width: LASER_WIDTHS[LASER_WIDTHS.length - 1] },
};

/** The scale a pen type's width is shown on; a shape's outline is on the pens'. */
export function scaleFor(type: string): WidthScale {
  if (type === LASER_PEN) return LASER_SCALE;
  return type === "highlighter" ? HIGHLIGHTER_SCALE : PEN_SCALE;
}

/** A highlighter's ink is this many times its chosen width (`SAVED_PEN_SCALE`; a test holds the two together). */
const HIGHLIGHTER_INK = 4;

/** The highlighter's scale as its strokes store it: the band on the page. */
const HIGHLIGHTER_INK_SCALE: WidthScale = {
  steps: HIGHLIGHTER_SCALE.steps.map((width) => width * HIGHLIGHTER_INK),
  top: { number: TOP_PEN_NUMBER, width: MAX_PEN_WIDTH * HIGHLIGHTER_INK },
};

/**
 * The scale for strokes on the page: the highlighter's while all of them are
 * its ink. A shape a brush or calligraphy pen snapped keeps no trace of its
 * pen, so it reads as broad as it is on the pens' scale.
 */
export function inkScaleOf(strokes: ReadonlyArray<{ tool: string }>): WidthScale {
  const marker = strokes.length > 0 && strokes.every((s) => s.tool === "highlighter");
  return marker ? HIGHLIGHTER_INK_SCALE : PEN_SCALE;
}

/** Nothing at 0, each step at its number, then the top. */
function marksOf(scale: WidthScale): Mark[] {
  const marks = [{ number: 0, width: 0 }];
  scale.steps.forEach((width, i) => marks.push({ number: i + 1, width }));
  if (scale.top.number > scale.steps.length) marks.push(scale.top);
  return marks;
}

/** `value` read off the straight line between the marks round it; past the last, on along it. */
function convert(marks: readonly Mark[], value: number, from: keyof Mark, to: keyof Mark): number {
  let i = 1;
  while (i < marks.length - 1 && value > marks[i][from]) i += 1;
  const a = marks[i - 1];
  const b = marks[i];
  return a[to] + ((value - a[from]) * (b[to] - a[to])) / (b[from] - a[from]);
}

/** A width in page px as its number: "6" on a step, "4.4" between two. */
export function widthNumber(scale: WidthScale, width: number): string {
  if (!(width > 0) || !Number.isFinite(width)) return "0";
  return String(Number(convert(marksOf(scale), width, "width", "number").toFixed(1)));
}

/**
 * A typed number (`6`, `4.5`, `4,5`) as page px to a hundredth; `null` when
 * it is not a number from 1 to the scale's top. Refused rather than
 * clamped: a clamped number would be a width nobody typed.
 */
export function widthFromNumber(scale: WidthScale, text: string): number | null {
  if (!/^\s*\d+(?:[.,]\d*)?\s*$/.test(text)) return null;
  const number = Number(text.trim().replace(",", "."));
  if (number < 1 || number > scale.top.number) return null;
  return Math.round(convert(marksOf(scale), number, "number", "width") * 100) / 100;
}

/**
 * What the width field holds, as page px: the width now while its text is
 * still that width's number (4.4 may stand for a width a little beside it,
 * and pressing Enter changes nothing), else the number typed.
 */
export function typedWidth(scale: WidthScale, text: string, now: number): number | null {
  return text.trim() === widthNumber(scale, now) ? now : widthFromNumber(scale, text);
}

/** The scale's steps, with `width` among them when it is between two, so a slider can rest on it. */
export function stepsWith(scale: WidthScale, width: number): number[] {
  if (scale.steps.some((step) => Math.abs(step - width) < 0.005)) return [...scale.steps];
  return [...scale.steps, width].sort((a, b) => a - b);
}
