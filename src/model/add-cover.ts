/**
 * "Add cover": a cover page in front of a notebook made without one, most of
 * all one made from a PDF, which Home otherwise shows by the PDF's first page
 * (discussion #530). It is the page the New notebook dialog makes: a design,
 * its colour and the title, in the shape of the notebook's own pages. From
 * there it is a cover like any other: Change cover gives it another design or
 * a picture, and deleting it gives the PDF's page back its place on Home.
 *
 * Pure: no DOM, no Obsidian.
 */

import { coverMonogramBox, coverTitleBox } from "./cover";
import { notebookShape } from "./cover-image";
import { type InkDocument, type Page, isCoverRuling } from "./document";
import { mintedId } from "./dot-ids";
import { isInlineSketchPage } from "./inline-sketch";
import {
  DEFAULT_NOTEBOOK_CHOICES,
  type NotebookChoices,
  cleanTitle,
  defaultTitle,
} from "./new-notebook";
import { nextPageId } from "./page-commands";
import { coverBackdrop, sizeGeometry } from "./templates";

/**
 * Whether "Add cover" belongs on page `index` of `doc`: the first page of a
 * notebook that does not open on a cover. Not a note's handwriting blocks
 * (`hw-…`): a notebook of those alone is the note's, and takes its next one.
 */
export function canAddCover(doc: InkDocument, index = 0): boolean {
  const first = doc.pages[0];
  if (index !== 0 || !first || doc.single === true || doc.endless === true) return false;
  if (isInlineSketchPage(first)) return false;
  return first.backdrop.kind === "pdf" || !isCoverRuling(first.backdrop.kind);
}

/**
 * The cover page for `doc`, named `title`, in the design and colour last
 * chosen for a new notebook (the dialog's own where that was "No cover").
 */
export function coverPageFor(
  doc: InkDocument,
  title: string,
  choices: Pick<NotebookChoices, "cover" | "coverColor">,
): Page {
  const design = choices.cover === "none" ? DEFAULT_NOTEBOOK_CHOICES.cover : choices.cover;
  const kind = design === "none" ? "cover-gradient" : design;
  const backdrop = coverBackdrop(kind, choices.coverColor);
  const page: Page = {
    id: nextPageId(doc),
    kind: "ink",
    geometry: sizeGeometry(DEFAULT_NOTEBOOK_CHOICES.size, false),
    backdrop,
    strokes: [],
    images: [],
    textBoxes: [],
  };
  page.geometry = notebookShape(doc, page) ?? page.geometry;
  const text = cleanTitle(title) || defaultTitle("notebook");
  const color = backdrop.paperColor ?? "";
  let last = 0;
  for (const { textBoxes } of doc.pages)
    for (const { id } of textBoxes) last = Math.max(last, Number(/^t(\d+)$/.exec(id)?.[1] ?? 0));
  const boxId = (): string => mintedId(doc) ?? `t${++last}`;
  // The big letter first, so the title is drawn over it.
  const letter = coverMonogramBox(kind, page.geometry, color, text, boxId());
  if (letter) page.textBoxes.push(letter);
  page.textBoxes.push(coverTitleBox(kind, page.geometry, color, text, boxId()));
  return page;
}
