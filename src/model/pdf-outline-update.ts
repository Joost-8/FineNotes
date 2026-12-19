/**
 * A PDF whose own outline changed after its pages came in (discussion #185):
 * the notebook's contents follow it, and leave the user's own work alone.
 *
 * Each page keeps what the outline gave it (`Page.pdfOutline`). When the PDF
 * changes, that is compared with what the outline says now, page by page:
 *
 * - An entry the PDF dropped, renamed or moved is dropped, renamed or moved
 *   in the contents, when it still reads as the PDF gave it (title, level).
 * - One the user renamed, moved to another level or removed stays as the
 *   user left it.
 * - One new in the PDF is added, as on an import.
 *
 * A page from before this kept nothing: there only entries whose title and
 * place the page does not have yet are added, and none is removed.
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

/** Take the entries `a` and `b` share out of both; what is left of each. */
function differences(
  a: readonly PdfOutlineEntry[],
  b: readonly PdfOutlineEntry[],
): { gone: PdfOutlineEntry[]; fresh: PdfOutlineEntry[]; kept: PdfOutlineEntry[] } {
  const fresh = [...b];
  const gone: PdfOutlineEntry[] = [];
  const kept: PdfOutlineEntry[] = [];
  for (const entry of a) {
    const i = fresh.findIndex((other) => sameEntry(entry, other));
    if (i < 0) gone.push(entry);
    else kept.push(...fresh.splice(i, 1));
  }
  return { gone, fresh, kept };
}

/** Take out of `fresh` the entry `gone` has become: the same title elsewhere on the page, or another title in its place. */
function takeSuccessor(
  gone: PdfOutlineEntry,
  fresh: PdfOutlineEntry[],
): PdfOutlineEntry | undefined {
  let i = fresh.findIndex((entry) => entry.title === gone.title);
  if (i < 0) {
    let near = NEAR_SPOT;
    fresh.forEach((entry, at) => {
      const d = Math.abs(spot(entry) - spot(gone));
      if (d <= near && (i < 0 || d < near)) {
        near = d;
        i = at;
      }
    });
  }
  return i < 0 ? undefined : fresh.splice(i, 1)[0];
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

/**
 * The contents the notebook's pages of the PDF at `path` get now its outline
 * is `items`, each changed page's whole, ready for `SetPagesContents`. Empty
 * when nothing the user sees would change, and for an outline without
 * entries: a PDF saved again without its bookmarks says nothing of them.
 */
export function updatedOutline(
  doc: InkDocument,
  path: string,
  items: readonly OutlineItem[],
): PageContents[] {
  if (items.length === 0) return [];
  const now = new Map<number, PdfOutlineEntry[]>();
  for (const item of items.slice(0, MAX_OUTLINE_ITEMS)) {
    const entry = outlineEntry(item);
    if (!entry) continue;
    const list = now.get(item.page);
    if (list) list.push(entry);
    else now.set(item.page, [entry]);
  }

  const work: { page: Page; draft: Draft; fresh: PdfOutlineEntry[]; changed: boolean }[] = [];
  /** Titles of entries the PDF dropped from a page where the user had changed or removed them. */
  const usersOwn = new Set<string>();
  const pages = pagesByPdfPage(doc.pages, path);
  for (const [number, page] of pages) {
    const draft = draftOf(page);
    const entries = now.get(number) ?? [];
    if (page.pdfOutline === undefined) {
      const fresh = entries.filter((entry) => !alreadyThere(page, draft, entry));
      work.push({ page, draft, fresh, changed: false });
      continue;
    }
    const { gone, fresh, kept } = differences(page.pdfOutline, entries);
    const claimed = new Set<Held>();
    for (const entry of kept) {
      const held = untouched(draft, entry, claimed);
      if (held) claimed.add(held);
    }
    let changed = false;
    for (const entry of gone) {
      const next = takeSuccessor(entry, fresh);
      const held = untouched(draft, entry, claimed);
      if (!held) {
        if (!next) usersOwn.add(entry.title);
        continue;
      }
      claimed.add(held);
      changed = true;
      if (!next) drop(draft, held);
      else if (!follow(page, draft, held, entry, next, claimed)) {
        // A page's title now half way down, or a heading now at its top: made anew.
        drop(draft, held);
        fresh.push(next);
      }
    }
    work.push({ page, draft, fresh, changed });
  }

  const out: PageContents[] = [];
  const shapes = new Map<Page, { page: Page; draft: Draft; changed: boolean }>();
  const additions: OutlineItem[] = [];
  for (const { page, draft, fresh, changed } of work) {
    const shape: Page = {
      ...page,
      title: draft.title,
      titleLevel: draft.titleLevel,
      sections: draft.sections,
    };
    shapes.set(shape, { page, draft, changed });
    if (page.backdrop.kind !== "pdf") continue;
    const at = page.backdrop.page;
    for (const entry of fresh) {
      if (usersOwn.has(entry.title)) continue;
      additions.push({ title: entry.title, depth: entry.level, page: at, x: entry.x, y: entry.y });
    }
  }
  additions.sort((a, b) => a.page - b.page || (a.y ?? 0) - (b.y ?? 0));
  const added = new Map(
    outlineContents(doc, path, additions, [...shapes.keys()]).map((each) => [each.page, each]),
  );
  for (const [shape, { page, draft, changed }] of shapes) {
    const more = added.get(shape);
    if (!changed && !more) continue;
    if (more) {
      const titled: Page = { ...shape, title: more.title, titleLevel: more.titleLevel };
      for (const section of more.sections ?? []) {
        if (!draft.levels.has(section)) draft.levels.set(section, sectionLevelOf(titled, section));
      }
      draft.title = more.title;
      draft.titleLevel = more.titleLevel ?? 1;
      draft.sections = more.sections ?? [];
    }
    out.push(contentsOf(page, draft, now.get(pdfPageOf(page)) ?? []));
  }
  return out;
}

function pdfPageOf(page: Page): number {
  return page.backdrop.kind === "pdf" ? page.backdrop.page : -1;
}

/** Whether a page that kept nothing has `entry` already: its title, or an entry in its place. */
function alreadyThere(page: Page, draft: Draft, entry: PdfOutlineEntry): boolean {
  if (draft.title === entry.title) return true;
  if (draft.title !== undefined && spot(entry) <= OUTLINE_TOP) return true;
  const frame = pdfFrameOf(page.backdrop, page.geometry);
  return draft.sections.some(
    (section) =>
      section.title === entry.title ||
      Math.abs((section.y - frame.y) / frame.height - spot(entry)) <= NEAR_SPOT,
  );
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
function contentsOf(page: Page, draft: Draft, pdfOutline: PdfOutlineEntry[]): PageContents {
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
    pdfOutline,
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
