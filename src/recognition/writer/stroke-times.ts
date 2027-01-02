/**
 * When the strokes of a written word were written, as the page tells it.
 *
 * Grape reads a line in the order of its strokes' start times, and takes the
 * time between two strokes as the pen's way from one to the next. New strokes
 * used to get times 1 ms apart, all from the line's first stroke: the same
 * strokes read twice as badly as with a pen's pauses (2.3 % of the characters
 * wrong against 1.1 %, 64 lines), and every rewritten word came before the
 * kept words in front of it.
 *
 * PURE: no DOM, no Obsidian.
 */

/** From the start of one written stroke to the start of the next, ms: about a pen's pace. */
export const STROKE_MS = 400;

/**
 * Start times for `n` new strokes that take the place of ink begun at `own`,
 * on a line whose other strokes began at `others`: from where that ink was
 * begun, {@link STROKE_MS} apart, or closer so that they end before the next
 * ink on the line begins. Null when a stroke has no time (the line is then
 * read from left to right anyway).
 */
export function timesInPlace(
  own: readonly (number | null | undefined)[],
  others: readonly (number | null | undefined)[],
  n: number,
): number[] | null {
  const known = (t: number | null | undefined): t is number => typeof t === "number";
  const mine = own.filter(known);
  const rest = others.filter(known);
  if (mine.length === 0 || mine.length < own.length || rest.length < others.length) return null;
  const start = Math.min(...mine);
  const next = Math.min(...rest.filter((t) => t > start));
  const step = Math.max(1, Math.min(STROKE_MS, Math.floor((next - start) / n)));
  return Array.from({ length: n }, (_, i) => start + i * step);
}

/**
 * Start times for the new strokes of several words of a line: per word, when
 * the ink it replaces was begun (`own`) and how many strokes it takes now.
 * `kept`: the times of the line's strokes that stay. Words with no kept ink
 * begun between them are paced as one: what is replaced does not hold them to
 * its own times, which were 1 ms apart in lines written before this.
 */
export function timesOfWords(
  words: readonly { own: readonly (number | null | undefined)[]; n: number }[],
  kept: readonly (number | null | undefined)[],
): number[][] | null {
  const begun: { at: number; w: number; next: number }[] = [];
  for (const [w, { own }] of words.entries()) {
    const at = timesInPlace(own, kept, 1)?.[0];
    if (at === undefined) return null;
    const next = Math.min(...kept.filter((t): t is number => typeof t === "number" && t > at));
    begun.push({ at, w, next });
  }
  begun.sort((a, b) => a.at - b.at);
  const out: number[][] = words.map(() => []);
  for (let i = 0; i < begun.length;) {
    const run = begun.slice(i).filter((b) => b.next === begun[i].next);
    const n = run.reduce((sum, b) => sum + words[b.w].n, 0);
    const times = timesInPlace([run[0].at], kept, n) ?? [];
    for (const { w } of run) out[w] = times.splice(0, words[w].n);
    i += run.length;
  }
  return out;
}

/** A stroke's time as a field, left out when it has none. */
export const timed = (t0: number | undefined): { t0?: number } => (t0 === undefined ? {} : { t0 });
