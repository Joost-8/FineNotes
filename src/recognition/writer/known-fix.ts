/**
 * What makes a page of typed text written in the writer's hand
 * (Turn into › Handwriting) read like one hand on one day. Each is
 * measured on a typed lecture note in the author's hand
 * (research/handwriting-business/page_test.mts):
 *
 * 1. Lines one size. The model writes some lines half as tall as others
 *    (measured on x-height letters only: 0.22 to 0.85 of its calibration on
 *    one page, most near 0.5), more than `known-layout`'s evening of whole
 *    lines by their own fit allowed (±30 %). Each line of 3+ words is
 *    sized to the page's median by its x-height letters (`lineSizes`).
 * 2. A word Grape still misreads after the line's rewrites (16 of 69 lines
 *    kept one: "doubles" as "roubles", "cwnd" as "cwna") is written again
 *    on its own and put in its place (`wrongWords`, `spliceWords`).
 * 3. A symbol standing alone ("/", "+", "->") is drawn with the pen, not
 *    written by the model: its "/" read back as "I", "," or "1" in 5 of 6
 *    lines, its "->" as ">". These marks carry little of a hand
 *    (`drawnSymbol`).
 *
 * PURE: no DOM, no Obsidian.
 */

import { rejected } from "./repair";
import { median } from "./rows";
import type { WrittenStroke } from "./rows";
import { KNOWN_PRESSURE, MEASURED_WORDS, type WrittenWord, wordsOfLines } from "./known-layout";

/** How far a line is sized toward the page's median: at most twice, or half. */
export const SIZE_SPREAD = 2;

/**
 * How many measured lines a text needs before its median sets the size.
 * The median of a few lines is the model's mood on those lines, not the
 * box's size: two lines written small would stay small. Below this, lines
 * keep `known-layout`'s fit toward the model's calibration.
 */
export const SIZED_LINES = 4;

/**
 * Per written line, the factor that brings its size to the page's: the
 * median of the lines' measured x-heights over the line's own, within
 * {@link SIZE_SPREAD}. A line not measured (null: too few x-height letters)
 * keeps 1, and so does every line when fewer than {@link SIZED_LINES} were
 * measured.
 */
export function lineSizes(measured: readonly (number | null)[]): number[] {
  const known = measured.filter((m): m is number => m !== null && m > 0);
  if (known.length < SIZED_LINES) return measured.map(() => 1);
  const target = median(known);
  return measured.map((m) => (m !== null && m > 0 ? sizeToward(target, m) : 1));
}

/** The factor that brings a measured x-height `m` to `target`, within {@link SIZE_SPREAD}. */
export function sizeToward(target: number, m: number): number {
  return Math.min(SIZE_SPREAD, Math.max(1 / SIZE_SPREAD, target / m));
}

/** The words of `text` (by their place, from 0) the reading does not hold, in order. */
export function wrongWords(text: string, read: string): number[] {
  return [...rejected(text, read).keys()].sort((a, b) => a - b);
}

/** The text's words, as `levelledStrokes` numbers them (split at single spaces). */
export function wordsOfText(text: string): string[] {
  return text.split(" ");
}

/**
 * Words in their places, with the ones in `replace` (by their word number,
 * `WrittenWord.index`) swapped for the new writing. A word with no number
 * stays.
 */
export function spliceWords(
  words: readonly WrittenWord[],
  replace: ReadonlyMap<number, WrittenWord>,
): WrittenWord[] {
  return words.map((w) =>
    w.index !== undefined && replace.has(w.index)
      ? { ...(replace.get(w.index) as WrittenWord), index: w.index }
      : w,
  );
}

/** Marks drawn with the pen when they stand alone as a word, rather than written by the model. */
export const DRAWN_SYMBOLS: ReadonlySet<string> = new Set(["/", "+", "->", "<-"]);

/** A small, repeatable wobble in [-1, 1] for drawn marks (not random, so a page redraws the same). */
function wobble(seed: number, k: number): number {
  const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
  return 2 * (v - Math.floor(v)) - 1;
}

/** A stroke from (x0, y0) to (x1, y1) in a few points, bent a little, as a hand draws a line. */
function line(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bend: number,
  pressure: number,
): number[] {
  const out: number[] = [];
  const n = 6;
  const nx = -(y1 - y0);
  const ny = x1 - x0;
  const len = Math.hypot(nx, ny) || 1;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const b = bend * Math.sin(Math.PI * t);
    out.push(x0 + (x1 - x0) * t + (nx / len) * b, y0 + (y1 - y0) * t + (ny / len) * b, pressure);
  }
  return out;
}

/**
 * A lone `word` from {@link DRAWN_SYMBOLS} drawn with the pen at x-height
 * `xh` (x from 0, baseline y 0, y down), or null for any other word. `seed`
 * varies the wobble so two slashes on a page differ.
 */
export function drawnSymbol(
  word: string,
  xh: number,
  seed: number,
  pressure = 0.5,
): WrittenWord | null {
  if (!DRAWN_SYMBOLS.has(word)) return null;
  const j = (k: number): number => 0.06 * xh * wobble(seed, k);
  let strokes: number[][];
  let width: number;
  if (word === "/") {
    // From the foot to above the x-height, leaning right, as handwritten slashes do.
    width = 0.7 * xh;
    strokes = [line(j(1), j(2), width + j(3), -1.5 * xh + j(4), j(5), pressure)];
  } else if (word === "+") {
    width = 0.9 * xh;
    const mid = -0.5 * xh;
    strokes = [
      line(j(1), mid + j(2), width + j(3), mid + j(4), j(5), pressure),
      line(
        0.5 * width + j(6),
        mid - 0.45 * width + j(7),
        0.5 * width + j(8),
        mid + 0.45 * width + j(9),
        j(10),
        pressure,
      ),
    ];
  } else {
    // An arrow: a shaft at half the x-height and two short barbs at its head.
    width = 1.8 * xh;
    const mid = -0.5 * xh;
    const right = word === "->";
    const tip = right ? width : 0;
    const back = right ? -1 : 1;
    const barb = 0.4 * xh;
    strokes = [
      line(j(1), mid + j(2), width + j(3), mid + j(4), j(5), pressure),
      line(tip + back * barb + j(6), mid - barb + j(7), tip, mid, 0, pressure),
      line(tip, mid, tip + back * barb + j(8), mid + barb + j(9), 0, pressure),
    ];
  }
  // x from the mark's own left edge, as every written word.
  const x0 = Math.min(...strokes.flatMap((s) => s.filter((_, i) => i % 3 === 0)));
  const x1 = Math.max(...strokes.flatMap((s) => s.filter((_, i) => i % 3 === 0)));
  return {
    strokes: strokes.map((s) => s.map((v, i) => (i % 3 === 0 ? v - x0 : v))),
    width: x1 - x0,
  };
}

/**
 * A word written again on its own: its strokes in model units, and where its
 * letters stand (model units, y up; null: none stands on the line).
 *
 * It is placed at the model's calibrated size. Tried and dropped: its line's
 * factor (a line written small is brought up, but the word alone was not
 * written small: "flight." came out half again too big), and that factor
 * times the line's x-height letters over the word's (on the real model,
 * "doubles" measured 0.59 against its line's 0.33 and came out smaller than
 * its neighbours by eye: a word's measure is too few curves).
 */
export interface RewrittenWord {
  strokes: WrittenStroke[];
  foot: number | null;
}

/**
 * Written lines as words on their baselines, page px, with the three fixes:
 * each line sized to the page (`lineSizes`, from `measured`), each word in
 * `rewritten` (per line, by word number) in place of the one written in
 * the line, at the model's size on its own letters' foot, and each lone mark of
 * {@link DRAWN_SYMBOLS} in `texts` drawn with the pen.
 */
export function finishedWords(
  texts: readonly string[],
  lines: readonly (readonly WrittenStroke[])[],
  measured: readonly (number | null)[],
  rewritten: readonly ReadonlyMap<number, RewrittenWord>[],
  xHeight: number,
  pressure = KNOWN_PRESSURE,
): WrittenWord[][] {
  // Only lines of several words are measured: on one or two words the measure is noise
  // ("Fast recovery" came out smaller than its neighbours).
  const usable = lines.map((_, li) =>
    wordsOfText(texts[li] ?? "").length >= MEASURED_WORDS ? (measured[li] ?? null) : null,
  );
  const known = usable.filter((m): m is number => m !== null && m > 0);
  // A line not measured, or a text with fewer than SIZED_LINES measured lines, keeps its own fit (`wordsOfLines`).
  const toPage = lineSizes(usable);
  const sizes = usable.map((m, li) =>
    known.length >= SIZED_LINES && m !== null && m > 0 ? toPage[li] : undefined,
  );
  return wordsOfLines(lines, xHeight, pressure, sizes).map((words, li) => {
    const replace = new Map<number, WrittenWord>();
    for (const [wi, word] of rewritten[li] ?? []) {
      // A word alone: the model's calibrated size (see RewrittenWord), standing on its own
      // letters' foot (a single word fits no baseline).
      const strokes = word.strokes.map((s) => ({ ...s, word: 0 }));
      const [one] = wordsOfLines([strokes], xHeight, pressure, [1], [word.foot]);
      if (one?.length) replace.set(wi, one[0]);
    }
    wordsOfText(texts[li] ?? "").forEach((w, wi) => {
      const drawn = drawnSymbol(w, xHeight, li * 31 + wi, pressure);
      if (drawn) replace.set(wi, drawn);
    });
    return spliceWords(words, replace);
  });
}
