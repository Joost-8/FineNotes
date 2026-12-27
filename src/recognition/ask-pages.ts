/**
 * Ask AI's new pages and changed paper, made on a notebook's document: the
 * open one's, each command through its undo, or that of a notebook the AI
 * made in this chat and nobody has open.
 *
 * PURE: no DOM, no Obsidian.
 */

import { AddPage, type Command } from "../model/commands";
import { SetPageTitle } from "../model/contents";
import { isDarkColor } from "../model/cover";
import type { InkDocument, Page } from "../model/document";
import { AddTextBoxToPage, SetPageTemplate } from "../model/page-commands";
import { nextElementId, textBoxFrame } from "./ai-placement";
import { type NewPage, type PaperWish, changedPaper, newPageAfter } from "./ask-paper";

/** A notebook the AI's pages go in. */
export interface PageBook {
  doc: InkDocument;
  /** The names in My templates, which tell a page's paper from a PDF's own page. */
  templates: ReadonlySet<string>;
  /** Makes the edit at once. */
  apply: (command: Command) => void;
}

/** What {@link addNewPages} did: the first page added (1-based), how many, and what stopped it. */
export interface AddedPages {
  first: number;
  count: number;
  error: string | null;
}

/** Write a new page's title and text on it. */
export function fillPage(book: PageBook, page: Page, asked: NewPage): void {
  if (asked.title) book.apply(new SetPageTitle(page, asked.title));
  if (!asked.text) return;
  const frame = textBoxFrame(page.geometry, null);
  const paper = page.backdrop.kind === "pdf" ? undefined : page.backdrop.paperColor;
  book.apply(
    new AddTextBoxToPage(page.id, {
      id: nextElementId(book.doc, "t"),
      x: frame.x,
      y: frame.y,
      w: frame.w,
      text: asked.text,
      color: paper && isDarkColor(paper) ? "#f1f1f1" : "#1a1a1a",
      fontSize: 22,
    }),
  );
}

/** Add `pages` after page `after` (1-based; 0: before the first), each on the paper it asks for. */
export function addNewPages(book: PageBook, pages: readonly NewPage[], after: number): AddedPages {
  let count = 0;
  for (const asked of pages) {
    const made = newPageAfter(book.doc, after + count, asked, book.templates);
    if (typeof made === "string") return { first: after + 1, count, error: made };
    book.apply(new AddPage(made.index, made.page));
    count++;
    fillPage(book, made.page, asked);
  }
  return { first: after + 1, count, error: null };
}

/** Put pages `numbers` (1-based) on the paper asked for; what is on them stays where it is. */
export function changePapers(
  book: PageBook,
  numbers: readonly number[],
  wish: PaperWish,
): { done: number[]; text: string } {
  const done: number[] = [];
  const left: string[] = [];
  for (const number of numbers) {
    const page = book.doc.pages[number - 1];
    const paper = page ? changedPaper(page, wish, book.templates) : "it is not in the notebook.";
    if (!page || typeof paper === "string") {
      left.push(`Page ${number}: ${typeof paper === "string" ? paper : ""}`);
      continue;
    }
    book.apply(new SetPageTemplate(page, paper.backdrop, paper.geometry));
    done.push(number);
  }
  const what = done.length === 1 ? "one page" : `${done.length} pages`;
  return { done, text: [`Changed the paper of ${what}.`, ...left].join("\n") };
}
