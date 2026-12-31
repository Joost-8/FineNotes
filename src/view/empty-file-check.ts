/**
 * Looks again at a notebook file that was read blank and is held read-only:
 * its ink may still arrive (a sync half-way), or it may simply be empty, made
 * by Obsidian or another plugin and named like a notebook (FineNotes#645).
 * `judgeEmptyFile` decides; this gathers what it goes by.
 */

import { type App, type TFile, TFolder } from "obsidian";
import {
  PAGES_FOLDER,
  classifyFolderEntry,
  isNotebookId,
  isSharedPagesId,
  notebookIdOfText,
  pagesIdParts,
} from "../model/device-pages";
import {
  emptyOpenRetryDelay,
  judgeEmptyFile,
  nextLookDelay,
  normalizeVaultPathKey,
} from "../model/empty-open";
import { stripInkSuffix } from "../model/ink-suffix";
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

/** An id as `randomId` makes them: what tells a page folder whose files have not come from any other. */
const MADE_ID = /^[a-z0-9]{8}$/;

/** Whether `folder`, named for the notebook `id`, holds page files or waits for them. */
function isPageFolder(folder: TFolder, id: string): boolean {
  if (folder.children.length === 0) return MADE_ID.test(id);
  return folder.children.some((child) => classifyFolderEntry(child.name) !== null);
}

/** The ids of the page folders that could be `file`'s: those beside it, and those in a folder for pages. */
function pageFolderIds(app: App, file: TFile): { beside: Set<string>; shared: Set<string> } {
  const beside = new Set<string>();
  const shared = new Set<string>();
  const pages = file.parent?.children.find(
    (child) => normalizeVaultPathKey(child.name) === normalizeVaultPathKey(PAGES_FOLDER),
  );
  for (const child of pages instanceof TFolder ? pages.children : []) {
    if (child instanceof TFolder && isNotebookId(child.name) && isPageFolder(child, child.name)) {
      beside.add(child.name);
    }
  }
  for (const folder of app.vault.getAllLoadedFiles()) {
    if (!(folder instanceof TFolder) || !isSharedPagesId(folder.path)) continue;
    const { id } = pagesIdParts(folder.path);
    if (isPageFolder(folder, id)) shared.add(id);
  }
  return { beside, shared };
}

/** What sync tools put behind a name for a second copy: " 2", " (1)", " (conflicted copy …)", ".sync-conflict-…". */
const COPY_MARK = /^(?:\s*\d+|\s*\(.*\)|[\s._-]*(?:sync-)?conflict.*)$/;

/** Whether the notebook called `other` is named as a sync tool's copy of the one called `name`. */
function isCopyOf(name: string, other: string): boolean {
  const own = normalizeVaultPathKey(stripInkSuffix(name));
  const copy = normalizeVaultPathKey(stripInkSuffix(other));
  return copy.startsWith(own) && COPY_MARK.test(copy.slice(own.length));
}

/** Whether page files lie where `file`'s would be and no other notebook's file names them. */
export async function hasStrayPages(app: App, file: TFile): Promise<boolean> {
  const { beside, shared } = pageFolderIds(app, file);
  if (beside.size + shared.size === 0) return false;
  for (const other of app.vault.getMarkdownFiles()) {
    if (other === file || (shared.size === 0 && other.parent !== file.parent)) continue;
    // A sync tool's second copy of this notebook names the pages of the notebook it copies.
    if (isCopyOf(file.name, other.name)) continue;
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

/** The recovery store may never answer (iPadOS can drop its connection): then it is not known. */
const EVIDENCE_MS = 800;

type Evidence = Awaited<ReturnType<RecoveryStore["evidenceOf"]>>;

function within(asked: Promise<Evidence>): Promise<Evidence | null> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), EVIDENCE_MS);
    void asked
      .catch(() => null)
      .then((answer) => {
        window.clearTimeout(timer);
        resolve(answer);
      });
  });
}

export class EmptyFileCheck {
  private timer = 0;
  /** Which file's check runs: an answer that comes after another began is dropped. */
  private run = 0;

  constructor(
    private readonly app: App,
    private readonly store: Pick<RecoveryStore, "evidenceOf">,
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
      const most = emptyOpenRetryDelay(attempt);
      if (most === null) return;
      const delay = attempt === 0 ? most : nextLookDelay(most, mtimeBefore, Date.now());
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
        const [strayPages, kept] = await Promise.all([
          hasStrayPages(this.app, file),
          within(this.store.evidenceOf(file.path)),
        ]);
        journal = kept?.journal ?? [];
        // The file itself last, so what is judged is as it is now.
        const stat = await this.app.vault.adapter.stat(file.path);
        text = await this.app.vault.read(file);
        const mtime = stat?.mtime ?? 0;
        verdict = judgeEmptyFile({
          text,
          bytesOnDisk: stat?.size ?? -1,
          mtime,
          ctime: stat?.ctime ?? 0,
          mtimeBefore,
          now: Date.now(),
          last,
          strayPages,
          backedUp: kept?.backedUp ?? null,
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
