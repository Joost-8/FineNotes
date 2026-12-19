/**
 * A PDF whose own outline changed after its pages came in (discussion #185):
 * the notebook's contents follow it, and leave the user's own work alone.
 *
 * Each page keeps what the outline gave it (`Page.pdfOutline`). When the PDF
 * changes, the entries kept are matched with those it has now, across the
 * whole notebook: a page put in front moves every entry, and an "Exercises"
 * in each chapter must be matched with its own. Then:
 *
 * - A page whose entries changed gets them anew, as on an import, in place of
 *   those that still read as the PDF gave them (title, level).
 * - One the user renamed, moved to another level or removed stays as the user
 *   left it, and what it has become in the PDF is not added beside it. Only a
 *   sure match counts for that: a wrong one would lose a new entry for good.
 *
 * A notebook from before this kept nothing to compare with. Nothing in its
 * contents changes then: what the PDF has now is kept, to follow from there.
 *
 * PURE: no DOM, no Obsidian.
 */

import {
  type PageContents,
  clampContentsLevel,
  normalizePageTitle,
  readContentsLevel,
  sectionDefaultLevel,
  sectionLevelOf,
  sortSections,
  titleLevelOf,
} from "./contents";
import {
  type ContentsLevel,
  type InkDocument,
  type Page,
  type PageSection,
  type PdfOutlineEntry,
} from "./document";
import {
  MAX_OUTLINE_ITEMS,
  OUTLINE_TOP,
  type OutlineItem,
  outlineEntry,
  outlineHeading,
  pagesByPdfPage,
  sectionIds,
} from "./pdf-outline";

/** Two spots this near, as fractions of the page's height, are the same. */
const SAME_SPOT = 0.005;
/** An entry this near where another was, under a new title, is that one renamed. */
const NEAR_SPOT = 0.03;

/** A page's entry: its title, or a heading inside it. */
type Held = "title" | PageSection;

/** A page's contents while they change: the headings' levels are held apart, as a title's coming and going shifts them. */
interface Draft {
  title: string | undefined;
  titleLevel: ContentsLevel;
  sections: PageSection[];
  levels: Map<PageSection, ContentsLevel>;
}

function spot(entry: PdfOutlineEntry): number {
  return entry.y ?? 0;
}

function sameEntry(a: PdfOutlineEntry, b: PdfOutlineEntry): boolean {
  return a.title === b.title && a.level === b.level && Math.abs(spot(a) - spot(b)) <= SAME_SPOT;
}

/** An entry and the notebook's page it is on. */
interface Placed {
  page: Page;
  entry: PdfOutlineEntry;
}

/** Larger than this (old × new entries), they are not aligned, only looked up by title. */
const MAX_ALIGN = 4_000_000;

/** What an entry has become, and whether that is sure: its title in its old order, or its old page. */
interface Match {
  is: Placed;
  sure: boolean;
}

/**
 * For each of `old`, the one of `now` it has become, or nothing. First the longest run of titles in the same order
 * (an entry that did not move at all counting for more), then a title that
 * moved out of order, then a new title where the old one stood.
 */
function matched(old: readonly Placed[], now: readonly Placed[]): (Match | undefined)[] {
  const next = new Array<number>(old.length).fill(-1);
  const taken = new Set<number>();
  const take = (i: number, j: number): void => {
    next[i] = j;
    taken.add(j);
  };
  align(old, now, take);
  const aligned = next.map((j) => j >= 0);
  old.forEach((was, i) => {
    if (next[i] >= 0) return;
    const j = now.findIndex((is, at) => !taken.has(at) && is.entry.title === was.entry.title);
    if (j >= 0) take(i, j);
  });
  // What is left between two matches: renamed, when one for one, or in the same spot.
  let from = 0;
  while (from < old.length) {
    if (next[from] >= 0) {
      from++;
      continue;
    }
    let to = from;
    while (to < old.length && next[to] < 0) to++;
    const low = from > 0 ? next[from - 1] + 1 : 0;
    const high = to < old.length ? next[to] : now.length;
    const free: number[] = [];
    for (let j = low; j < high; j++) if (!taken.has(j)) free.push(j);
    const oneForOne =
      free.length === to - from &&
      free.every((j, k) => now[j].entry.level === old[from + k].entry.level);
    for (let i = from; i < to; i++) {
      const j = oneForOne
        ? free[i - from]
        : free.find((at) => !taken.has(at) && sameSpot(old[i], now[at]));
      if (j !== undefined) take(i, j);
    }
    from = to;
  }
  return next.map((j, i) =>
    j < 0 ? undefined : { is: now[j], sure: aligned[i] || now[j].page === old[i].page },
  );
}

function sameSpot(a: Placed, b: Placed): boolean {
  return (
    a.page === b.page &&
    a.entry.level === b.entry.level &&
    Math.abs(spot(a.entry) - spot(b.entry)) <= NEAR_SPOT
  );
}

/** Pair off the titles `old` and `now` have in the same order (a longest common subsequence). */
function align(
  old: readonly Placed[],
  now: readonly Placed[],
  take: (i: number, j: number) => void,
): void {
  const worth = (i: number, j: number): number => {
    if (old[i].entry.title !== now[j].entry.title) return 0;
    return old[i].page === now[j].page && sameEntry(old[i].entry, now[j].entry) ? 3 : 2;
  };
  let start = 0;
  while (start < old.length && start < now.length && worth(start, start) === 3) {
    take(start, start);
    start++;
  }
  const n = old.length - start;
  const m = now.length - start;
  if (n === 0 || m === 0 || n * m > MAX_ALIGN) return;
  const best = new Int32Array((n + 1) * (m + 1));
  const at = (i: number, j: number): number => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const w = worth(start + i, start + j);
      best[at(i, j)] = Math.max(
        best[at(i + 1, j)],
        best[at(i, j + 1)],
        w > 0 ? w + best[at(i + 1, j + 1)] : 0,
      );
    }
  }
  for (let i = 0, j = 0; i < n && j < m;) {
    const w = worth(start + i, start + j);
    if (w > 0 && best[at(i, j)] === w + best[at(i + 1, j + 1)]) take(start + i++, start + j++);
    else if (best[at(i, j)] === best[at(i + 1, j)]) i++;
    else j++;
  }
}

/**
 * The entry of `page` that still reads as the PDF gave it, not one of
 * `claimed`. A heading without a level of its own takes it from the page's
 * title: a title the user gave or took away does not make it the user's.
 */
function untouched(
  page: Page,
  draft: Draft,
  entry: PdfOutlineEntry,
  claimed: ReadonlySet<Held>,
): Held | undefined {
  const isTitle = draft.title === entry.title && draft.titleLevel === entry.level;
  if (isTitle && spot(entry) <= OUTLINE_TOP && !claimed.has("title")) return "title";
  const title = page.pdfOutline?.find((each) => spot(each) <= OUTLINE_TOP);
  const fallback = title ? clampContentsLevel(title.level + 1) : 1;
  const { y } = outlineHeading(page, entry.title, entry, "");
  const near = (section: PageSection): number => Math.abs(section.y - y);
  return draft.sections
    .filter(
      (section) =>
        !claimed.has(section) &&
        section.title === entry.title &&
        (draft.levels.get(section) === entry.level ||
          (section.level === undefined && fallback === entry.level)),
    )
    .sort((a, b) => near(a) - near(b))[0];
}

function draftOf(page: Page): Draft {
  const sections = [...(page.sections ?? [])];
  return {
    title: page.title,
    titleLevel: titleLevelOf(page),
    sections,
    levels: new Map(sections.map((section) => [section, sectionLevelOf(page, section)])),
  };
}

/** The notebook's page of each page of the PDF at `path`: the one that keeps its entries, else the first. */
function pagesOf(doc: InkDocument, path: string): Map<number, Page> {
  const keeping = doc.pages.filter((page) => page.pdfOutline !== undefined);
  return new Map([...pagesByPdfPage(doc.pages, path), ...pagesByPdfPage(keeping, path)]);
}

/** What a changed PDF does to a notebook. */
export interface OutlineUpdate {
  /** The contents that change, each page's whole, ready for `SetPagesContents`. */
  contents: PageContents[];
  /** What each page is to keep now (`Page.pdfOutline`), where that changes. */
  keep: Map<Page, PdfOutlineEntry[]>;
}

/**
 * What the notebook gets now the outline of the PDF at `path` is `items`.
 * Nothing at all for an outline that had entries and has none now: a PDF
 * saved again without its bookmarks says nothing of them.
 */
export function updatedOutline(
  doc: InkDocument,
  path: string,
  items: readonly OutlineItem[],
): OutlineUpdate {
  const pages = pagesOf(doc, path);
  const order = [...pages.entries()].sort(([a], [b]) => a - b).map(([, page]) => page);
  const now = new Map<Page, PdfOutlineEntry[]>();
  for (const item of items.slice(0, MAX_OUTLINE_ITEMS)) {
    const page = pages.get(item.page);
    const entry = outlineEntry(item);
    if (!page || !entry) continue;
    const list = now.get(page);
    if (list) list.push(entry);
    else now.set(page, [entry]);
  }
  const keep = new Map<Page, PdfOutlineEntry[]>();
  const none: OutlineUpdate = { contents: [], keep };
  if (!order.some((page) => page.pdfOutline !== undefined)) {
    for (const [page, entries] of now) keep.set(page, entries);
    // No entries yet: noted on the first page, so the first ones are seen to be new.
    if (now.size === 0 && order.length > 0) keep.set(order[0], []);
    return none;
  }
  const placed = (entries: (page: Page) => readonly PdfOutlineEntry[]): Placed[] =>
    order.flatMap((page) =>
      [...entries(page)].sort((a, b) => spot(a) - spot(b)).map((entry) => ({ page, entry })),
    );
  const old = placed((page) => page.pdfOutline ?? []);
  if (items.length === 0 && old.length > 0) return none;
  for (const page of order) {
    const entries = now.get(page) ?? [];
    const kept = page.pdfOutline ?? [];
    const same = kept.length === entries.length && kept.every((e, i) => sameEntry(e, entries[i]));
    if (!same) keep.set(page, entries);
  }
  if (keep.size === 0) return none;

  const next = matched(
    old,
    placed((page) => now.get(page) ?? []),
  );
  const drafts = new Map<Page, Draft>(order.map((page) => [page, draftOf(page)]));
  const claims = new Map<Page, Set<Held>>(order.map((page) => [page, new Set<Held>()]));
  /** What an entry was, untouched; or that it is the user's now (`null`). */
  const became = new Map<PdfOutlineEntry, { was: Placed; held: Held } | null>();
  old.forEach((was, i) => {
    const claimed = claims.get(was.page)!;
    const held = untouched(was.page, drafts.get(was.page)!, was.entry, claimed);
    if (held) claimed.add(held);
    const match = next[i];
    if (match && held) became.set(match.is.entry, { was, held });
    else if (match?.sure) became.set(match.is.entry, null);
  });

  const nextId = sectionIds(doc);
  const contents: PageContents[] = [];
  for (const page of keep.keys()) {
    const draft = drafts.get(page)!;
    const before = reads(draft);
    for (const held of claims.get(page)!) drop(draft, held);
    const own = new Set([draft.title, ...draft.sections.map((section) => section.title)]);
    for (const entry of now.get(page) ?? []) {
      const from = became.get(entry);
      // The user's own; or new, and the user has put it here already.
      if (from === null || (!from && own.has(entry.title))) continue;
      if (draft.title === undefined && spot(entry) <= OUTLINE_TOP) {
        draft.title = entry.title;
        draft.titleLevel = entry.level;
        continue;
      }
      const section = headingFrom(page, entry, from, nextId);
      draft.sections.push(section);
      draft.levels.set(section, entry.level);
    }
    draft.sections = sortSections(draft.sections) ?? [];
    if (reads(draft) !== before) contents.push(contentsOf(page, draft));
  }
  return { contents, keep };
}

/** What a page's contents say and where, to see whether they changed. */
function reads({ title, titleLevel, sections, levels }: Draft): string {
  const headings = (sortSections(sections) ?? []).map((section) => {
    const { id, x, y, title: name } = section;
    return [id, x, y, name, levels.get(section)];
  });
  return JSON.stringify([title, title === undefined ? 0 : titleLevel, headings]);
}

/** The heading of `entry` on `page`; one that was there keeps its id, so links to it hold, and its spot unless the PDF moved it. */
function headingFrom(
  page: Page,
  entry: PdfOutlineEntry,
  from: { was: Placed; held: Held } | undefined,
  nextId: () => string,
): PageSection {
  const held = from?.was.page === page && from.held !== "title" ? from.held : null;
  const made = outlineHeading(page, entry.title, entry, held?.id ?? nextId());
  if (!held || !from) return made;
  const stayed = Math.abs(spot(from.was.entry) - spot(entry)) <= SAME_SPOT;
  return { ...held, title: entry.title, y: stayed ? held.y : made.y };
}

function drop(draft: Draft, held: Held): void {
  if (held === "title") draft.title = undefined;
  else draft.sections = draft.sections.filter((section) => section !== held);
}

/** A draft as the page's new contents: a heading's level is stored only where it differs from its default. */
function contentsOf(page: Page, draft: Draft): PageContents {
  const titled: Page = { ...page, title: draft.title, titleLevel: draft.titleLevel };
  const fallback = sectionDefaultLevel(titled);
  const sections = draft.sections.map((section) => {
    const { level: _old, ...bare } = section;
    const level = draft.levels.get(section) ?? fallback;
    return level === fallback ? bare : { ...bare, level };
  });
  return {
    page,
    title: draft.title,
    titleLevel: draft.title === undefined ? undefined : draft.titleLevel,
    sections: sortSections(sections),
  };
}

/** What a page stored of its PDF's outline, or nothing when it stored none. */
export function readPdfOutlineEntries(raw: unknown): { pdfOutline?: PdfOutlineEntry[] } {
  if (!Array.isArray(raw)) return {};
  const pdfOutline: PdfOutlineEntry[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const { title, level, x, y } = item as Record<string, unknown>;
    const name = normalizePageTitle(title);
    if (name === undefined) continue;
    const fraction = (value: unknown): value is number =>
      typeof value === "number" && value >= 0 && value <= 1;
    pdfOutline.push({
      title: name,
      level: readContentsLevel(level) ?? 1,
      ...(fraction(x) ? { x } : {}),
      ...(fraction(y) ? { y } : {}),
    });
  }
  return { pdfOutline };
}
