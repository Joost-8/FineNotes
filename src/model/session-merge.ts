/**
 * Pure helpers for merging uncommitted local edits onto a freshly loaded
 * `device-pages` document and tracking which pages remain dirty across async
 * saves (NEON-SYNC-REVIEW Rank 1 & Rank 4).
 *
 * No DOM, no Obsidian.
 */

import type { InkDocument } from "./document";
import { mergeReload } from "./reload-merge";
import { decodeDocument, encodeDocument, storedPage } from "./serialize";

/** Result of merging uncommitted local edits onto a freshly loaded document. */
export interface SessionMergeResult {
  readonly doc: InkDocument;
  /** Number of elements/pages carried from the local document. */
  readonly carried: number;
  /** Page ids in `doc` that differ from `loaded` and still need saving. */
  readonly dirtyPages: string[];
}

/**
 * Carry local unsaved edits (`local`, relative to `base`) onto a freshly read
 * `loaded` document so an async `readDevicePages()` never discards ink drawn
 * while files were loading or after a transient write failure.
 *
 * Normalizes all three documents through the stored round-trip so runtime-only
 * field differences never masquerade as concurrent remote edits.
 */
export function mergeUnsavedOntoLoad(
  base: InkDocument,
  local: InkDocument,
  loaded: InkDocument,
  options: { whole?: boolean } = { whole: true },
): SessionMergeResult {
  const canon = (d: InkDocument): InkDocument => decodeDocument(encodeDocument(d));
  const cLoaded = canon(loaded);
  const merged = mergeReload(canon(base), canon(local), cLoaded, options);
  const loadedById = new Map(cLoaded.pages.map((p) => [p.id, JSON.stringify(storedPage(p))]));
  const dirtyPages: string[] = [];
  for (const page of merged.doc.pages) {
    const before = loadedById.get(page.id);
    if (before === undefined || before !== JSON.stringify(storedPage(page))) {
      dirtyPages.push(page.id);
    }
  }
  return { doc: merged.doc, carried: merged.carried, dirtyPages };
}

/**
 * Compute the remaining dirty-page set after an async save attempt resolves.
 *
 * - On success (`ok === true`): only edits that arrived *after* the save
 *   started (`pending`) remain dirty.
 * - On failure (`ok === false`): every page attempted in the failed save is
 *   re-added so the next save retries it; `null` means "inspect all pages".
 */
export function dirtyAfterSave(
  pending: ReadonlySet<string> | null,
  attempted: ReadonlySet<string> | null,
  ok: boolean,
): Set<string> | null {
  if (ok) return pending === null ? null : new Set(pending);
  if (pending === null || attempted === null) return null;
  const merged = new Set<string>(pending);
  for (const id of attempted) merged.add(id);
  return merged;
}

/** Whether a dirty-page tracker (`null` = all pages) has unsaved edits. */
export function hasDirtyPages(dirty: ReadonlySet<string> | null | undefined): boolean {
  return dirty === null || (dirty !== undefined && dirty.size > 0);
}
