/**
 * Folded text kept by its content, so a page's text is folded once however
 * many times the search index is made again (discussion #353: a 700-page
 * book lagged while searched). The notebook's search index is rebuilt every
 * 8 PDF pages read, on every tap of a result and on every reopen, each time
 * with new source objects, so a cache keyed on the object folded the whole
 * book again each time: 4.5 s of main-thread work while a 700-page
 * textbook's text was read, measured on a laptop.
 *
 * Bounded by the characters it holds, least recently used first out, so a
 * vault of books cannot grow it without end.
 *
 * Pure: no DOM, no Obsidian.
 */

export interface Folded {
  text: string;
  map: number[];
}

/** About two 1,000-page textbooks of text. */
export const FOLD_CACHE_CHARS = 4_000_000;

export class FoldCache {
  private readonly kept = new Map<string, Folded>();
  private chars = 0;

  constructor(
    private readonly fold: (text: string) => Folded,
    private readonly limit = FOLD_CACHE_CHARS,
  ) {}

  /** `text` folded: the kept copy, or folded now and kept. */
  get(text: string): Folded {
    const kept = this.kept.get(text);
    if (kept) {
      // Most recently used goes last, so eviction takes the oldest first.
      this.kept.delete(text);
      this.kept.set(text, kept);
      return kept;
    }
    const folded = this.fold(text);
    // Text too long to keep is folded each time, as before, and evicts nothing.
    if (text.length > this.limit) return folded;
    this.kept.set(text, folded);
    this.chars += text.length;
    for (const oldest of this.kept.keys()) {
      if (this.chars <= this.limit) break;
      this.kept.delete(oldest);
      this.chars -= oldest.length;
    }
    return folded;
  }

  /** Characters of source text kept. */
  get size(): number {
    return this.chars;
  }
}
