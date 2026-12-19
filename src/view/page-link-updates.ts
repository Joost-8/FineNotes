/**
 * Links to this notebook's pages in other notes (`[[Physics.notebook#page=3]]`,
 * embeds too), once pages moved: a notice says how many now open the wrong
 * page, and its button points them right. Never by itself: those notes are the
 * user's. The notebook's own links move with the pages, in the same undo step
 * (`model/page-link-moves`).
 *
 * Other notebooks' links are left: their text is not a note's.
 */

import { type App, Notice, TFile } from "obsidian";
import { t, tn } from "../i18n/translate";
import type { InkDocument } from "../model/document";
import { LinkedOrder, type PageMoves, movePageLinks } from "../model/page-link-moves";

/** Pages are often added several at a time: look once they have settled. */
const SETTLE_MS = 1500;

interface Host {
  app: App;
  /** The notebook shown. */
  file: () => TFile | null;
  document: () => InkDocument;
  isInkFile: (file: TFile) => boolean;
}

/** A note with links to moved pages, and how many. */
interface Outdated {
  note: TFile;
  count: number;
}

export class PageLinkUpdates {
  private readonly order = new LinkedOrder();
  private timer = 0;
  private notice: Notice | null = null;

  constructor(private readonly host: Host) {}

  /** Another notebook is shown, or this one was read again. */
  loaded(): void {
    this.stop();
    this.order.reset(this.host.document().pages);
  }

  /** The notebook changed here. */
  changed(): void {
    // Pages moved again: what the notice offers is no longer right.
    if (this.notice && !this.order.holds(this.host.document().pages)) this.hide();
    if (this.timer || this.order.moves(this.host.document().pages).size === 0) return;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.look();
    }, SETTLE_MS);
  }

  stop(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.hide();
  }

  private hide(): void {
    this.notice?.hide();
    this.notice = null;
  }

  private look(): void {
    const file = this.host.file();
    const { pages } = this.host.document();
    const moves = this.order.moves(pages);
    this.hide();
    if (!file || moves.size === 0) return;
    const found = this.outdated(file, moves);
    this.order.settle(pages, found.length === 0);
    if (found.length === 0) return;
    const count = found.reduce((sum, each) => sum + each.count, 0);
    const notice = new Notice(
      createFragment((fragment) => {
        fragment.createSpan({ text: tn("view.link.pagesMoved", count) });
        const button = fragment.createEl("button", {
          cls: "goodobsidian-notice-action clickable-icon",
          text: t("view.link.updatePages"),
        });
        button.addEventListener("click", () => {
          if (this.notice !== notice) return;
          this.hide();
          this.order.settle(pages, true);
          void this.update(file, moves, found);
        });
      }),
      12000,
    );
    this.notice = notice;
  }

  /** The notes whose links lead to a page of `file` that moved. */
  private outdated(file: TFile, moves: PageMoves): Outdated[] {
    const { metadataCache, vault } = this.host.app;
    const out: Outdated[] = [];
    for (const [path, targets] of Object.entries(metadataCache.resolvedLinks ?? {})) {
      const note = targets[file.path] ? vault.getAbstractFileByPath(path) : null;
      if (!(note instanceof TFile) || note.path === file.path || this.host.isInkFile(note))
        continue;
      const cache = metadataCache.getFileCache(note);
      const links = [...(cache?.links ?? []), ...(cache?.embeds ?? [])];
      const own = this.ownIn(file, note);
      const count = links.filter(
        (l) => movePageLinks(l.original, moves, own) !== l.original,
      ).length;
      if (count > 0) out.push({ note, count });
    }
    return out;
  }

  private ownIn(file: TFile, note: TFile): (path: string) => boolean {
    const { metadataCache } = this.host.app;
    return (path) =>
      path !== "" && metadataCache.getFirstLinkpathDest(path, note.path)?.path === file.path;
  }

  private async update(file: TFile, moves: PageMoves, found: readonly Outdated[]): Promise<void> {
    const { metadataCache, vault } = this.host.app;
    let failed = 0;
    for (const { note } of found) {
      const own = this.ownIn(file, note);
      try {
        await vault.process(note, (data) => {
          // Only what Obsidian itself reads as a link: not one quoted in code.
          const cache = metadataCache.getFileCache(note);
          const links = [...(cache?.links ?? []), ...(cache?.embeds ?? [])].sort(
            (a, b) => b.position.start.offset - a.position.start.offset,
          );
          let text = data;
          for (const { original, position } of links) {
            const at = position.start.offset;
            if (data.slice(at, at + original.length) !== original) continue;
            const moved = movePageLinks(original, moves, own);
            text = `${text.slice(0, at)}${moved}${text.slice(at + original.length)}`;
          }
          return text;
        });
      } catch {
        failed++;
      }
    }
    new Notice(failed > 0 ? tn("view.link.pagesNotUpdated", failed) : t("view.link.pagesUpdated"));
  }
}
