/**
 * Copy page and Paste page (FineNotes#387): a page copied in one notebook,
 * pasted into this one or another, with its paper (a PDF page included), ink,
 * text boxes and pictures.
 *
 * Like the lasso's clipboard (`clipboard.ts`), it lives in the plugin, shared
 * by every notebook open in this Obsidian window, and never touches the
 * system clipboard, which cannot carry a page. What it holds is a **deep
 * copy** taken when Copy page is chosen, so editing or deleting the original
 * afterwards changes nothing that is pasted. A paste numbers the copy for the
 * notebook it lands in (`prepareTransfer`, as "To another notebook" does);
 * pictures and PDF backdrops point at the same vault files as the original,
 * which the copy does not duplicate.
 *
 * Pure: no DOM, no Obsidian, no file system.
 */

import { t } from "../i18n/translate";
import type { Command } from "./commands";
import { type InkDocument, type Page, insertPage } from "./document";
import { prepareTransfer } from "./page-transfer";

/**
 * A copy of `page` to hold. As with Duplicate page, what marks the original's
 * place stays with it: its bookmark, its line in the contents, its tab and the
 * names links reach it by. Its handwritten tasks and links stay too: the
 * note's text lists a task once, and a pasted copy would list it again.
 * Everything else on the page goes with the copy.
 */
export function pageForClipboard(page: Page): Page {
  const copy = structuredClone(page);
  delete copy.bookmarked;
  delete copy.spots;
  delete copy.title;
  delete copy.titleLevel;
  delete copy.sections;
  delete copy.pdfOutline;
  delete copy.chapters;
  delete copy.regions;
  delete copy.tab;
  delete copy.links;
  delete copy.tasks;
  return copy;
}

/** The pages Copy page holds, for Paste page in any notebook. */
export class PageClipboard {
  private held: readonly Page[] = [];

  /** Hold copies of `pages`, replacing what was held. */
  put(pages: readonly Page[]): void {
    this.held = pages.map(pageForClipboard);
  }

  /** What Paste page would add; empty when nothing was copied. */
  get pages(): readonly Page[] {
    return this.held;
  }

  get isEmpty(): boolean {
    return this.held.length === 0;
  }

  clear(): void {
    this.held = [];
  }
}

/** The one clipboard of this Obsidian window: every notebook view shares it. */
export const pageClipboard = new PageClipboard();

/**
 * Insert copies of `sources` at page index `at` (clamped), in order, as one
 * undo step. The copies are made on the first apply, against the notebook as
 * it is then, and kept, so a redo puts back the very same pages.
 */
export class PastePages implements Command {
  readonly label: string;
  private copies: Page[] | null = null;
  private placedAt = 0;

  constructor(
    private readonly sources: readonly Page[],
    private readonly at: number,
  ) {
    this.label = t("surface.command.pastePage");
  }

  /** The pages this command put in the notebook (empty before it ran). */
  get added(): readonly Page[] {
    return this.copies ?? [];
  }

  /** Where the first pasted page went, once applied. */
  get index(): number {
    return this.placedAt;
  }

  apply(doc: InkDocument): void {
    this.copies ??= prepareTransfer(this.sources, doc);
    let at = Math.max(0, Math.min(doc.pages.length, Math.trunc(this.at)));
    this.placedAt = at;
    for (const copy of this.copies) {
      if (doc.pages.includes(copy)) continue;
      insertPage(doc, at, copy);
      at++;
    }
  }

  invert(doc: InkDocument): void {
    if (!this.copies) return;
    for (const copy of this.copies) {
      const at = doc.pages.indexOf(copy);
      // A notebook keeps one page, whatever was asked.
      if (at >= 0 && doc.pages.length > 1) doc.pages.splice(at, 1);
    }
  }
}
