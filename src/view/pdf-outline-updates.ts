/**
 * Notices that a PDF behind an open notebook's pages has changed, and brings
 * its new outline into the contents (discussion #185, `model/pdf-outline-update`).
 *
 * A PDF is only read again when its file is not the one this device last
 * looked at (its time and size, kept per device), so opening a notebook whose
 * PDFs are as they were costs nothing. It runs a moment after the notebook
 * opened or the file changed: a sync writes a PDF in pieces. The file counts
 * as looked at before it is read, so one that takes the app down is not read
 * again at the next start.
 */

import { type App, Notice, Platform } from "obsidian";
import type { PageContents } from "../model/contents";
import type { InkDocument } from "../model/document";
import type { OutlineItem } from "../model/pdf-outline";
import { updatedOutline } from "../model/pdf-outline-update";
import { t } from "../i18n/translate";

export const OUTLINE_SEEN_KEY = "goodobsidian:pdf-outlines-seen";
/** PDFs remembered per device; the ones longest unseen go first. */
const MAX_SEEN = 400;
const WAIT_MS = 1500;
/** A tablet is not made to read a PDF larger than this on its own, bytes. */
const MAX_TABLET_BYTES = 60e6;

export interface PdfOutlineUpdateHost {
  app: () => App;
  /** The notebook's own pages while they may change; null when they may not now (read-only, a PDF's tab, closed). */
  document: () => InkDocument | null;
  /** The outline of the PDF at `path`; none when it cannot be read. */
  read: (path: string) => Promise<OutlineItem[]>;
  /** Put `contents` in as one undo step; gives back its undo, which takes what the pages had `before`. */
  apply: (contents: PageContents[], label: string) => (before: PageContents[]) => void;
}

function readSeen(raw: unknown): Record<string, string> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

export class PdfOutlineUpdates {
  private timer = 0;
  private running = false;

  constructor(private readonly host: PdfOutlineUpdateHost) {}

  /** Look again shortly: the notebook opened, or a file it shows changed. */
  schedule(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.check(), WAIT_MS);
  }

  stop(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
  }

  async check(): Promise<void> {
    if (this.running) return this.schedule();
    this.running = true;
    try {
      const doc = this.host.document();
      if (!doc) return;
      const paths = new Set<string>();
      for (const { backdrop } of doc.pages) if (backdrop.kind === "pdf") paths.add(backdrop.path);
      for (const path of paths) await this.look(doc, path);
    } finally {
      this.running = false;
    }
  }

  private async look(doc: InkDocument, path: string): Promise<void> {
    const app = this.host.app();
    const stat = app.vault.getFileByPath(path)?.stat;
    if (!stat) return;
    const stamp = `${stat.mtime}:${stat.size}`;
    const seen = readSeen(app.loadLocalStorage(OUTLINE_SEEN_KEY) as unknown)[path];
    if (seen === stamp) return;
    // Never looked at here, and nothing kept to compare with: this is the PDF from now on.
    const kept = doc.pages.some(
      ({ backdrop, pdfOutline }) =>
        pdfOutline !== undefined && backdrop.kind === "pdf" && backdrop.path === path,
    );
    this.remember(path, stamp);
    if (seen === undefined && !kept) return;
    if (Platform.isMobile && stat.size > MAX_TABLET_BYTES) return;
    const items = await this.host.read(path);
    // Another notebook, or a read-only one, by now: looked at again when it opens.
    if (this.host.document() !== doc) return this.remember(path, seen);
    const contents = updatedOutline(doc, path, items);
    if (contents.length === 0) return;
    const before = contents.map(({ page }) => ({
      page,
      title: page.title,
      titleLevel: page.titleLevel,
      sections: page.sections,
    }));
    const undo = this.host.apply(contents, t("view.contents.fromPdf"));
    this.say(() => undo(before));
  }

  /** Note `stamp` as the file looked at last; without one, as never looked at. */
  private remember(path: string, stamp: string | undefined): void {
    const app = this.host.app();
    const { [path]: _old, ...rest } = readSeen(app.loadLocalStorage(OUTLINE_SEEN_KEY) as unknown);
    const entries = Object.entries(rest);
    if (stamp !== undefined) entries.push([path, stamp]);
    app.saveLocalStorage(OUTLINE_SEEN_KEY, Object.fromEntries(entries.slice(-MAX_SEEN)));
  }

  private say(undo: () => void): void {
    const notice = new Notice(
      createFragment((fragment) => {
        fragment.createSpan({ text: t("view.contents.updatedFromPdf") });
        const button = fragment.createEl("button", {
          cls: "goodobsidian-notice-action clickable-icon",
          text: t("common.undo"),
        });
        button.addEventListener("click", () => {
          notice.hide();
          undo();
        });
      }),
      10000,
    );
  }
}
