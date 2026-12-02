/**
 * Page menu actions that copy a page out of the notebook: its link
 * (Copy link to page), or the page itself (Copy page, FineNotes#387), and
 * Paste page, which brings a copied page in. Kept out of `ink-view.ts`, which
 * only routes the menu's choice here.
 */

import { type App, Notice, type TFile } from "obsidian";
import { t } from "../i18n/translate";
import type { InkDocument } from "../model/document";
import { PastePages, pageClipboard } from "../model/page-clipboard";
import { transferRefusal } from "../model/page-transfer";
import type { InkSurface } from "./ink-surface";
import { pageLinkLabel } from "./page-embed-model";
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
