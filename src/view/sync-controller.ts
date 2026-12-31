/**
 * View-side sync hardening controller for `InkView`.
 *
 * Centralizes:
 * - editGeneration tracking & non-destructive reload merge (`session-merge.ts`)
 * - out-of-vault WAL journal & rolling snapshots (`recovery-store.ts`)
 * - 50-event privacy-safe diagnostics ring (`sync-diagnostics.ts`)
 * - looking again at a blank file held on open (`empty-file-check.ts`)
 *
 * Keeps `src/view/ink-view.ts` under its line cap with minimal wiring.
 */

import { type App, Notice, Platform, type TFile } from "obsidian";
import type { InkDocument } from "../model/document";
import type { DevicePagesLoad } from "../model/device-pages";
import type { SyncHoldState } from "../model/device-pages-hold";
import { type UnsavedJournalEntry, mergeJournalIntoDocument } from "../model/recovery-plan";
import { mergeUnsavedOntoLoad } from "../model/session-merge";
import { SyncEventRing, type SyncEventKind, buildSyncDiagnostics } from "../model/sync-diagnostics";
import { buildInkFile } from "../model/serialize";
import { EmptyFileCheck, type EmptyFileHost } from "./empty-file-check";
import { RecoveryModal } from "./recovery-modal";
import { RecoveryStore } from "./recovery-store";
import { type SyncPopoverActions, SyncStatusControl } from "./sync-status-popover";

const JOURNAL_DEBOUNCE_MS = 250;

export class SyncController {
  readonly ring = new SyncEventRing();
  readonly store: RecoveryStore;
  editGeneration = 0;
  lastCleanDoc: InkDocument | null = null;
  private journalTimer = 0;
  private pendingJournalPages = new Set<string>();
  private readonly emptyCheck: EmptyFileCheck;
  private statusControl: SyncStatusControl | null = null;

  constructor(private readonly app: App) {
    const vaultName = typeof app.vault?.getName === "function" ? app.vault.getName() : "default";
    this.store = new RecoveryStore(vaultName);
    this.emptyCheck = new EmptyFileCheck(app, this.store, (detail) =>
      this.log("retry-empty", detail),
    );
  }

  log(kind: SyncEventKind, detail?: string, ms?: number): void {
    this.ring.push(kind, detail, ms);
  }

  noteEdit(notebookKey: string | null, doc: InkDocument, pageIds?: readonly string[]): void {
    this.editGeneration += 1;
    if (!notebookKey) return;
    if (pageIds) for (const id of pageIds) this.pendingJournalPages.add(id);
    else for (const p of doc.pages) this.pendingJournalPages.add(p.id);
    window.clearTimeout(this.journalTimer);
    this.journalTimer = window.setTimeout(() => {
      this.journalTimer = 0;
      const pages = [...this.pendingJournalPages];
      this.pendingJournalPages.clear();
      if (pages.length > 0) void this.store.writeJournal(notebookKey, doc, pages);
    }, JOURNAL_DEBOUNCE_MS);
  }

  flushJournalNow(notebookKey: string | null, doc: InkDocument): void {
    window.clearTimeout(this.journalTimer);
    this.journalTimer = 0;
    if (!notebookKey || this.pendingJournalPages.size === 0) return;
    const pages = [...this.pendingJournalPages];
    this.pendingJournalPages.clear();
    void this.store.writeJournal(notebookKey, doc, pages);
  }

  onSaveDone(notebookKey: string | null, attempted: ReadonlySet<string> | null, ok: boolean): void {
    this.log(ok ? "save-ok" : "save-fail", attempted ? `${attempted.size}p` : "all");
    if (ok && notebookKey) {
      void this.store.clearJournal(notebookKey, attempted ? [...attempted] : undefined);
    }
  }

  /**
   * Reconcile a freshly loaded `DevicePagesLoad` against local edits made while
   * `readFiles()` was in flight or still dirty after a failed save.
   */
  reconcileReload(
    startGen: number,
    hadDirty: boolean,
    preDoc: InkDocument,
    loaded: InkDocument,
  ): { doc: InkDocument; dirtyPages: string[]; merged: boolean } {
    const editedDuringRead = this.editGeneration !== startGen;
    if ((!editedDuringRead && !hadDirty) || !this.lastCleanDoc) {
      this.lastCleanDoc = loaded;
      return { doc: loaded, dirtyPages: [], merged: false };
    }
    const res = mergeUnsavedOntoLoad(this.lastCleanDoc, preDoc, loaded);
    this.lastCleanDoc = loaded;
    if (res.dirtyPages.length > 0) {
      this.log("reload-merge", `${res.dirtyPages.length}p carried=${res.carried}`);
      return { doc: res.doc, dirtyPages: res.dirtyPages, merged: true };
    }
    return { doc: loaded, dirtyPages: [], merged: false };
  }

  /**
   * Check WAL journal on clean open and recover what was not acknowledged.
   * `recoveredPages` need saving; the journal stays until that save is done.
   */
  async recoverJournalOnOpen(
    notebookKey: string,
    doc: InkDocument,
    paperWidth: number,
  ): Promise<{ doc: InkDocument; recoveredStrokes: number; recoveredPages: string[] }> {
    const entries = await this.store.readJournal(notebookKey);
    if (entries.length === 0) return { doc, recoveredStrokes: 0, recoveredPages: [] };
    const merged = this.mergeJournal(doc, entries, paperWidth);
    if (merged.recoveredPages.length === 0) await this.store.clearJournal(notebookKey);
    return merged;
  }

  /** `doc` with what the journal's `entries` have and it lacks, and a word about it. */
  mergeJournal(
    doc: InkDocument,
    entries: readonly UnsavedJournalEntry[],
    paperWidth: number,
  ): { doc: InkDocument; recoveredStrokes: number; recoveredPages: string[] } {
    const merged = mergeJournalIntoDocument(doc, entries, paperWidth);
    if (merged.recoveredStrokes > 0) {
      this.log("recovery-hit", `${merged.recoveredStrokes} strokes`);
      new Notice(`Recovered ${merged.recoveredStrokes} unsaved strokes from local backup.`, 8000);
    } else if (merged.recoveredPages.length > 0) {
      this.log("recovery-hit", `${merged.recoveredPages.length} pages`);
    }
    return merged;
  }

  /** A load was judged: a blank one that is held is looked at again, any other ends that. */
  checkEmptyFile(held: string | null, file: TFile | null, host: EmptyFileHost): void {
    if (held === "empty-read" && file) this.emptyCheck.start(file, host);
    else this.emptyCheck.stop();
  }

  async copyDiagnostics(opts: {
    version: string;
    deviceId: string;
    notebookPath: string;
    notebookId: string | null;
    format: "single-file" | "device-pages";
    guardLocked: boolean;
    hold: SyncHoldState | null;
    load: DevicePagesLoad | null;
  }): Promise<string> {
    const watermark = opts.notebookId ? await this.store.getWatermark(opts.notebookId) : null;
    const platform = Platform.isIosApp
      ? "ipad"
      : Platform.isAndroidApp
        ? "android"
        : Platform.isMacOS
          ? "mac"
          : Platform.isWin
            ? "win"
            : "linux";
    const text = buildSyncDiagnostics({
      ...opts,
      platform,
      watermark,
      events: this.ring.snapshot(),
    });
    try {
      await navigator.clipboard.writeText(text);
      new Notice("Sync diagnostics copied to clipboard.");
    } catch {
      new Notice("Could not access clipboard.");
    }
    return text;
  }

  openRecoveryModal(opts: {
    notebookKey: string;
    file: TFile | null;
    paperWidth: number;
    currentDoc: () => InkDocument;
    onMerge: (merged: InkDocument, addedStrokes: number, addedPages: string[]) => void;
  }): void {
    new RecoveryModal({
      app: this.app,
      store: this.store,
      notebookKey: opts.notebookKey,
      paperWidth: opts.paperWidth,
      currentDoc: opts.currentDoc,
      onMerge: opts.onMerge,
      onSaveCopy: async (doc, stamp) => {
        const base = opts.file?.path.replace(/\.notebook\.md$/i, "") ?? "Recovered";
        const dest = `${base} (backup ${stamp}).notebook.md`;
        const created = await this.app.vault.create(dest, buildInkFile("", doc));
        await this.app.workspace.getLeaf(true).openFile(created);
        new Notice(`Opened local backup copy: ${created.name}`);
      },
    }).open();
  }

  attachStatusButton(buttonEl: HTMLElement): void {
    this.statusControl?.close();
    this.statusControl = new SyncStatusControl(buttonEl);
  }

  updateStatus(actions: SyncPopoverActions | null): void {
    this.statusControl?.update(actions);
  }

  async saveLocalCopy(file: TFile | null, doc: InkDocument): Promise<void> {
    const base = file?.path.replace(/\.notebook\.md$/i, "") ?? "Notebook";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const created = await this.app.vault.create(
      `${base} (copy ${stamp}).notebook.md`,
      buildInkFile("", doc),
    );
    await this.app.workspace.getLeaf(true).openFile(created);
    new Notice(`Saved local copy: ${created.name}`);
  }

  dispose(): void {
    window.clearTimeout(this.journalTimer);
    this.emptyCheck.stop();
    this.journalTimer = 0;
    this.statusControl?.close();
  }
}
