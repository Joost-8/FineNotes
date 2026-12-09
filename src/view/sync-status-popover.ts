/**
 * Calm sync status popover (NEON-SYNC-REVIEW §4.4).
 *
 * Shown only when the user taps the quiet sync status icon (which itself is
 * hidden whenever the notebook is fully synced). Lists exact affected pages,
 * offers Check again, Copy sync diagnostics, Recover from local backup, and
 * (when locked) Save a local copy.
 */

import { setIcon } from "obsidian";
import type { SyncHoldState } from "../model/device-pages-hold";

export interface SyncPopoverActions {
  readonly hold: SyncHoldState;
  readonly onCheckAgain: () => void;
  readonly onCopyDiagnostics: () => void;
  readonly onOpenRecovery: () => void;
  readonly onSaveLocalCopy: () => void;
}

/**
 * Quiet sync status button in the view header: completely hidden when synced,
 * showing `cloud-download` or `cloud-alert` only while pages are arriving or
 * locked. Tapping toggles the status popover.
 */
export class SyncStatusControl {
  private popoverEl: HTMLElement | null = null;
  private dismissOff: (() => void) | null = null;
  private lastActions: SyncPopoverActions | null = null;

  constructor(private readonly buttonEl: HTMLElement) {
    buttonEl.addClass("is-hidden");
    buttonEl.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.popoverEl) this.close();
      else if (this.lastActions) this.open(this.lastActions);
    });
  }

  update(actions: SyncPopoverActions | null): void {
    this.lastActions = actions;
    const hold = actions?.hold;
    const show = !!hold && (hold.locked || hold.pendingCount > 0);
    this.buttonEl.toggleClass("is-hidden", !show);
    if (!show || !hold) {
      this.close();
      return;
    }
    setIcon(this.buttonEl, hold.locked ? "cloud-alert" : "cloud-download");
    this.buttonEl.setAttribute(
      "aria-label",
      hold.locked
        ? "Sync issue — tap for details"
        : `${hold.pendingCount} ${hold.pendingCount === 1 ? "page" : "pages"} still syncing`,
    );
    if (this.popoverEl && actions) renderSyncStatusPopover(this.popoverEl, actions);
  }

  private open(actions: SyncPopoverActions): void {
    this.close();
    const doc = this.buttonEl.ownerDocument;
    const pop = doc.body.createDiv({ cls: "menu goodobsidian-sync-popover" });
    const rect = this.buttonEl.getBoundingClientRect();
    pop.setCssStyles({
      position: "fixed",
      top: `${Math.round(rect.bottom + 6)}px`,
      right: `${Math.max(8, Math.round(doc.defaultView ? doc.defaultView.innerWidth - rect.right : 8))}px`,
      padding: "10px 12px",
      zIndex: "var(--layer-popover, 30)",
    });
    renderSyncStatusPopover(pop, {
      ...actions,
      onCheckAgain: () => {
        this.close();
        actions.onCheckAgain();
      },
      onCopyDiagnostics: () => {
        this.close();
        actions.onCopyDiagnostics();
      },
      onOpenRecovery: () => {
        this.close();
        actions.onOpenRecovery();
      },
      onSaveLocalCopy: () => {
        this.close();
        actions.onSaveLocalCopy();
      },
    });
    this.popoverEl = pop;
    const onDown = (ev: PointerEvent): void => {
      if (!pop.contains(ev.target as Node) && ev.target !== this.buttonEl) this.close();
    };
    doc.addEventListener("pointerdown", onDown, true);
    this.dismissOff = () => doc.removeEventListener("pointerdown", onDown, true);
  }

  close(): void {
    this.dismissOff?.();
    this.dismissOff = null;
    this.popoverEl?.remove();
    this.popoverEl = null;
  }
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
