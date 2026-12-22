/**
 * Page menu actions that copy a page out of the notebook: its link
 * (Copy link to page), or the page itself (Copy page, FineNotes#387), and
 * Paste page, which brings a copied page in. Kept out of `ink-view.ts`, which
 * only routes the menu's choice here.
 */

import { type App, Notice, type TFile } from "obsidian";
import { t } from "../i18n/translate";
import type { InkDocument } from "../model/document";
import { isInlineSketchPage } from "../model/inline-sketch";
import { PastePages, pageClipboard } from "../model/page-clipboard";
import { transferRefusal } from "../model/page-transfer";
import type { InkSurface } from "./ink-surface";
import { pageLinkLabel } from "./page-embed-model";
import type { PageAction } from "./page-sidebar";
import { writeSystemText } from "./system-clipboard";

/**
 * Copy a link that opens `file` on page `index` (0-based), in the vault's own
 * link style: `[[Physics.ink#page=3|Physics, page 3]]`. GoodNotes' address bar
 * always holds one; the view's `setEphemeralState` reads it back.
 */
export function copyPageLink(app: App, file: TFile, index: number): void {
  const page = index + 1;
  const link = app.fileManager.generateMarkdownLink(
    file,
    "",
    `#page=${page}`,
    pageLinkLabel(file.basename, page),
  );
  void writeSystemText(link).then(
    () => new Notice(t("view.link.pageCopied", { page })),
    () => new Notice(t("view.clipboardUnavailable")),
  );
}

/**
 * Copy an embed link for an inline handwriting page (`hw-…`), in the vault's
 * own link style: `![[Notes.notebook.md#id=hw-…]]`.
 */
export function copyPageEmbed(app: App, file: TFile, pageId: string): void {
  const link = app.fileManager.generateMarkdownLink(file, "", `#id=${pageId}`);
  const embed = link.startsWith("!") ? link : `!${link}`;
  void writeSystemText(embed).then(
    () => new Notice(t("view.link.embedCopied")),
    () => new Notice(t("view.clipboardUnavailable")),
  );
}

/** Copy the embed that shows frame `name` of `file` in a note, in the vault's link style. */
export function copyRegionLink(app: App, file: TFile | null, name: string): void {
  if (!file) return;
  const link = app.fileManager.generateMarkdownLink(file, "", `#${name}`);
  void writeSystemText(link.startsWith("!") ? link : `!${link}`).then(
    () => new Notice(t("view.region.linkCopied")),
    () => new Notice(t("view.clipboardUnavailable")),
  );
}

export { isInlineSketchPage } from "../model/inline-sketch";

/** Copy an embed link for page `index` if it is an inline handwriting (`hw-…`) page. */
export function copyPageEmbedAt(
  app: App,
  file: TFile | null,
  doc: InkDocument | undefined,
  index: number,
): void {
  const page = doc?.pages[index];
  if (file && page && isInlineSketchPage(page)) copyPageEmbed(app, file, page.id);
}

/**
 * Run a read-only page menu action (`copy-link`, `copy-embed`, `copy-page`),
 * which works even on a protected notebook. Returns true if handled.
 */
export function runReadOnly(
  action: PageAction,
  app: App,
  file: TFile | null,
  doc: InkDocument | undefined,
  index: number,
): boolean {
  if (action === "copy-link") {
    if (file) copyPageLink(app, file, index);
    return true;
  }
  if (action === "copy-embed") {
    copyPageEmbedAt(app, file, doc, index);
    return true;
  }
  if (action === "copy-page") {
    copyPage(doc, index);
    return true;
  }
  return false;
}

/** Copy page `index` of `doc` for Paste page, in this notebook or another. */
export function copyPage(doc: InkDocument | undefined, index: number): void {
  const page = doc?.pages[index];
  if (!page) return;
  pageClipboard.put([page]);
  new Notice(t("view.pageCopied", { page: index + 1 }));
}

/**
 * Paste the copied page after page `index`, as one undo step, and show it.
 * False when nothing was pasted.
 */
export function pastePageAfter(surface: InkSurface, index: number): boolean {
  if (pageClipboard.isEmpty) return false;
  const refusal = transferRefusal(surface.document);
  if (refusal) {
    new Notice(refusal);
    return false;
  }
  const paste = new PastePages(pageClipboard.pages, index + 1);
  surface.applyCommand(paste);
  surface.goToPage(paste.index, true);
  return true;
}
