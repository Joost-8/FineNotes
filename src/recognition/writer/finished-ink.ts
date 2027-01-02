/**
 * The last look at written words: Grape reads the strokes that go on the page,
 * as it reads a page, not the curves the model wrote them with. Those curves
 * are what the tries were picked by, so they read right by selection: over 64
 * lines Grape read 0 % of the characters of the picked curves wrong, and 1.1 %
 * of the same lines' strokes ("friend" as "friena", "today" as "toeay"). On
 * tries nobody picked both read 4 % wrong. So the strokes are a second opinion.
 *
 * A word that reads wrong is written again on its own, put in its place and
 * the line is read again, a few times at most (`finishWords`). What becomes of
 * a word that never reads right is the caller's: Beautify keeps the writer's
 * own ink, known text the best try.
 *
 * A letter Grape is unsure of counts as wrong here too (`sureText`), as it does
 * in the curves: a badly drawn letter often still reads as itself, because no
 * other fits. Over 256 lines in two runs, judged by another Grape, that took a
 * fifth of the misread words away.
 *
 * PURE: no DOM, no Obsidian. Writing and reading are handed in.
 */

import type { CharReading } from "../hwr/char-readings";
import type { InkStroke } from "../hwr/features";
import { type RewrittenWord, wrongWords } from "./known-fix";
import type { PlacedLine } from "./layout";
import { errorRate, isSure } from "./repair";
import type { WrittenStroke } from "./rows";
import { STROKE_MS } from "./stroke-times";

/** Page px to one model unit when a line is only read: an x-height of about 24 px. */
const READ_SCALE = 62.5;

/** A word written on its own: its strokes, and where its letters stand. */
export type FinishedWord = RewrittenWord;

/** Stands for a letter Grape is unsure of: no text to write holds it. */
const UNSURE = "\ufffd";

/** What is read in `chars`, a letter or digit read less surely than `READ_BACK_SURE` marked as not read. */
export function sureText(chars: readonly Pick<CharReading, "char" | "confidence">[]): string {
  return chars.map((c) => (isSure(c.char, c.confidence) ? c.char : UNSURE)).join("");
}

/** Written strokes as the page will hold them, to be read: `timed` when they get start times there. */
export function inkAsOnPage(line: readonly WrittenStroke[], timed: boolean): InkStroke[] {
  return line.map((s, i) => {
    const pts: number[] = [];
    for (let k = 0; k + 1 < s.pts.length; k += 2)
      pts.push(s.pts[k] * READ_SCALE, -s.pts[k + 1] * READ_SCALE, 0.5);
    return { pts, t0: timed ? i * STROKE_MS : null };
  });
}

/** A line of the page as it will be once `placed`: the writer's strokes that stay, and the new ones. */
export function inkPlaced(
  line: readonly (InkStroke & { id: string })[],
  placed: PlacedLine,
): InkStroke[] {
  const gone = new Set(placed.removed);
  const stay = line.flatMap((s): InkStroke[] => {
    if (gone.has(s.id)) return [];
    const { dx, dy } = placed.kept.get(s.id) ?? { dx: 0, dy: 0 };
    const by = [dx, dy, 0];
    return [{ t0: s.t0 ?? null, pts: Array.from(s.pts, (v, i) => v + by[i % 3]) }];
  });
  return [...stay, ...placed.added.map((s) => ({ t0: s.t0 ?? null, pts: s.pts }))];
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
}

function boxOf(strokes: readonly WrittenStroke[]): Box | null {
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity };
  for (const { pts } of strokes)
    for (let k = 0; k + 1 < pts.length; k += 2) {
      box.x0 = Math.min(box.x0, pts[k]);
      box.x1 = Math.max(box.x1, pts[k]);
      box.y0 = Math.min(box.y0, pts[k + 1]);
    }
  return box.x0 <= box.x1 ? box : null;
}

/** How long a pen's way over the strokes is. */
function inkLength(strokes: readonly WrittenStroke[]): number {
  let length = 0;
  for (const { pts } of strokes)
    for (let k = 2; k + 1 < pts.length; k += 2) {
      const [dx, dy] = [pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]];
      length += Math.sqrt(dx * dx + dy * dy);
    }
  return length;
}

/**
 * `line` with its word number `wi` swapped for `word`: from where the old one
 * began, its letters standing at `foot`, where the line's do (model units, y
 * up; the two words' bottoms meet when a foot is not known). The model writes a
 * word alone at another size than in a line, so it is brought to the old one's
 * by the length of their ink: the same letters, so the same length. The words
 * after it move along by as much as it is wider.
 *
 * Tried and dropped: the old word's height (a word often reads wrong because
 * one letter's height is off: "and" with a stunted d gave an "and" half the
 * line's size) and the model's calibrated size ("book" came out half the size
 * of its neighbours).
 */
export function spliceWord(
  line: readonly WrittenStroke[],
  wi: number,
  word: FinishedWord,
  foot: number | null,
): WrittenStroke[] {
  const before = line.filter((s) => s.word === wi);
  const old = boxOf(before);
  const made = boxOf(word.strokes);
  if (!old || !made) return [...line];
  const [was, is] = [inkLength(before), inkLength(word.strokes)];
  const size = was > 0 && is > 0 ? was / is : 1;
  const [to, from] = foot !== null && word.foot !== null ? [foot, word.foot] : [old.y0, made.y0];
  const wider = (made.x1 - made.x0) * size - (old.x1 - old.x0);
  const fresh = word.strokes.map((s) => ({
    word: wi,
    pts: s.pts.map((v, k) =>
      k % 2 === 0 ? old.x0 + (v - made.x0) * size : to + (v - from) * size,
    ),
  }));
  const at = line.findIndex((s) => s.word === wi);
  return line.flatMap((s, i) => {
    if (i === at) return fresh;
    if (s.word === wi) return [];
    if (s.word < wi) return [s];
    return [{ word: s.word, pts: s.pts.map((v, k) => (k % 2 === 0 ? v + wider : v)) }];
  });
}

export interface FinishRequest {
  text: string;
  /** The line's strokes as they will be placed (`levelledStrokes`), each with its word. */
  line: readonly WrittenStroke[];
  /** Where the line's letters stand, model units (`writtenFoot`). */
  foot: number | null;
  /** Whether word `wi` is checked: not one whose writing here is not placed. */
  check: (wi: number) => boolean;
  /** Asked once before word `wi` is written again: false when enough words were. */
  allow: (wi: number) => boolean;
  /** How many times one word is written again. */
  tries: number;
  /** What Grape surely reads in strokes as on a page (`sureText`), without the language model. */
  read: (line: readonly WrittenStroke[]) => Promise<string>;
  /** Word `wi` written alone; null when that try is no use, "stopped" when the user ended the work. */
  write: (wi: number, attempt: number) => Promise<FinishedWord | null | "stopped">;
  stop?: () => boolean;
}

export interface FinishedLine {
  line: WrittenStroke[];
  /** The words of `line` written again, as they were written alone. */
  replaced: Map<number, FinishedWord>;
  /** Checked words that still read wrong. */
  wrong: Set<number>;
}

/**
 * Read the finished line; write each word that reads wrong again on its own
 * until the line reads it right, `tries` times at most. A try that turns
 * another word wrong is not taken. When none reads right, the one the line
 * reads best with is in `line` (the first writing counts), and the word in
 * `wrong`. Null when stopped.
 */
export async function finishWords(request: FinishRequest): Promise<FinishedLine | null> {
  const { text, foot, check, read } = request;
  const stop = request.stop ?? (() => false);
  const misread = (got: string): Set<number> => new Set(wrongWords(text, got).filter(check));
  const replaced = new Map<number, FinishedWord>();
  let line = [...request.line];
  let got = await read(line);
  if (stop()) return null;
  let wrong = misread(got);
  for (const wi of [...wrong]) {
    // Another word's rewrite may have put it right.
    if (!wrong.has(wi) || !request.allow(wi)) continue;
    const before = line;
    const wrongBefore = wrong;
    for (let attempt = 0; attempt < request.tries; attempt++) {
      const word = await request.write(wi, attempt);
      if (word === "stopped" || stop()) return null;
      if (!word) continue;
      const trial = spliceWord(before, wi, word, foot);
      const now = await read(trial);
      if (stop()) return null;
      const bad = misread(now);
      if ([...bad].some((w) => !wrongBefore.has(w))) continue;
      const right = !bad.has(wi);
      if (!right && errorRate(text, now) >= errorRate(text, got)) continue;
      line = trial;
      got = now;
      wrong = bad;
      replaced.set(wi, word);
      if (right) break;
    }
  }
  return { line, replaced, wrong };
}
