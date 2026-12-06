/**
 * What Obsidian's own drag manager is dragging, read for the notebook view's
 * drops. The drag manager is not in the public API, so every read here
 * degrades to "nothing" when a later Obsidian changes its shape.
 */

import { TFile } from "obsidian";

/**
 * Whether Obsidian's own drag manager is dragging something now (a file, a
 * link, a heading, a tab): such a drop is Obsidian's, never text to write.
 */
export function obsidianDragging(app: unknown): boolean {
  return !!(app as { dragManager?: { draggable?: unknown } }).dragManager?.draggable;
}

/**
 * The vault files Obsidian is dragging now (one file, or a selection from its
 * file list), read from its drag manager, which is not in the public API: an
 * empty list when there is none, or when a later Obsidian changes its shape.
 */
export function draggedVaultFiles(app: unknown): TFile[] {
  const draggable = (
    app as {
      dragManager?: { draggable?: { type?: unknown; file?: unknown; files?: unknown } | null };
    }
  ).dragManager?.draggable;
  if (!draggable) return [];
  const all: unknown[] =
    draggable.type === "file"
      ? [draggable.file]
      : draggable.type === "files" && Array.isArray(draggable.files)
        ? draggable.files
        : [];
  return all.filter((file): file is TFile => file instanceof TFile);
}
