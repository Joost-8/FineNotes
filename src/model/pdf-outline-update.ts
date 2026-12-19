/**
 * A PDF whose own outline changed after its pages came in (discussion #185):
 * the notebook's contents follow it, and leave the user's own work alone.
 *
 * Each page keeps what the outline gave it (`Page.pdfOutline`). When the PDF
 * changes, the entries kept are matched with those it has now, across the
 * whole notebook: a page put in front moves every entry, and an "Exercises"
 * in each chapter must be matched with its own. Then:
 *
 * - An entry the PDF dropped, renamed or moved is dropped, renamed or moved
 *   in the contents, when it still reads as the PDF gave it (title, level).
 * - One the user renamed, moved to another level or removed stays as the
 *   user left it.
 * - One new in the PDF is added, as on an import.
 *
 * A notebook from before this kept nothing to compare with. Nothing in its
 * contents changes then: what the PDF has now is kept, to follow from there.
 *
 * PURE: no DOM, no Obsidian.
 */

import {
  type PageContents,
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
  pdfFrameOf,
} from "./document";
import {
  MAX_OUTLINE_ITEMS,
  OUTLINE_TOP,
  type OutlineItem,
  outlineContents,
  outlineEntry,
  pagesByPdfPage,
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

/**
 * For each of `old`, the one of `now` it has become, or nothing; and those of
 * `now` that are new. First the longest run of titles in the same order
 * (an entry that did not move at all counting for more), then a title that
 * moved out of order, then a new title where the old one stood.
 */
function matched(
  old: readonly Placed[],
  now: readonly Placed[],
): { next: (Placed | undefined)[]; fresh: Placed[] } {
  const next = new Array<number>(old.length).fill(-1);
  const taken = new Set<number>();
  const take = (i: number, j: number): void => {
    next[i] = j;
    taken.add(j);
  };
  align(old, now, take);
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
  return {
    next: next.map((j) => (j < 0 ? undefined : now[j])),
    fresh: now.filter((_, j) => !taken.has(j)),
  };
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

/** The entry of `draft` that still reads as the PDF gave it, not one of `claimed`. */
function untouched(draft: Draft, entry: PdfOutlineEntry, claimed: Set<Held>): Held | undefined {
  const isTitle = draft.title === entry.title && draft.titleLevel === entry.level;
  if (isTitle && !claimed.has("title")) return "title";
  return draft.sections.find(
    (section) =>
      !claimed.has(section) &&
      section.title === entry.title &&
      draft.levels.get(section) === entry.level,
  );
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

  const { next, fresh } = matched(
    old,
    placed((page) => now.get(page) ?? []),
  );
  const drafts = new Map<Page, Draft>(order.map((page) => [page, draftOf(page)]));
  const changed = new Set<Page>();
  const claims = new Map<Page, Set<Held>>();
  const claimsOn = (page: Page): Set<Held> => {
    const on = claims.get(page) ?? new Set<Held>();
    claims.set(page, on);
    return on;
  };
  const stays = (was: Placed, is: Placed | undefined): boolean =>
    is !== undefined && is.page === was.page && sameEntry(was.entry, is.entry);
  // Those that stay first, so that a changed one of the same title does not take their place.
  old.forEach((was, i) => {
    if (!stays(was, next[i])) return;
    const held = untouched(drafts.get(was.page)!, was.entry, claimsOn(was.page));
    if (held) claimsOn(was.page).add(held);
  });
  old.forEach((was, i) => {
    const is = next[i];
    if (stays(was, is)) return;
    const draft = drafts.get(was.page)!;
    const held = untouched(draft, was.entry, claimsOn(was.page));
    if (!held) return;
    claimsOn(was.page).add(held);
    changed.add(was.page);
    if (
      is?.page === was.page &&
      follow(was.page, draft, held, was.entry, is.entry, claimsOn(was.page))
    )
      return;
    // Gone, on another page, or turned from a title into a heading: made anew there.
    drop(draft, held);
    if (is) fresh.push(is);
  });

  const shapes = new Map<Page, Page>();
  for (const [page, draft] of drafts) {
    const { title, titleLevel, sections } = draft;
    shapes.set(page, { ...page, title, titleLevel, sections });
  }
  const additions: OutlineItem[] = [];
  for (const { page, entry } of fresh) {
    const draft = drafts.get(page)!;
    const there = [draft.title, ...draft.sections.map((section) => section.title)];
    if (there.includes(entry.title)) continue;
    const { title, level, x, y } = entry;
    additions.push({ title, depth: level, page: pdfPageOf(page), x, y });
  }
  additions.sort((a, b) => a.page - b.page || (a.y ?? 0) - (b.y ?? 0));
  const added = new Map(
    outlineContents(doc, path, additions, [...shapes.values()]).map((each) => [each.page, each]),
  );
  const contents: PageContents[] = [];
  for (const [page, draft] of drafts) {
    const shape = shapes.get(page)!;
    const more = added.get(shape);
    if (!changed.has(page) && !more) continue;
    if (more) {
      const titled: Page = { ...shape, title: more.title, titleLevel: more.titleLevel };
      for (const section of more.sections ?? []) {
        if (!draft.levels.has(section)) draft.levels.set(section, sectionLevelOf(titled, section));
      }
      draft.title = more.title;
      draft.titleLevel = more.titleLevel ?? 1;
      draft.sections = more.sections ?? [];
    }
    contents.push(contentsOf(page, draft));
  }
  return { contents, keep };
}

function pdfPageOf(page: Page): number {
  return page.backdrop.kind === "pdf" ? page.backdrop.page : -1;
}

function drop(draft: Draft, held: Held): void {
  if (held === "title") draft.title = undefined;
  else draft.sections = draft.sections.filter((section) => section !== held);
}

/** Make `held` what the PDF now says it is; false when it would turn from a title into a heading, or back. */
function follow(
  page: Page,
  draft: Draft,
  held: Held,
  was: PdfOutlineEntry,
  next: PdfOutlineEntry,
  claimed: Set<Held>,
): boolean {
  if (held === "title") {
    if (spot(next) > OUTLINE_TOP) return false;
    draft.title = next.title;
    draft.titleLevel = next.level;
    return true;
  }
  if (draft.title === undefined && spot(next) <= OUTLINE_TOP) return false;
  const moved: PageSection = { ...held, title: next.title };
  if (Math.abs(spot(next) - spot(was)) > SAME_SPOT) {
    const frame = pdfFrameOf(page.backdrop, page.geometry);
    moved.y = Math.round(frame.y + spot(next) * frame.height);
  }
  draft.sections = draft.sections.map((section) => (section === held ? moved : section));
  draft.levels.set(moved, next.level);
  claimed.add(moved);
  return true;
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
