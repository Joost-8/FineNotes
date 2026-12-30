/**
 * Which page owns what, after a selection moved over joined pages.
 *
 * With the pages joined, every element shows on each page it reaches
 * (`mirrors.ts`), whichever page owns it. The owner still matters: delete,
 * move or take apart that page and the element goes with it. So once a motion
 * is done, whatever lies with its middle on another page is handed to that
 * page. Nothing moves on screen.
 *
 * What belongs together stays together: a sticky note with its ink and text,
 * a shape with the text on it, a table with the writing in it, and shapes
 * joined by an arrow.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Bounds, ShapeConnector } from "../model/document";
import { type ElementLists, MoveElementsToPage } from "../model/selection-commands";
import { dropPageAt } from "./lasso";
import type { PageBox } from "./page-layout";
import { type GroupSelection, type PagePart, partsOf, selectionOf } from "./spread-selection";

/** Where the pages are, and what is measured or known of them. */
export interface HomesPlace {
  boxes: readonly PageBox[];
  boundsOf(part: PagePart): Bounds | null;
  connectorsOf(pageId: string): readonly ShapeConnector[];
}

const KINDS = ["strokes", "images", "textBoxes", "tables", "graphs", "equations"] as const;

type Kind = (typeof KINDS)[number];
interface Item {
  kind: Kind;
  element: { id: string; onSticky?: string; onShape?: string };
  bounds: Bounds | null;
}

function unionBounds(a: Bounds | null, b: Bounds | null): Bounds | null {
  if (!a || !b) return a ?? b;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

function middleOf(b: Bounds): { x: number; y: number } {
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

function partWith(pageId: string, items: readonly Item[]): PagePart {
  const lists: Record<Kind, unknown[]> = {
    strokes: [],
    images: [],
    textBoxes: [],
    tables: [],
    graphs: [],
    equations: [],
  };
  for (const { kind, element } of items) lists[kind].push(element);
  return { pageId, ...(lists as unknown as ElementLists) };
}

/** The things of one page's part, in the groups that stay together. */
function groupsOf(part: PagePart, place: HomesPlace): Item[][] {
  const items: Item[] = KINDS.flatMap((kind) =>
    (part[kind] ?? []).map((element): Item => {
      const item: Item = { kind, element, bounds: null };
      item.bounds = place.boundsOf(partWith(part.pageId, [item]));
      return item;
    }),
  );
  const root = items.map((_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  const join = (a: number, b: number | undefined): void => {
    if (b !== undefined) root[find(a)] = find(b);
  };
  const strokes = new Map<string, number>();
  const images = new Map<string, number>();
  items.forEach(({ kind, element }, i) => {
    if (kind === "strokes") strokes.set(element.id, i);
    if (kind === "images") images.set(element.id, i);
  });
  items.forEach(({ element }, i) => {
    if (element.onSticky !== undefined) join(i, images.get(element.onSticky));
    if (element.onShape !== undefined) join(i, strokes.get(element.onShape));
  });
  for (const { from, to } of place.connectorsOf(part.pageId)) {
    const a = strokes.get(from.stroke);
    if (a !== undefined) join(a, strokes.get(to.stroke));
  }
  items.forEach((table, t) => {
    const frame = table.bounds;
    if (table.kind !== "tables" || !frame) return;
    items.forEach(({ kind, bounds }, i) => {
      if (kind !== "strokes" || !bounds) return;
      const { x, y } = middleOf(bounds);
      if (x >= frame.minX && x <= frame.maxX && y >= frame.minY && y <= frame.maxY) join(i, t);
    });
  });
  const groups = new Map<number, Item[]>();
  items.forEach((item, i) => {
    const at = find(i);
    const group = groups.get(at);
    if (group) group.push(item);
    else groups.set(at, [item]);
  });
  return [...groups.values()];
}

/**
 * The commands that hand everything in `sel` to the page its middle lies on,
 * and the selection as it is after them. No commands when all is at home.
 */
export function homeMoves(
  sel: GroupSelection,
  place: HomesPlace,
): { commands: MoveElementsToPage[]; now: GroupSelection } {
  const { boxes } = place;
  const commands: MoveElementsToPage[] = [];
  const landed: PagePart[] = [];
  for (const part of partsOf(sel)) {
    const from = boxes.find((box) => box.id === part.pageId);
    if (!from) {
      landed.push(part);
      continue;
    }
    const byPage = new Map<PageBox, Item[]>([[from, []]]);
    for (const group of groupsOf(part, place)) {
      const bounds = group.reduce<Bounds | null>(
        (all, item) => unionBounds(all, item.bounds),
        null,
      );
      let to = from;
      if (bounds) {
        const { x, y } = middleOf(bounds);
        to = boxes[dropPageAt(boxes, { x: from.x + x, y: from.y + y })] ?? from;
      }
      byPage.set(to, [...(byPage.get(to) ?? []), ...group]);
    }
    for (const [to, items] of byPage) {
      const there = partWith(to.id, items);
      landed.push(there);
      if (to === from || items.length === 0) continue;
      commands.push(new MoveElementsToPage(from.id, to.id, there, from.x - to.x, from.y - to.y));
    }
  }
  return { commands, now: commands.length > 0 ? (selectionOf(landed) ?? sel) : sel };
}
