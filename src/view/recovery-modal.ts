/**
 * Non-destructive local recovery modal (NEON-SYNC-REVIEW §4.3).
 *
 * Lists rolling out-of-vault IndexedDB snapshots for the current notebook and
 * lets the user either open a snapshot as a new copy or additively merge any
 * missing ink into the open notebook. Never overwrites the live file.
 */

import { type App, Modal, Notice } from "obsidian";
import type { InkDocument } from "../model/document";
import { type RecoverySnapshotMeta, mergeSnapshotMissingInk } from "../model/recovery-plan";
import type { RecoveryStore } from "./recovery-store";

export interface RecoveryModalHost {
  readonly app: App;
  readonly store: RecoveryStore;
  readonly notebookKey: string;
  readonly paperWidth: number;
  readonly currentDoc: () => InkDocument;
  readonly onMerge: (merged: InkDocument, addedStrokes: number, addedPages: string[]) => void;
  readonly onSaveCopy: (doc: InkDocument, label: string) => Promise<void>;
}

export class RecoveryModal extends Modal {
  constructor(private readonly host: RecoveryModalHost) {
    super(host.app);
  }

  override onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("goodobsidian-recovery-modal");
    contentEl.createEl("h3", { text: "Recover notebook from local backup" });
    const listEl = contentEl.createDiv({ cls: "goodobsidian-recovery-list" });
    listEl.createEl("p", { text: "Loading local backups…" });
    void this.renderList(listEl);
  }

  private async renderList(listEl: HTMLElement): Promise<void> {
    const snaps = await this.host.store.listSnapshots(this.host.notebookKey);
    listEl.empty();
    if (snaps.length === 0) {
      listEl.createEl("p", {
        text: "No local backups are stored on this device for this notebook yet.",
      });
      return;
    }
    for (const snap of snaps) {
      this.renderRow(listEl, snap);
    }
  }

  private renderRow(parent: HTMLElement, snap: RecoverySnapshotMeta): void {
    const row = parent.createDiv({ cls: "goodobsidian-recovery-row" });
    const when = new Date(snap.ts).toLocaleString();
    const info = row.createDiv({ cls: "goodobsidian-recovery-info" });
    info.createDiv({ text: when, cls: "goodobsidian-recovery-when" });
    info.createDiv({
      text: `${snap.pageCount} pages · ${snap.strokeCount} strokes`,
      cls: "goodobsidian-recovery-meta",
    });

    const actions = row.createDiv({ cls: "goodobsidian-recovery-actions" });
    const mergeBtn = actions.createEl("button", { text: "Merge missing ink" });
    mergeBtn.addEventListener("click", () => {
      void this.doMerge(snap);
    });
    const copyBtn = actions.createEl("button", { text: "Open as copy" });
    copyBtn.addEventListener("click", () => {
      void this.doCopy(snap);
    });
  }

  private async doMerge(snap: RecoverySnapshotMeta): Promise<void> {
    const doc = await this.host.store.loadSnapshot(snap.id, this.host.paperWidth);
    if (!doc) {
      new Notice("Could not read that local backup.");
      return;
    }
    const res = mergeSnapshotMissingInk(this.host.currentDoc(), doc);
    if (res.addedStrokes === 0 && res.addedPages.length === 0) {
      new Notice("This notebook already has all ink from that backup.");
      return;
    }
    this.host.onMerge(res.doc, res.addedStrokes, res.addedPages);
    new Notice(`Recovered ${res.addedStrokes} missing strokes.`);
    this.close();
  }

  private async doCopy(snap: RecoverySnapshotMeta): Promise<void> {
    const doc = await this.host.store.loadSnapshot(snap.id, this.host.paperWidth);
    if (!doc) {
      new Notice("Could not read that local backup.");
      return;
    }
    const stamp = new Date(snap.ts).toISOString().replace(/[:.]/g, "-").slice(0, 19);
    await this.host.onSaveCopy(doc, stamp);
    this.close();
  }
}
