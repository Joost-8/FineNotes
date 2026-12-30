/**
 * A notebook shown two pages side by side while it scrolls down (discussion
 * #635). A choice each notebook makes for itself, in its settings (the gear)
 * beside Scroll direction, and stored as that one is: in the document, as
 * `meta.twoUp`, only when on, so it follows the notebook to every device and
 * older builds simply ignore it. No page changes: only the layout
 * (`canvas/page-pairs.ts`) puts them elsewhere.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Command } from "./commands";
import { type InkDocument, type TwoUp, isCoverRuling } from "./document";
import { t } from "../i18n/translate";

/** How the pages pair up: 1-2, 3-4, or as in a book: 1 alone, then 2-3, 4-5. */
export type Pairing = "paired" | "alone";

/** `value` as a stored choice, or `undefined` for anything else. */
export function readTwoUp(value: unknown): TwoUp | undefined {
  return value === "auto" || value === "alone" || value === "paired" ? value : undefined;
}

/** Whether "Two pages side by side" is on, whatever else keeps it from showing. */
export function twoUpOn(doc: Pick<InkDocument, "twoUp"> | null): boolean {
  return readTwoUp(doc?.twoUp) !== undefined;
}

/**
 * Whether the first page stands alone: what was chosen, else only a notebook
 * cover does, so that an imported PDF pairs 1-2, 3-4 until told otherwise.
 */
export function firstPageAlone(doc: Pick<InkDocument, "twoUp" | "pages">): boolean {
  if (doc.twoUp === "alone" || doc.twoUp === "paired") return doc.twoUp === "alone";
  const first = doc.pages.find((page) => page.board !== true)?.backdrop;
  return first !== undefined && first.kind !== "pdf" && isCoverRuling(first.kind);
}

/**
 * How this document's pages pair up, or `null` where they do not: the choice
 * is off, the pages run across, or there is no second page. Nor with joined
 * pages: ink over a join is stored on every page it reaches, so pairing them
 * would rewrite the pages each time a tablet is turned.
 */
export function pairingOf(doc: InkDocument): Pairing | null {
  if (!twoUpOn(doc) || doc.joined === true || doc.scroll === "horizontal") return null;
  if (doc.endless === true || doc.single === true) return null;
  let shown = 0;
  for (const page of doc.pages) {
    if (page.board !== true && ++shown > 1) return firstPageAlone(doc) ? "alone" : "paired";
  }
  return null;
}

/**
 * Show a notebook two pages side by side, or (`undefined`) one again. A
 * command like every other change to the note, so it saves with it; off
 * deletes the key, and undo puts back exactly what was there, key order
 * included.
 */
export class SetTwoUp implements Command {
  readonly label = t("surface.command.twoPages");
  private previous: TwoUp | undefined;
  private keyOrder: string[] = [];

  constructor(private readonly choice: TwoUp | undefined) {}

  apply(doc: InkDocument): void {
    this.previous = readTwoUp(doc.twoUp);
    this.keyOrder = Object.keys(doc);
    write(doc, this.choice);
  }

  invert(doc: InkDocument): void {
    const hadKey = "twoUp" in doc;
    write(doc, this.previous);
    if (this.previous && !hadKey) moveBack(doc, this.keyOrder);
  }
}

function write(doc: InkDocument, choice: TwoUp | undefined): void {
  if (choice) doc.twoUp = choice;
  else delete doc.twoUp;
}

/** Re-adding a deleted key appends it: put the keys that came after it behind it again. */
function moveBack(doc: InkDocument, order: readonly string[]): void {
  const record = doc as unknown as Record<string, unknown>;
  for (const key of order.slice(order.indexOf("twoUp") + 1)) {
    if (!(key in record)) continue;
    const value = record[key];
    delete record[key];
    record[key] = value;
  }
}
