/**
 * Bringing back what a local copy (a backup, or the journal of unsaved pages)
 * has and the notebook lacks, without ending up with one thing on two pages.
 *
 * The journal keeps each page as it was last edited; the notebook file may
 * hold any older mix of those pages, when it was read before a save landed or
 * after one was cut off half way. So a stroke dragged to another page can
 * still be on its old page in the file, or on both. It goes where the journal
 * has it, and leaves a page only when that page's own entry says it left and
 * it is there on another page: nothing is ever dropped on the way. What the
 * file has and no entry has stays, as it may have come from another device.
 *
 * Pure: no DOM, no Obsidian.
 */

import { type InkDocument, POINT_STRIDE, type Page } from "./document";
import { readDot } from "./provenance";

type Kind = "strokes" | "images" | "textBoxes" | "tables" | "graphs" | "equations";
type Item = { id: string; pts?: number[] };
type Group = { id: string; strokes: string[] };

/** What a backup's "Merge missing ink" brings back: writing and typed text. */
export const BACKUP_KINDS: readonly Kind[] = ["strokes", "textBoxes"];
/** What the journal brings back: everything that can be dragged to another page. */
export const JOURNAL_KINDS: readonly Kind[] = [
  "images",
  "tables",
  "graphs",
  "equations",
  ...BACKUP_KINDS,
];

export interface MissingInk {
  doc: InkDocument;
  addedStrokes: number;
  /** The pages that changed, those something was taken off included. */
  changedPages: string[];
}

/** Half a stored step either way on both ends: two stored copies of one shape, moved. */
const SAME_SHAPE = 0.03;

const itemsOf = (page: Page, kind: Kind): readonly Item[] =>
  (page[kind] as readonly Item[] | undefined) ?? [];

/**
 * `target` with what `source` has and it lacks. `left` says whether the
 * element `id` is known to have left a page; without it nothing is taken off.
 */
export function addMissing(
  target: InkDocument,
  source: InkDocument,
  kinds: readonly Kind[],
  left: (pageId: string, kind: Kind, id: string) => boolean = () => false,
): MissingInk {
  const pages = target.pages.map((page) => ({ ...page }));
  const byId = new Map(pages.map((page) => [page.id, page]));
  const changed = new Set<string>();
  const homes = new Map(kinds.map((kind) => [kind, homesOf(pages, kind)]));
  let addedStrokes = 0;

  for (const from of source.pages) {
    let page = byId.get(from.id);
    if (!page) {
      // A page the notebook lacks: all of it, its elements then added one by one.
      page = { ...from };
      for (const kind of kinds) setItems(page, kind, []);
      pages.push(page);
      byId.set(page.id, page);
      changed.add(page.id);
    }
    const came = new Set<string>();
    for (const kind of kinds) {
      const here = new Set(itemsOf(page, kind).map((item) => item.id));
      const missing: Item[] = [];
      for (const item of itemsOf(from, kind)) {
        let elsewhere = false;
        for (const other of homes.get(kind)?.get(item.id) ?? []) {
          if (other === page) continue;
          const twin = itemsOf(other, kind).find((each) => each.id === item.id);
          if (!twin || !sameThing(twin, item)) continue;
          if (!left(other.id, kind, item.id)) {
            elsewhere = true;
            continue;
          }
          takeOff(other, kind, twin);
          changed.add(other.id);
        }
        if (here.has(item.id) || elsewhere) continue;
        here.add(item.id);
        missing.push(item);
      }
      if (missing.length === 0) continue;
      setItems(page, kind, [...itemsOf(page, kind), ...missing]);
      changed.add(page.id);
      if (kind !== "strokes") continue;
      addedStrokes += missing.length;
      for (const { id } of missing) came.add(id);
    }
    if (came.size > 0) bringGroups(page, from, came);
  }
  return { doc: { ...target, pages }, addedStrokes, changedPages: [...changed] };
}

/** The pages each element id of one kind is on: a big notebook is looked through once. */
function homesOf(pages: readonly Page[], kind: Kind): Map<string, Page[]> {
  const homes = new Map<string, Page[]>();
  for (const page of pages) {
    for (const { id } of itemsOf(page, kind)) {
      const on = homes.get(id);
      if (on) on.push(page);
      else homes.set(id, [page]);
    }
  }
  return homes;
}

/**
 * Whether two elements with one id on two pages are one thing. Ids made since
 * notebooks are kept as page files are never used twice; older ones may be
 * (`t1` on every page), so those must also look the same but for their place.
 */
function sameThing(a: Item, b: Item): boolean {
  if (readDot(a.id)) return true;
  const plain = (item: Item): string => {
    const rest: Record<string, unknown> = { ...item };
    for (const key of ["x", "y", "pts", "t0", "onSticky", "layer"]) delete rest[key];
    return JSON.stringify(Object.entries(rest).sort(([k], [l]) => (k < l ? -1 : 1)));
  };
  return plain(a) === plain(b) && sameShape(a.pts ?? [], b.pts ?? []);
}

/** Whether two strokes' points differ by one shift only. */
function sameShape(a: readonly number[], b: readonly number[]): boolean {
  return (
    a.length === b.length &&
    a.every((value, i) => {
      const axis = i % POINT_STRIDE;
      const shift = axis < 2 ? b[axis] - a[axis] : 0;
      return Math.abs(b[i] - value - shift) <= SAME_SHAPE;
    })
  );
}

function setItems(page: Page, kind: Kind, items: readonly Item[]): void {
  Object.assign(page, { [kind]: items });
}

/** Take an element off a page; a link or task goes with the last of its strokes. */
function takeOff(page: Page, kind: Kind, gone: Item): void {
  setItems(
    page,
    kind,
    itemsOf(page, kind).filter((item) => item !== gone),
  );
  if (kind !== "strokes") return;
  const without = <T extends Group>(groups: readonly T[]): T[] =>
    groups
      .map((group) =>
        group.strokes.includes(gone.id)
          ? { ...group, strokes: group.strokes.filter((id) => id !== gone.id) }
          : group,
      )
      .filter((group) => group.strokes.length > 0);
  if (page.links) page.links = without(page.links);
  if (page.tasks) page.tasks = without(page.tasks);
}

/** The links and tasks of the strokes that `came` back onto `page`, as `from` has them. */
function bringGroups(page: Page, from: Page, came: ReadonlySet<string>): void {
  const strokes = new Set(page.strokes.map((stroke) => stroke.id));
  const more = <T extends Group>(has: readonly T[] | undefined, all: readonly T[] = []): T[] => {
    const ids = new Set(has?.map((group) => group.id));
    return all.filter(
      (group) =>
        !ids.has(group.id) &&
        group.strokes.some((id) => came.has(id)) &&
        group.strokes.every((id) => strokes.has(id)),
    );
  };
  const links = more(page.links, from.links);
  if (links.length > 0) page.links = [...(page.links ?? []), ...links];
  const tasks = more(page.tasks, from.tasks);
  if (tasks.length > 0) page.tasks = [...(page.tasks ?? []), ...tasks];
}
