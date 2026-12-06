/**
 * Ink the writer has just settled: a word whose correction they picked, and
 * the ink a spelling fix wrote in its place. Neither is underlined again
 * this session (Joost, 2026-12-04: "dont let a grey underline appear after
 * a correction is picked"). The word itself is answered in the corrections
 * file; the new ink is not, and Grape may read it less surely than the
 * writer's own, which would underline the very word just put right.
 *
 * The new ink is also kept apart (`written`): Beautify leaves it as it is.
 * Its answer belongs to the strokes it replaced, so Grape reads it afresh,
 * and read as two unsure words ("hand writing") a card about one part
 * wrote the whole word again beside the other (Joost, 2026-12-04).
 *
 * Pure: keyed by note and page, by stroke id.
 */

export class SettledWords {
  private readonly byPage = new Map<string, Set<string>>();
  private readonly writtenByPage = new Map<string, Set<string>>();

  /** These strokes on `note`'s page `pageId` are settled; `written`: ink a rewrite wrote. */
  settle(note: string, pageId: string, strokeIds: readonly string[], written = false): void {
    if (strokeIds.length === 0) return;
    const key = keyOf(note, pageId);
    for (const map of written ? [this.byPage, this.writtenByPage] : [this.byPage]) {
      const set = map.get(key) ?? new Set<string>();
      for (const id of strokeIds) set.add(id);
      map.set(key, set);
    }
  }

  /** The ink rewrites wrote on `note`'s page `pageId` this session. */
  written(note: string, pageId: string): ReadonlySet<string> {
    return this.writtenByPage.get(keyOf(note, pageId)) ?? new Set<string>();
  }

  /** `words` less any that holds a settled stroke. */
  keep<T extends { strokeIds: readonly string[] }>(
    note: string,
    pageId: string,
    words: readonly T[],
  ): T[] {
    const set = this.byPage.get(keyOf(note, pageId));
    if (!set) return [...words];
    return words.filter((w) => !w.strokeIds.some((id) => set.has(id)));
  }
}

const keyOf = (note: string, pageId: string): string => `${note}\n${pageId}`;
