/**
 * A lasso selection over more than one page: a loop drawn across pages that
 * stand apart takes what it encloses on each of them.
 *
 * Every element stays on its own page. A {@link GroupSelection} has a home
 * page, in whose space its frame, handles and drags are worked out, and lists
 * everything it holds; when that lies on more than one page, `parts` says
 * what is on which. An edit is made on each part in its own page's space, all
 * as one undo step. A motion then leaves each part on the page its middle
 * lies on, and wholly on it: ink in the gap between two pages shows nowhere.
 *
 * Pages joined into one sheet show ink past their edge, so there nothing is
 * held to a page; what a motion took to another page is handed to it afterwards
 * (`joined-homes.ts`).
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Command } from "../model/commands";
import type { Bounds, InkDocument, TableElement, TextBoxElement } from "../model/document";
import { CompositeCommand } from "../model/page-commands";
import {
  type ElementLists,
  type IdSource,
  MoveElementsToPage,
  ReorientElements,
  ScaleElements,
  TranslateElements,
  copyElements,
  elementsOnPage,
  isEmptySelection,
} from "../model/selection-commands";
import { crossPageDelta, dropPageAt } from "./lasso";
import type { PageBox } from "./page-layout";
import { type TurnMotion, turnCommand } from "./selection-turn";

/** What one page holds of a selection, by identity, in that page's space. */
export interface PagePart extends ElementLists {
  pageId: string;
}

/** A lasso selection. Its lists hold everything, whichever page it is on. */
export interface GroupSelection extends PagePart {
  /** What is on which page, two pages at least; absent when all is on `pageId`. */
  parts?: readonly PagePart[];
}

export function isSpread(sel: GroupSelection | null): boolean {
  return sel?.parts !== undefined;
}

/** The selection page by page: itself, unless it is spread. */
export function partsOf(sel: GroupSelection): readonly PagePart[] {
  return sel.parts ?? [sel];
}

function merged(lists: readonly ElementLists[]): ElementLists {
  return {
    strokes: lists.flatMap((l) => l.strokes),
    images: lists.flatMap((l) => l.images),
    textBoxes: lists.flatMap((l) => l.textBoxes),
    tables: lists.flatMap((l) => l.tables ?? []),
    graphs: lists.flatMap((l) => l.graphs ?? []),
    equations: lists.flatMap((l) => l.equations ?? []),
  };
}

/** One selection of `parts`, at home on the first that holds anything; null when none does. */
export function selectionOf(parts: readonly PagePart[]): GroupSelection | null {
  const byPage = new Map<string, PagePart>();
  for (const part of parts) {
    if (isEmptySelection(part)) continue;
    const there = byPage.get(part.pageId);
    byPage.set(part.pageId, {
      pageId: part.pageId,
      ...(there ? merged([there, part]) : part),
    });
  }
  const held = [...byPage.values()];
  if (held.length === 0) return null;
  if (held.length === 1) return held[0];
  return { pageId: held[0].pageId, ...merged(held), parts: held };
}

/** `sel` with each part changed by `change`. */
export function mapParts(
  sel: GroupSelection,
  change: (part: PagePart) => PagePart,
): GroupSelection | null {
  return selectionOf(partsOf(sel).map(change));
}

/** `sel` as far as it is still on its pages; null when nothing of it is. */
export function selectionStillOn(doc: InkDocument, sel: GroupSelection): GroupSelection | null {
  return selectionOf(
    partsOf(sel).flatMap((part) => {
      const page = doc.pages.find((candidate) => candidate.id === part.pageId);
      return page ? [{ pageId: part.pageId, ...elementsOnPage(page, part) }] : [];
    }),
  );
}

/** One command that makes `edit` on every part; null when no part takes it. */
export function partsCommand(
  sel: GroupSelection,
  edit: (part: PagePart) => Command | null,
): Command | null {
  const commands = partsOf(sel).flatMap((part) => edit(part) ?? []);
  if (commands.length <= 1) return commands[0] ?? null;
  return new CompositeCommand(commands[0].label, commands);
}

/** `loop` (flat pairs, the space of `from`) in the space of `to`. */
export function loopOn(loop: readonly number[], from: PageBox, to: PageBox): number[] {
  return loop.map((v, i) => v + (i % 2 === 0 ? from.x - to.x : from.y - to.y));
}

/**
 * The pages besides `own` that a loop with these bounds (`own`'s space)
 * reaches. With the pages joined, those beside it too: what is on them may
 * show past their edge.
 */
export function pagesUnderLoop(
  boxes: readonly PageBox[],
  own: PageBox,
  loop: Bounds,
  joined: boolean,
): PageBox[] {
  return boxes.filter((box) => {
    if (box.index === own.index || box.parked === true) return false;
    if (joined && Math.abs(box.index - own.index) === 1) return true;
    const x = box.x - own.x;
    const y = box.y - own.y;
    return (
      loop.maxX > x && loop.minX < x + box.width && loop.maxY > y && loop.minY < y + box.height
    );
  });
}

/** Where the surface has the pages, and what it measures. */
export interface SpreadPlace {
  boxes: readonly PageBox[];
  boundsOf(part: PagePart): Bounds | null;
  heightsOf(part: PagePart): ReadonlyMap<TextBoxElement | TableElement, number>;
  /** The pages are one sheet: a part may lie over the join, and keeps its page here. */
  joined?: boolean;
}

/** From the home page's space to `part`'s: take it from a point there to have it here. */
export function partOffset(
  boxes: readonly PageBox[],
  sel: GroupSelection,
  pageId: string,
): { x: number; y: number } {
  if (pageId === sel.pageId) return { x: 0, y: 0 };
  const home = boxes.find((box) => box.id === sel.pageId);
  const here = boxes.find((box) => box.id === pageId);
  return home && here ? { x: here.x - home.x, y: here.y - home.y } : { x: 0, y: 0 };
}

/**
 * Copies of everything selected, all in the home page's space and moved by
 * (dx, dy): for the clipboard, a picture of it, and drawing it on the move.
 */
export function gatherSelection(
  boxes: readonly PageBox[],
  sel: GroupSelection,
  ids: IdSource,
  dx = 0,
  dy = 0,
): ElementLists {
  return merged(
    partsOf(sel).map((part) => {
      const off = partOffset(boxes, sel, part.pageId);
      return copyElements(part, ids, off.x + dx, off.y + dy);
    }),
  );
}

/** What is done to the whole selection, in its home page's space. */
export type SpreadMotion =
  | { kind: "move"; dx: number; dy: number }
  | { kind: "scale"; x: number; y: number; k: number }
  | { kind: "flip"; x: number; y: number; axis: "x" | "y" }
  | { kind: "turn"; motion: TurnMotion };

/** `motion` on one part, but a move: that is planned with the page it ends on. */
function motionCommand(
  part: PagePart,
  motion: Exclude<SpreadMotion, { kind: "move" }>,
  off: { x: number; y: number },
  heights: ReadonlyMap<TextBoxElement | TableElement, number>,
): Command | null {
  if (motion.kind === "scale") {
    return new ScaleElements(part.pageId, part, motion.x - off.x, motion.y - off.y, motion.k);
  }
  if (motion.kind === "flip") {
    const flip = { kind: "flip", axis: motion.axis } as const;
    return new ReorientElements(
      part.pageId,
      part,
      flip,
      motion.x - off.x,
      motion.y - off.y,
      heights,
    );
  }
  const { anchor } = motion.motion;
  const about = { ...motion.motion, anchor: { x: anchor.x - off.x, y: anchor.y - off.y } };
  return turnCommand(part.pageId, part, about, heights);
}

/**
 * Do `motion` to a spread selection, each command handed to `run`, which
 * applies it, and return the selection as it then is.
 */
export function moveSpread(
  sel: GroupSelection,
  motion: SpreadMotion,
  place: SpreadPlace,
  run: (command: Command) => void,
): GroupSelection | null {
  const { boxes } = place;
  const landed: PagePart[] = [];
  for (const part of partsOf(sel)) {
    landed.push(part);
    const from = boxes.find((box) => box.id === part.pageId);
    if (!from) continue;
    let by = { dx: 0, dy: 0 };
    if (motion.kind === "move") by = motion;
    else {
      const off = partOffset(boxes, sel, part.pageId);
      const command = motionCommand(part, motion, off, place.heightsOf(part));
      if (command) run(command);
    }
    if (place.joined) {
      if (by.dx !== 0 || by.dy !== 0) {
        run(new TranslateElements(part.pageId, part, by.dx, by.dy));
      }
      continue;
    }
    const bounds = place.boundsOf(part);
    if (!bounds) continue;
    const middle = {
      x: from.x + (bounds.minX + bounds.maxX) / 2 + by.dx,
      y: from.y + (bounds.minY + bounds.maxY) / 2 + by.dy,
    };
    const to = boxes[dropPageAt(boxes, middle)] ?? from;
    // A copy of the page: on its own page too, a turned or grown part is put wholly inside.
    const d =
      to === from && motion.kind === "move"
        ? keptOn(bounds, by.dx, by.dy, from)
        : crossPageDelta(bounds, by.dx, by.dy, from, { ...to });
    if (to !== from) {
      const { id } = to;
      const dx = d.dx + from.x - to.x;
      const dy = d.dy + from.y - to.y;
      run(new MoveElementsToPage(part.pageId, id, part, dx, dy));
      landed[landed.length - 1] = { ...part, pageId: id };
    } else if (d.dx !== 0 || d.dy !== 0) {
      run(new TranslateElements(part.pageId, part, d.dx, d.dy));
    }
  }
  return selectionOf(landed);
}

/** A move on a part's own page, kept from taking it past an edge further than it already is. */
export function keptOn(
  b: Bounds,
  dx: number,
  dy: number,
  page: { width: number; height: number },
): { dx: number; dy: number } {
  const axis = (lo: number, hi: number, d: number, room: number): number =>
    Math.min(Math.max(d, Math.min(0, -lo)), Math.max(0, room - hi));
  return {
    dx: axis(b.minX, b.maxX, dx, page.width),
    dy: axis(b.minY, b.maxY, dy, page.height),
  };
}
