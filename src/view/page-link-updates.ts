/**
 * Links to this notebook's pages in other notes (`[[Physics.notebook#page=3]]`,
 * embeds too), once pages moved: a notice says how many now open the wrong
 * page, and its button points them right. Never by itself: those notes are the
 * user's. The notebook's own links move with the pages, in the same undo step
 * (`model/page-link-moves`).
 *
 * Other notebooks' links are left: their text is not a note's.
 */

import { type App, Notice, type TFile } from "obsidian";
import { t, tn } from "../i18n/translate";
import type { InkDocument } from "../model/document";
import { LinkedOrder, type OutsideLink } from "../model/page-link-moves";

/** Pages are often added several at a time: look once they have settled. */
const SETTLE_MS = 1500;
/** How long the offer stays. */
const OFFER_MS = 30_000;

interface Host {
  app: App;
  /** The notebook shown. */
  file: () => TFile | null;
  document: () => InkDocument;
  isInkFile: (file: TFile) => boolean;
}

export class PageLinkUpdates {
  private readonly order = new LinkedOrder();
  private path: string | null = null;
  /** The change not looked at yet: its notebook, which may be left before it is. */
  private waiting: { timer: number; file: TFile; doc: InkDocument } | null = null;
  private notice: Notice | null = null;

  constructor(private readonly host: Host) {}

  /** Another notebook is shown, or this one was read again. */
  loaded(): void {
    this.lookNow();
    const path = this.host.file()?.path ?? null;
    this.order.reset(this.host.document().pages, path !== this.path);
    this.path = path;
  }

  /** The notebook changed here. */
  changed(): void {
    const doc = this.host.document();
    if (this.order.holds(doc.pages)) return;
    // Pages moved again: what the notice offers is no longer right.
    this.notice?.hide();
    this.notice = null;
    const file = this.host.file();
    if (this.waiting || !file) return;
    const timer = window.setTimeout(() => this.lookNow(), SETTLE_MS);
    this.waiting = { timer, file, doc };
  }

  /** Look at once for what a change left to look at: the notebook is being left. */
  lookNow(): void {
    const { waiting } = this;
    if (!waiting) return;
    window.clearTimeout(waiting.timer);
    this.waiting = null;
    this.look(waiting.file, waiting.doc);
  }

  private look(file: TFile, doc: InkDocument): void {
    const moved = this.order.look(doc.pages, this.linksTo(file));
    if (moved.size === 0) return;
    const notice = new Notice(
      createFragment((fragment) => {
        fragment.createSpan({ text: tn("view.link.pagesMoved", moved.size) });
        const button = fragment.createEl("button", {
          cls: "goodobsidian-notice-action clickable-icon",
          text: t("view.link.updatePages"),
        });
        button.addEventListener("click", () => {
          notice.hide();
          if (this.notice === notice) this.notice = null;
          void this.update(moved);
        });
      }),
      OFFER_MS,
    );
    this.notice = notice;
  }

  /** Every link to `file` in the other notes, as Obsidian knows them. */
  private linksTo(file: TFile): OutsideLink[] {
    const { metadataCache, vault } = this.host.app;
    const out: OutsideLink[] = [];
    for (const [path, targets] of Object.entries(metadataCache.resolvedLinks ?? {})) {
      const note = targets[file.path] ? vault.getFileByPath(path) : null;
      if (!note || path === file.path || this.host.isInkFile(note)) continue;
      const own = (link: string): boolean =>
        link !== "" && metadataCache.getFirstLinkpathDest(link, path)?.path === file.path;
      const cache = metadataCache.getFileCache(note);
      for (const link of [...(cache?.links ?? []), ...(cache?.embeds ?? [])]) {
        out.push({ note: path, text: link.original, own });
      }
    }
    return out;
  }

  /** Write the links of `moved` in their notes, where Obsidian sees a link: not one quoted in code. */
  private async update(moved: ReadonlyMap<OutsideLink, string>): Promise<void> {
    const { metadataCache, vault } = this.host.app;
    const byNote = new Map<string, Map<string, string>>();
    for (const [link, text] of moved) {
      const texts = byNote.get(link.note) ?? new Map<string, string>();
      byNote.set(link.note, texts.set(link.text, text));
    }
    let failed = 0;
    for (const [path, texts] of byNote) {
      const note = vault.getFileByPath(path);
      let missed = !note;
      try {
        if (note) {
          await vault.process(note, (data) => {
            const cache = metadataCache.getFileCache(note);
            const links = [...(cache?.links ?? []), ...(cache?.embeds ?? [])].sort(
              (a, b) => b.position.start.offset - a.position.start.offset,
            );
            let text = data;
            for (const { original, position } of links) {
              const to = texts.get(original);
              if (to === undefined) continue;
              const at = position.start.offset;
              // Edited a moment ago, and not read again by Obsidian yet.
              if (data.slice(at, at + original.length) !== original) missed = true;
              else text = `${text.slice(0, at)}${to}${text.slice(at + original.length)}`;
            }
            return text;
          });
        }
      } catch {
        missed = true;
      }
      // One that could not be written is offered again when pages move again.
      if (missed) failed++;
      else this.order.updated([...moved.keys()].filter((link) => link.note === path));
    }
    new Notice(failed > 0 ? tn("view.link.pagesNotUpdated", failed) : t("view.link.pagesUpdated"));
  }
}
