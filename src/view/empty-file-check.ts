/**
 * Looks again at a notebook file that was read blank and is held read-only:
 * its ink may still arrive (a sync half-way), or it may simply be empty, made
 * by Obsidian or another plugin and named like a notebook (FineNotes#645).
 * `judgeEmptyFile` decides; this gathers what it goes by.
 */

import { type App, type TFile, TFolder } from "obsidian";
import {
  PAGES_FOLDER,
  isNotebookId,
  isSharedPagesId,
  notebookIdOfText,
  pagesIdParts,
} from "../model/device-pages";
import { emptyOpenRetryDelay, judgeEmptyFile, normalizeVaultPathKey } from "../model/empty-open";
import type { UnsavedJournalEntry } from "../model/recovery-plan";
import type { RecoveryStore } from "./recovery-store";
import { isInkNote } from "./view-routing";

/** The view whose load is held. */
export interface EmptyFileHost {
  /** Whether it still shows the file, held. */
  waiting(): boolean;
  /** The file has text now. */
  arrived(text: string): void;
  /** The file is simply empty; `journal` is ink written on it that never got saved. */
  empty(text: string, journal: readonly UnsavedJournalEntry[]): void;
  /** It stays held. Called once. */
  held(): void;
}

/** The ids of the page folders that could be `file`'s: those beside it, and those in a folder for pages. */
function pageFolderIds(app: App, file: TFile): { beside: Set<string>; shared: Set<string> } {
  const beside = new Set<string>();
  const shared = new Set<string>();
  const pages = file.parent?.children.find(
    (child) => normalizeVaultPathKey(child.name) === normalizeVaultPathKey(PAGES_FOLDER),
  );
  for (const child of pages instanceof TFolder ? pages.children : []) {
    if (child instanceof TFolder && child.children.length > 0 && isNotebookId(child.name)) {
      beside.add(child.name);
    }
  }
  for (const folder of app.vault.getAllLoadedFiles()) {
    if (!(folder instanceof TFolder) || folder.children.length === 0) continue;
    if (isSharedPagesId(folder.path)) shared.add(pagesIdParts(folder.path).id);
  }
  return { beside, shared };
}

/** Whether page files lie where `file`'s would be and no other notebook's file names them. */
export async function hasStrayPages(app: App, file: TFile): Promise<boolean> {
  const { beside, shared } = pageFolderIds(app, file);
  if (beside.size + shared.size === 0) return false;
  for (const other of app.vault.getMarkdownFiles()) {
    if (other === file || (shared.size === 0 && other.parent !== file.parent)) continue;
    const frontmatter = () => app.metadataCache.getFileCache(other)?.frontmatter;
    if (!isInkNote(other.extension, other.name, frontmatter)) continue;
    let id: string | null = null;
    try {
      id = notebookIdOfText(await app.vault.cachedRead(other));
    } catch {
      // Unreadable: it names nothing, and its pages count as stray.
    }
    if (id === null) continue;
    if (isSharedPagesId(id)) shared.delete(pagesIdParts(id).id);
    else if (other.parent === file.parent) beside.delete(id);
    if (beside.size + shared.size === 0) return false;
  }
  return true;
}

export class EmptyFileCheck {
  private timer = 0;
  /** Which file's check runs: an answer that comes after another began is dropped. */
  private run = 0;

  constructor(
    private readonly app: App,
    private readonly store: Pick<RecoveryStore, "readJournal" | "listSnapshots">,
    private readonly log: (detail: string) => void,
  ) {}

  start(file: TFile, host: EmptyFileHost): void {
    this.stop();
    const run = this.run;
    let mtimeBefore = file.stat.mtime;
    let told = false;
    const current = (): boolean => run === this.run && host.waiting();
    const tell = (): void => {
      if (!told) host.held();
      told = true;
    };
    const plan = (attempt: number): void => {
      const delay = emptyOpenRetryDelay(attempt);
      if (delay === null) return;
      this.log(`attempt=${attempt + 1} in ${delay}ms`);
      this.timer = window.setTimeout(() => {
        if (current()) void look(attempt);
      }, delay);
    };
    const look = async (attempt: number): Promise<void> => {
      const last = emptyOpenRetryDelay(attempt + 1) === null;
      let text = "";
      let journal: readonly UnsavedJournalEntry[] = [];
      let verdict: ReturnType<typeof judgeEmptyFile> = "held";
      try {
        const [strayPages, snapshots, entries] = await Promise.all([
          hasStrayPages(this.app, file),
          this.store.listSnapshots(file.path),
          this.store.readJournal(file.path),
        ]);
        journal = entries;
        // The file itself last, so what is judged is as it is now.
        const stat = await this.app.vault.adapter.stat(file.path);
        text = await this.app.vault.read(file);
        const mtime = stat?.mtime ?? 0;
        verdict = judgeEmptyFile({
          text,
          bytesOnDisk: stat?.size ?? -1,
          mtime,
          mtimeBefore,
          now: Date.now(),
          last,
          strayPages,
          backedUp: snapshots.length > 0,
          journal: journal.map((entry) => entry.ts),
        });
        mtimeBefore = mtime;
      } catch {
        // Not to be read now (being replaced, evicted): held, and looked at again.
      }
      if (!current()) return;
      if (text.trim() !== "") return host.arrived(text);
      this.log(`attempt=${attempt + 1} ${verdict}`);
      if (verdict === "open") return host.empty(text, journal);
      if (verdict === "held") tell();
      plan(attempt + 1);
    };
    plan(0);
  }

  stop(): void {
    this.run++;
    window.clearTimeout(this.timer);
    this.timer = 0;
  }
}
