/**
 * A line of a text note as it is drawn on a page nobody types on (Home, a
 * PDF): links by their words, and each formula as one sign of its own, which
 * the drawing puts the formula in place of. PURE.
 */

import { wordsOutsideCode } from "./note-code";
import { findMarks } from "./note-links";
import { normalizeRuns, sliceRuns, type TextBlock, type TextRun } from "./text-note";

/** The first sign that stands for a formula: a private one, that no text holds. */
const FIRST = 0xe000;
const MOST = 0x800;

/** Splits a text at its formulas' signs, the signs kept. */
export const FORMULA_SIGNS = /([\ue000-\ue7ff])/;

/** Which formula a piece of text stands for; -1 for ordinary text. */
export function formulaIndex(piece: string): number {
  if (piece.length !== 1) return -1;
  const n = piece.charCodeAt(0) - FIRST;
  return n >= 0 && n < MOST ? n : -1;
}

export interface ShownRuns {
  readonly runs: readonly TextRun[];
  readonly formulas: ReadonlyArray<{ tex: string; display: boolean }>;
}

export function shownRuns(block: TextBlock): ShownRuns {
  const marks = findMarks(wordsOutsideCode(block));
  if (!marks.some((mark) => mark.shown || mark.kind === "formula")) {
    return { runs: block.runs, formulas: [] };
  }
  const runs: TextRun[] = [];
  const formulas: Array<{ tex: string; display: boolean }> = [];
  let at = 0;
  for (const mark of marks) {
    runs.push(...sliceRuns(block.runs, at, mark.from));
    if (mark.kind === "formula" && formulas.length < MOST) {
      runs.push({ text: String.fromCharCode(FIRST + formulas.length), marks: 0 });
      formulas.push({ tex: mark.target, display: mark.display === true });
    } else {
      const { from, to } = mark.shown ?? mark;
      runs.push(...sliceRuns(block.runs, from, to));
    }
    at = mark.to;
  }
  runs.push(...sliceRuns(block.runs, at));
  return { runs: normalizeRuns(runs), formulas };
}
