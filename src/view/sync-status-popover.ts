/**
 * Calm sync status popover (NEON-SYNC-REVIEW §4.4).
 *
 * Shown only when the user taps the quiet sync status icon (which itself is
 * hidden whenever the notebook is fully synced). Lists exact affected pages,
 * offers Check again, Copy sync diagnostics, Recover from local backup, and
 * (when locked) Save a local copy.
 */

import type { SyncHoldState } from "../model/device-pages-hold";

export interface SyncPopoverActions {
  readonly hold: SyncHoldState;
  readonly onCheckAgain: () => void;
  readonly onCopyDiagnostics: () => void;
  readonly onOpenRecovery: () => void;
  readonly onSaveLocalCopy: () => void;
}

export function renderSyncStatusPopover(container: HTMLElement, actions: SyncPopoverActions): void {
  container.empty();
  container.addClass("goodobsidian-sync-popover");

  const { hold } = actions;
  const heading = hold.locked
    ? hold.lockReason === "newer-format"
      ? "Update FineNotes to edit this notebook"
      : "Waiting for this device's files"
    : hold.pendingCount > 0
      ? `${hold.pendingCount} ${hold.pendingCount === 1 ? "page" : "pages"} still syncing`
      : "Synced";
  container.createDiv({ text: heading, cls: "goodobsidian-sync-title" });

  if (hold.items.length > 0) {
    const list = container.createDiv({ cls: "goodobsidian-sync-items" });
    for (const item of hold.items) {
      const label = item.pageId ? `Page ${item.pageId}` : "Notebook";
      const who = item.devices.length > 0 ? ` (${item.devices.join(", ")})` : "";
      const desc =
        item.kind === "missing"
          ? "waiting for file"
          : item.kind === "stale"
            ? "older copy"
            : item.kind === "unlisted"
              ? "waiting for index"
              : item.kind === "newer"
                ? "needs newer FineNotes"
                : item.kind === "conflict"
                  ? "merged conflict copy"
                  : "unreadable file";
      list.createDiv({ text: `${label} — ${desc}${who}`, cls: "goodobsidian-sync-item" });
    }
  }

  const buttons = container.createDiv({ cls: "goodobsidian-sync-actions" });
  const addBtn = (text: string, onClick: () => void): void => {
    const btn = buttons.createEl("button", { text });
    btn.addEventListener("click", onClick);
  };
  addBtn("Check again", actions.onCheckAgain);
  addBtn("Copy sync diagnostics", actions.onCopyDiagnostics);
  addBtn("Local backups…", actions.onOpenRecovery);
  if (hold.locked) addBtn("Save a local copy", actions.onSaveLocalCopy);
}
