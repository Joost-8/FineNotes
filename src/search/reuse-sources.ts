/**
 * A notebook's search index made again keeps the source objects whose text
 * did not change (discussion #353). Each source's folded text is kept on the
 * object (`foldedOf`), and the index is made again every 8 PDF pages read,
 * on every tap of a result and on every open of search; with new objects
 * each time, the whole book was folded again: 4.5 s of main-thread work
 * while a 700-page textbook's text was read, measured on a laptop. Reusing
 * the objects keeps the fold as long as the index, and no longer.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { PageSource, PageText } from "./notebook-search";

function sameSource(a: PageSource, b: PageSource): boolean {
  return a.kind === b.kind && a.text === b.text && a.boxId === b.boxId && a.guess === b.guess;
}

/**
 * `index` with each source that equals one of `previous`'s on the same page
 * replaced by that earlier object. Pages and order are `index`'s.
 */
export function reuseSources(
  index: readonly PageText[],
  previous: readonly PageText[] | undefined,
): PageText[] {
  if (!previous || previous.length === 0) return [...index];
  const before = new Map(previous.map((page) => [page.pageIndex, page.sources]));
  return index.map((page) => {
    const old = before.get(page.pageIndex);
    if (!old) return page;
    const sources = page.sources.map(
      (source) => old.find((earlier) => sameSource(earlier, source)) ?? source,
    );
    return { pageIndex: page.pageIndex, sources };
  });
}
