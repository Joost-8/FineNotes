/**
 * Maths mode without being told: a line whose quick reading (greedy, no
 * language model) is mostly digits and signs is read as maths (`math` in
 * `ReadOptions`: digits and signs rewarded, the text language model at
 * half). Until now only calculation notes, column notes and text-note maths
 * asked for it; a date, a page number or a sum written on an ordinary page
 * was read with the full prose model, which bends "12/03" towards words.
 *
 * Measured on the donor test (RESEARCH-LOG 2026-12-08, `route_eval.py`;
 * the threshold was fixed before the run): with Grape 3 (D1) 7.77 → 7.33 %
 * CER on unseen text, better or equal for all 7 writer groups, digits
 * 6.50 → 4.72 %, prose lines 6.47 → 6.42 % (2 of 204 routed), maths lines
 * 10.86 → 9.38 %. Routing by the true text gave 7.39 %: the rule is at the
 * ceiling. With Grape 2.0 it gained nothing (equations worse), so it is on
 * only for a model that knows the six maths symbols (`routesMaths`), and
 * only with that model's own language model (not a language pack's); a
 * routed line gets no ln/log favour (both as measured).
 *
 * PURE: no DOM, no Obsidian.
 */

import { MATH_SIGNS } from "./ctc";

/** At least this share of a quick reading's characters must be maths. */
export const MATH_ROUTE_SHARE = 0.5;

/** The symbols Grape 3 learned; a model without them reads maths worse in maths mode. */
const MATHS_MODEL_SYMBOLS = ["∑", "∫", "≤", "≥", "√", "π"] as const;

/** The share of `text`'s non-space characters that are digits or signs (0 when it has none). */
export function mathShare(text: string): number {
  let all = 0;
  let maths = 0;
  for (const c of text) {
    if (/\s/u.test(c)) continue;
    all++;
    if (MATH_SIGNS.has(c)) maths++;
  }
  return all === 0 ? 0 : maths / all;
}

/** Whether a model with `alphabet` gains from maths mode: it knows the maths symbols. */
export function routesMaths(alphabet: readonly string[]): boolean {
  return MATHS_MODEL_SYMBOLS.every((s) => alphabet.includes(s));
}

/** Whether a line read quickly as `greedy` should be read as maths. */
export function isMathsLine(greedy: string): boolean {
  return mathShare(greedy) >= MATH_ROUTE_SHARE;
}
