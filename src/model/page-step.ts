/**
 * Where Next page and Previous page lead (PURE): which pages a filter shows
 * (the Pages sidebar's "Bookmarks only", "In the contents"), and the page a
 * step reaches from the one being read.
 */

import { hasBookmark } from "./board-spots";
import { type Page } from "./document";

/**
 * Which pages the Pages tab shows: GoodNotes' "All pages" / "Bookmarks only",
 * or the pages listed in the contents (a title, or headings inside).
 */
export type PageFilter = "all" | "bookmarks" | "contents";

/** Whether `page` passes `filter`. */
export function pagePassesFilter(page: Page, filter: PageFilter): boolean {
  if (filter === "bookmarks") return hasBookmark(page);
  if (filter === "contents") return page.title !== undefined || (page.sections?.length ?? 0) > 0;
  return true;
}

/**
 * The index of the page `step` on from `from` in a notebook: boards among the
 * pages are stepped over (discussion #160), and so are the pages `filter`
 * leaves out (#546). `from` itself when there is none that way. A filter no
 * page passes shows nothing to step through, so it is left out of it.
 */
export function pageStepFrom(
  pages: readonly Page[],
  from: number,
  step: -1 | 1,
  filter: PageFilter = "all",
): number {
  const some = pages.some((page) => page.board !== true && pagePassesFilter(page, filter));
  for (let i = from + step; i >= 0 && i < pages.length; i += step) {
    const page = pages[i];
    if (page.board !== true && (!some || pagePassesFilter(page, filter))) return i;
  }
  return from;
}
