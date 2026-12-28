/**
 * Clear page, kind by kind (discussion #612): which kinds of object a page
 * holds, and the one step that takes the chosen kinds off it. The list
 * itself is `view/clear-kinds-ui.ts`.
 *
 * PURE: no DOM, no Obsidian.
 */

import { t } from "../i18n/translate";
import type { Command } from "./commands";
import { RemoveConnector } from "./connectors";
import type { ImageElement, Page, ShapeConnector, Stroke, TextBoxElement } from "./document";
import { CompositeCommand } from "./page-commands";
import { RemoveElements } from "./selection-commands";
import { isStickyNote, noteIdsOf, withNoteInk, withNoteText } from "./sticky-notes";

/** What a page can hold, in the order the list shows it: ink first. */
export const CLEAR_KINDS = [
  "handwriting",
  "highlighter",
  "shapes",
  "arrows",
  "tape",
  "images",
  "stickyNotes",
  "textBoxes",
  "tables",
  "graphs",
  "equations",
] as const;

export type ClearKind = (typeof CLEAR_KINDS)[number];

/** The kinds Clear page itself takes: all ink. The list starts with these ticked. */
export const INK_CLEAR_KINDS: ReadonlySet<ClearKind> = new Set<ClearKind>([
  "handwriting",
  "highlighter",
  "shapes",
  "arrows",
  "tape",
]);

/** Whether an element may be cleared at all: on a board, only the layer being worked on. */
export type Clearable = (element: { join?: string; layer?: string }) => boolean;

/** What the list shows for a page. */
export interface ClearChoice {
  pageId: string;
  /** The kinds on the page, in {@link CLEAR_KINDS}' order. */
  kinds: ClearKind[];
  /** A locked picture or note is on the page: it stays, whatever is ticked. */
  locked: boolean;
  /** Set on a board with layers: only the layer in use is listed, and nothing of one hidden here. */
  layer?: "shown" | "hidden";
}

/** The kind a stroke is, sorted as the eraser sorts ink, with cover tape a kind of its own. */
export function clearKindOfStroke(stroke: Pick<Stroke, "tool" | "shape">): ClearKind {
  if (stroke.tool === "tape") return "tape";
  if (stroke.tool === "highlighter") return "highlighter";
  if (stroke.shape === undefined) return "handwriting";
  return stroke.shape === "arrow" ? "arrows" : "shapes";
}

function clearKindOfImage(image: ImageElement): ClearKind {
  return isStickyNote(image) ? "stickyNotes" : "images";
}

/** The arrows joining two shapes that are drawn, both shapes being clearable. */
function joiningArrows(page: Page, may: Clearable): ShapeConnector[] {
  if (!page.connectors || page.connectors.length === 0) return [];
  const shapes = new Set(page.strokes.filter(may).map((stroke) => stroke.id));
  return page.connectors.filter((c) => shapes.has(c.from.stroke) && shapes.has(c.to.stroke));
}

/** The text boxes of the page itself: a note's text goes with its note, never on its own (the lasso's rule). */
function pageText(page: Page, may: Clearable): TextBoxElement[] {
  const notes = noteIdsOf(page.images);
  return page.textBoxes.filter(
    (box) => may(box) && !(box.onSticky !== undefined && notes?.has(box.onSticky)),
  );
}

/**
 * Whether clearing took the last of a page's writing, so that its
 * transcription goes too: no handwriting of its own is left where there was
 * some, or no ink at all. A mirror is another page's ink.
 */
export function writingGone(before: readonly Stroke[], after: readonly Stroke[]): boolean {
  const own = (list: readonly Stroke[]): Stroke[] => list.filter((s) => s.join === undefined);
  const written = (list: readonly Stroke[]): boolean =>
    list.some((s) => clearKindOfStroke(s) === "handwriting");
  const [had, left] = [own(before), own(after)];
  return had.length > 0 && (left.length === 0 || (written(had) && !written(left)));
}

/** The kinds on `page` that can be cleared, and whether something locked stays. */
export function clearChoiceOf(page: Page, may: Clearable): ClearChoice {
  const found = new Set<ClearKind>();
  let locked = false;
  for (const stroke of page.strokes) if (may(stroke)) found.add(clearKindOfStroke(stroke));
  for (const image of page.images) {
    if (!may(image)) continue;
    if (image.locked === true) locked = true;
    else found.add(clearKindOfImage(image));
  }
  if (joiningArrows(page, may).length > 0) found.add("arrows");
  if (pageText(page, may).length > 0) found.add("textBoxes");
  if (page.tables?.some(may)) found.add("tables");
  if (page.graphs?.some(may)) found.add("graphs");
  if (page.equations?.some(may)) found.add("equations");
  return { pageId: page.id, kinds: CLEAR_KINDS.filter((kind) => found.has(kind)), locked };
}

/**
 * Take every element of `kinds` off `page` as one undo step, or null when
 * there is none. A locked picture stays, and a sticky note takes the ink and
 * text on it along, as deleting it does.
 */
export function clearKindsCommand(
  page: Page,
  kinds: ReadonlySet<ClearKind>,
  may: Clearable,
): Command | null {
  const images = page.images.filter(
    (image) => image.locked !== true && may(image) && kinds.has(clearKindOfImage(image)),
  );
  const strokes = withNoteInk(page, {
    strokes: page.strokes.filter((stroke) => may(stroke) && kinds.has(clearKindOfStroke(stroke))),
    images,
  });
  const textBoxes = withNoteText(page, {
    textBoxes: kinds.has("textBoxes") ? pageText(page, may) : [],
    images,
  });
  const tables = kinds.has("tables") ? (page.tables ?? []).filter(may) : [];
  const graphs = kinds.has("graphs") ? (page.graphs ?? []).filter(may) : [];
  const equations = kinds.has("equations") ? (page.equations ?? []).filter(may) : [];
  const arrows = kinds.has("arrows") ? joiningArrows(page, may) : [];
  const lists = [strokes, images, textBoxes, tables, graphs, equations, arrows];
  if (lists.every((list) => list.length === 0)) return null;
  const label = t("surface.command.clearPage");
  return new CompositeCommand(label, [
    ...arrows.map((arrow) => new RemoveConnector(page.id, arrow)),
    new RemoveElements(page.id, { strokes, images, textBoxes, tables, graphs, equations }, label),
  ]);
}
