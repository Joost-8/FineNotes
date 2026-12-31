/**
 * What goes along with a selected shape (discussion #148, FineNotes#643).
 *
 * The text typed on a shape always does ({@link withShapeLabels}). What is
 * written inside it, ink and text boxes, whichever came first, does while
 * the lasso's "Shapes move with their content" is on
 * ({@link withShapeContent}); off, a box drawn round an answer is picked up
 * on its own (#504).
 *
 * Only for a selection of shapes alone. A lasso round shapes and writing
 * says itself what it takes, and one that only brushed a frame round the
 * page must not take the page.
 *
 * What goes along is never selected by it: the selection stays the shape,
 * so colour and line change the shape only ({@link onlyOwn}).
 *
 * Pure: no DOM, no Obsidian.
 */

import {
  type Bounds,
  POINT_STRIDE,
  type Page,
  type Stroke,
  type TableElement,
  type TextBoxElement,
} from "../model/document";
import { isTape } from "../model/cover-tape";
import type { Command } from "../model/commands";
import type { ElementLists } from "../model/selection-commands";
import { insideShape, shapeBox, takesLabel } from "../model/shape-label";
import { tapesWith } from "../model/tape-groups";
import { type BoxFrame, type LassoFilter, lassoTakesStroke } from "./lasso";
import { isMirror } from "./mirrors";
import type { PageBox } from "./page-layout";
import {
  type GroupSelection,
  type PagePart,
  mapParts,
  pagesUnderLoop,
  partsOf,
  selectionOf,
} from "./spread-selection";

/** The share of a stroke's points that must lie in a shape for it to be written in it. */
const CONTENT_SHARE = 0.9;
/** Points of a stroke looked at, at most: a long one is judged by a sample. */
const MAX_SAMPLES = 40;
/** A text box is looked at on a grid of this many points a side. */
const BOX_GRID = 5;

/** Where things are, and what the lasso may take, as the surface knows it. */
export interface ContentPlace {
  pages: readonly Page[];
  /** What the lasso picks up: what it leaves out, a shape does not bring along either. */
  filter: LassoFilter;
  /** Whether it may be edited: a mirror, or a locked or hidden layer's, may not. */
  owns(pageId: string, element: Stroke | TextBoxElement): boolean;
  /** What a text box covers, as measured on the screen. */
  coverOf(pageId: string, box: TextBoxElement): BoxFrame;
  tableFrameOf(table: TableElement): BoxFrame;
  /** The pages where they lie, when they are joined into one sheet; null when each is its own. */
  joined: readonly PageBox[] | null;
}

/** A copy of a selection: the step, what is then selected, and all that was copied. */
export interface SelectionCopy {
  command: Command;
  own: GroupSelection;
  all: GroupSelection;
}

/** The batch each copy was made in; for this session only, by identity. */
const batches = new WeakMap<object, object>();

/**
 * Remember that `copies` were made together. A copy lands almost on its
 * original, so for a while each box holds the other's writing too; this says
 * whose it is.
 */
export function noteCopies(copies: Pick<ElementLists, "strokes" | "textBoxes">): void {
  const batch = {};
  for (const element of [...copies.strokes, ...copies.textBoxes]) batches.set(element, batch);
}

function together(a: object, b: object): boolean {
  return batches.get(a) === batches.get(b);
}

/** A closed shape as another page sees it, with its box. */
interface Outline {
  shape: Stroke;
  at: Stroke;
  box: Bounds;
}

function outlineOf(shape: Stroke, dx: number, dy: number): Outline | null {
  const shift = (v: number, i: number): number =>
    i % POINT_STRIDE === 0 ? v + dx : i % POINT_STRIDE === 1 ? v + dy : v;
  const at = dx === 0 && dy === 0 ? shape : { ...shape, pts: shape.pts.map(shift) };
  const box = shapeBox(at);
  return box && { shape, at, box };
}

function holdsPoint({ at, box }: Outline, x: number, y: number): boolean {
  return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY && insideShape(at, x, y);
}

/** Whether `stroke` is written in the shape: nearly all of it inside the outline. */
function holdsStroke(outline: Outline, stroke: Stroke): boolean {
  const n = Math.floor(stroke.pts.length / POINT_STRIDE);
  if (n === 0 || stroke === outline.shape) return false;
  const looked = Math.min(n, MAX_SAMPLES);
  let spare = looked - Math.ceil(looked * CONTENT_SHARE);
  for (let i = 0; i < looked; i++) {
    const k = POINT_STRIDE * (looked === 1 ? 0 : Math.round((i * (n - 1)) / (looked - 1)));
    if (!holdsPoint(outline, stroke.pts[k], stroke.pts[k + 1]) && --spare < 0) return false;
  }
  return true;
}

/** Whether a text box is written in the shape: its middle and most of it inside the outline. */
function holdsFrame(outline: Outline, { x, y, w, h }: BoxFrame): boolean {
  if (!holdsPoint(outline, x + w / 2, y + h / 2)) return false;
  let inside = 0;
  for (let i = 0; i < BOX_GRID * BOX_GRID; i++) {
    const col = ((i % BOX_GRID) + 0.5) / BOX_GRID;
    const row = (Math.floor(i / BOX_GRID) + 0.5) / BOX_GRID;
    if (holdsPoint(outline, x + col * w, y + row * h)) inside++;
  }
  return inside * 2 > BOX_GRID * BOX_GRID;
}

/** Whether the middle of `stroke` lies in one of `frames`. */
function writtenIn(frames: readonly BoxFrame[], stroke: Stroke): boolean {
  const box = frames.length > 0 ? shapeBox(stroke) : null;
  if (!box) return false;
  const x = (box.minX + box.maxX) / 2;
  const y = (box.minY + box.maxY) / 2;
  return frames.some((f) => x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h);
}

function shapesAlone(sel: ElementLists): boolean {
  return sel.strokes.length > 0 && sel.strokes.every(takesLabel);
}

/** A selection of shapes with the text typed on them. */
export function withShapeLabels(sel: GroupSelection, pages: readonly Page[]): GroupSelection {
  if (sel.parts) return mapParts(sel, (part) => withShapeLabels(part, pages)) ?? sel;
  if (!shapesAlone(sel)) return sel;
  const ids = new Set(sel.strokes.map((shape) => shape.id));
  const boxes = new Set(sel.textBoxes);
  const page = pages.find((candidate) => candidate.id === sel.pageId);
  for (const box of page?.textBoxes ?? []) {
    if (box.onShape === undefined || !ids.has(box.onShape)) continue;
    if (!isMirror(box) && box.onSticky === undefined) boxes.add(box);
  }
  return boxes.size === sel.textBoxes.length ? sel : { ...sel, textBoxes: [...boxes] };
}

/** The selected shapes that reach page `pageId`, in its space. */
function outlinesOn(pageId: string, sel: GroupSelection, joined: ContentPlace["joined"]) {
  const here = joined?.find((box) => box.id === pageId);
  return partsOf(sel).flatMap((part) => {
    const from = joined?.find((box) => box.id === part.pageId);
    if (part.pageId !== pageId && (!here || !from)) return [];
    const dx = here && from ? from.x - here.x : 0;
    const dy = here && from ? from.y - here.y : 0;
    return part.strokes.flatMap((shape) => outlineOf(shape, dx, dy) ?? []);
  });
}

/** The pages that may hold something written in the selected shapes, theirs first. */
function pagesReached(sel: GroupSelection, joined: ContentPlace["joined"]): Set<string> {
  const ids = new Set(partsOf(sel).map((part) => part.pageId));
  for (const part of joined ? partsOf(sel) : []) {
    const own = joined?.find((box) => box.id === part.pageId);
    for (const shape of own ? part.strokes : []) {
      const box = shapeBox(shape);
      if (!joined || !own || !box) continue;
      for (const page of pagesUnderLoop(joined, own, box, true)) ids.add(page.id);
    }
  }
  return ids;
}

/** What is written in `outlines` on one page, besides what is selected there. */
function writtenOn(
  page: Page,
  outlines: readonly Outline[],
  part: PagePart | undefined,
  place: ContentPlace,
  labels: boolean,
): Pick<ElementLists, "strokes" | "textBoxes"> {
  const { filter } = place;
  const own = new Set<object>([...(part?.strokes ?? []), ...(part?.textBoxes ?? [])]);
  const loose = (element: Stroke | TextBoxElement): boolean =>
    !own.has(element) &&
    !isMirror(element) &&
    element.onSticky === undefined &&
    place.owns(page.id, element);
  // Writing in a table belongs to the table, which stays.
  const tables = (page.tables ?? []).filter((table) => !part?.tables?.includes(table));
  const cells = tables.map((table) => place.tableFrameOf(table));
  const strokes = new Set(
    page.strokes.filter(
      (stroke) =>
        loose(stroke) &&
        lassoTakesStroke(stroke, filter) &&
        outlines.some((outline) => holdsStroke(outline, stroke)) &&
        !writtenIn(cells, stroke),
    ),
  );
  // A copy over its original: each keeps its own writing.
  const others = page.strokes.flatMap((shape) =>
    own.has(shape) || strokes.has(shape) || !takesLabel(shape)
      ? []
      : (outlineOf(shape, 0, 0) ?? []),
  );
  const theirs = (element: object, inside: (outline: Outline) => boolean): boolean =>
    !outlines.some((each) => together(each.shape, element) && inside(each)) &&
    others.some((each) => together(each.shape, element) && inside(each));
  for (const stroke of [...strokes]) {
    if (theirs(stroke, (outline) => holdsStroke(outline, stroke))) strokes.delete(stroke);
  }
  // Tapes that touch are one piece: all of it goes, or none.
  const tapes = page.strokes.filter((stroke) => isTape(stroke) && !isMirror(stroke));
  for (const tape of [...strokes].filter(isTape)) {
    if (tapesWith(tapes, tape).some((each) => !strokes.has(each))) strokes.delete(tape);
  }
  const textBoxes = page.textBoxes.filter((box) => {
    const shape = box.onShape && page.strokes.find((stroke) => stroke.id === box.onShape);
    // Typed on a shape, it goes where that shape goes.
    if (shape)
      return !own.has(box) && !isMirror(box) && (strokes.has(shape) || (labels && own.has(shape)));
    if (!filter.textBoxes || !loose(box)) return false;
    const frame = place.coverOf(page.id, box);
    const inside = (outline: Outline): boolean => holdsFrame(outline, frame);
    return outlines.some(inside) && !theirs(box, inside);
  });
  return { strokes: [...strokes], textBoxes };
}

/**
 * A selection of shapes with what is written in them, after its own things
 * in each list: strokes nearly all inside the outline, text boxes mostly
 * inside it, and the text typed on the shapes (unless `labels` is false: a
 * resize wraps that again at its own size). With the pages joined, what lies
 * in a shape but belongs to the page beside it comes too, on its own page.
 */
export function withShapeContent(
  sel: GroupSelection,
  place: ContentPlace,
  labels = true,
): GroupSelection {
  if (!place.filter.shapeContent || !shapesAlone(sel)) {
    return labels ? withShapeLabels(sel, place.pages) : sel;
  }
  const parts: PagePart[] = [];
  let more = false;
  for (const pageId of pagesReached(sel, place.joined)) {
    const part = partsOf(sel).find((each) => each.pageId === pageId);
    const page = place.pages.find((candidate) => candidate.id === pageId);
    const found =
      page && writtenOn(page, outlinesOn(pageId, sel, place.joined), part, place, labels);
    if (found && found.strokes.length + found.textBoxes.length > 0) more = true;
    const own = part ?? { pageId, strokes: [], images: [], textBoxes: [] };
    parts.push({
      ...own,
      strokes: [...own.strokes, ...(found?.strokes ?? [])],
      textBoxes: [...own.textBoxes, ...(found?.textBoxes ?? [])],
    });
  }
  return (more && selectionOf(parts)) || sel;
}

/** `now` without what only went along: the strokes and text boxes that `own` holds, by identity. */
export function onlyOwn(now: GroupSelection, own: GroupSelection | null): GroupSelection | null {
  const kept = new Set<object>([...(own?.strokes ?? []), ...(own?.textBoxes ?? [])]);
  return mapParts(now, (part) => ({
    ...part,
    strokes: part.strokes.filter((stroke) => kept.has(stroke)),
    textBoxes: part.textBoxes.filter((box) => kept.has(box)),
  }));
}

/** Of `copies` of one page's things, those of what `own` has there: they come first in each list. */
export function ownCopies(copies: PagePart, own: GroupSelection): PagePart {
  const mine = partsOf(own).find((part) => part.pageId === copies.pageId);
  return {
    ...copies,
    strokes: copies.strokes.slice(0, mine?.strokes.length ?? 0),
    textBoxes: copies.textBoxes.slice(0, mine?.textBoxes.length ?? 0),
  };
}
