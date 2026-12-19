/**
 * Notices that a PDF behind an open notebook's pages has changed, and brings
 * its new outline into the contents (discussion #185, `model/pdf-outline-update`).
 *
 * A PDF is only read again when its file is not the one this notebook last
 * looked at on this device (its time and size), so opening a notebook whose
 * PDFs are as they were costs nothing. A device that never looked takes the
 * PDF as it is: it may be the older file, with the newer one still to sync.
 * It runs a moment after the notebook opened or the file changed (a sync
 * writes a PDF in pieces), and waits until the notebook is not in use. The
 * file counts as looked at before it is read, so one that takes the app down
 * is not read again at the next start; one that could not be read is.
 */

import { type App, Notice, Platform } from "obsidian";
import type { PageContents } from "../model/contents";
import type { InkDocument, Page } from "../model/document";
import type { OutlineItem } from "../model/pdf-outline";
import { updatedOutline } from "../model/pdf-outline-update";
import { t } from "../i18n/translate";

export const OUTLINE_SEEN_KEY = "goodobsidian:pdf-outlines-seen";
/** PDFs remembered per device, each notebook's its own; the ones longest unseen go first. */
const MAX_SEEN = 1000;
const WAIT_MS = 1500;
/** A tablet is not made to read a PDF larger than this on its own, bytes. */
const MAX_TABLET_BYTES = 60e6;

export interface PdfOutlineUpdateHost {
  app: () => App;
  /** The notebook's own pages while they may change; null when they may not now (read-only, a PDF's tab, closed). */
  document: () => InkDocument | null;
  /** Whether the user is busy in the notebook: writing, with something selected, exploring a graph. */
  busy: () => boolean;
  /** The open notebook's own path. */
  notebook: () => string;
  /** The outline of the PDF at `path`; throws when it cannot be read. */
  read: (path: string) => Promise<OutlineItem[]>;
  /** Save what the pages keep: not a change the user made, so no undo step. */
  keep: () => void;
  /** Put `contents` in as one undo step; its `undo` takes it back, or puts `before` in once there are later steps. */
  apply: (contents: PageContents[], label: string) => { undo: (before: PageContents[]) => void };
}

function readSeen(raw: unknown): Record<string, string> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

/** A notebook or a PDF was renamed or moved: what was looked at goes along. */
export function moveOutlineSeen(app: App, from: string, to: string): void {
  const seen = Object.entries(readSeen(app.loadLocalStorage(OUTLINE_SEEN_KEY) as unknown));
  if (!seen.some(([key]) => key.split("\n").includes(from))) return;
  const moved = seen.map(([key, stamp]) => [
    key
      .split("\n")
      .map((path) => (path === from ? to : path))
      .join("\n"),
    stamp,
  ]);
  app.saveLocalStorage(OUTLINE_SEEN_KEY, Object.fromEntries(moved));
}

function shown({ title, titleLevel, sections }: Page): Omit<PageContents, "page"> {
  return { title, titleLevel, sections };
}

function contentsNow(page: Page): PageContents {
  return { page, ...shown(page) };
}

export class PdfOutlineUpdates {
  private timer = 0;
  private running = false;
  /** PDFs that could not be read (locked, say), not tried again while this notebook is open. */
  private readonly failed = new Set<string>();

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
    const key = `${this.host.notebook()}\n${path}`;
    const stamp = `${stat.mtime}:${stat.size}`;
    const seen = readSeen(app.loadLocalStorage(OUTLINE_SEEN_KEY) as unknown)[key];
    if (seen === stamp || this.failed.has(`${key}\n${stamp}`)) return;
    const kept = doc.pages.some(
      ({ backdrop, pdfOutline }) =>
        pdfOutline !== undefined && backdrop.kind === "pdf" && backdrop.path === path,
    );
    if (seen === undefined && kept) return this.remember(key, stamp);
    if (Platform.isMobile && stat.size > MAX_TABLET_BYTES) return;
    // Not noted while waiting: the app may be closed before the user is done.
    if (!(await this.free(doc))) return;
    this.remember(key, stamp);
    const items = await this.host.read(path).catch(() => null);
    if (!items) this.failed.add(`${key}\n${stamp}`);
    this.remember(key, seen);
    // Not read, or another notebook by now: looked at again when it opens.
    if (!items || !(await this.free(doc))) return;
    this.remember(key, stamp);
    const { contents, keep } = updatedOutline(doc, path, items);
    if (keep.size === 0) return;
    for (const [page, entries] of keep) page.pdfOutline = entries;
    if (contents.length === 0) return this.host.keep();
    const before = contents.map(({ page }) => contentsNow(page));
    const { undo } = this.host.apply(contents, t("view.contents.fromPdf"));
    const after = contents.map(({ page }) => JSON.stringify(shown(page)));
    this.say(() => {
      // By id: the notebook may have been read again since. A page the user has changed keeps that.
      const pages = new Map(this.host.document()?.pages.map((page) => [page.id, page]));
      const back = before.flatMap((each, i) => {
        const page = pages.get(each.page.id);
        return page && JSON.stringify(shown(page)) === after[i] ? [{ ...each, page }] : [];
      });
      if (back.length > 0) undo(back);
    });
  }

  /** Wait until the user is not busy in `doc`; false when it closed meanwhile. */
  private async free(doc: InkDocument): Promise<boolean> {
    while (this.host.document() === doc) {
      if (!this.host.busy()) return true;
      await new Promise((done) => window.setTimeout(done, WAIT_MS));
    }
    return false;
  }

  /** Note `stamp` as the file looked at last; without one, as never looked at. */
  private remember(key: string, stamp: string | undefined): void {
    const app = this.host.app();
    const { [key]: _old, ...rest } = readSeen(app.loadLocalStorage(OUTLINE_SEEN_KEY) as unknown);
    const entries = Object.entries(rest);
    if (stamp !== undefined) entries.push([key, stamp]);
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
