/**
 * Pure planning & merge logic for the out-of-vault local recovery store
 * (NEON-SYNC-REVIEW §4.3, Invariant I7).
 *
 * Keeps retention (14-day TTL + 50 MB LRU cap, always preserving the 3 newest
 * snapshots per notebook) and non-destructive recovery merges 100% pure and
 * unit-testable.
 *
 * No DOM, no Obsidian, no IndexedDB.
 */

import type { InkDocument } from "./document";
import { BACKUP_KINDS, JOURNAL_KINDS, addMissing } from "./recovery-merge";
import { readStoredDocument, storedPage } from "./serialize";

/** Metadata for one compressed local recovery snapshot. */
export interface RecoverySnapshotMeta {
  readonly id: string;
  readonly notebookKey: string;
  readonly ts: number;
  readonly contentHash: string;
  readonly byteLength: number;
  readonly pageCount: number;
  readonly strokeCount: number;
}

/** One unacknowledged write-ahead journal entry for a dirty page. */
export interface UnsavedJournalEntry {
  readonly notebookKey: string;
  readonly pageId: string;
  /** Encoded single-page `InkDocument` payload (`encodeDocument`). */
  readonly payload: string;
  readonly ts: number;
}

/** Every page of `doc` as journal entries, to carry its ink onto another document. */
export function journalOf(doc: InkDocument): UnsavedJournalEntry[] {
  return doc.pages.map((page) => ({
    notebookKey: "",
    pageId: page.id,
    payload: JSON.stringify({ pages: [storedPage(page)] }),
    ts: 0,
  }));
}

export const RECOVERY_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
export const RECOVERY_MAX_BYTES = 50 * 1024 * 1024;
export const RECOVERY_MIN_KEEP_PER_NOTEBOOK = 3;
export const RECOVERY_SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000;

/** Whether a new periodic snapshot should be taken given the previous one. */
export function shouldTakeSnapshot(
  last: Pick<RecoverySnapshotMeta, "ts" | "contentHash"> | null,
  contentHash: string,
  now: number,
  minIntervalMs = RECOVERY_SNAPSHOT_INTERVAL_MS,
): boolean {
  if (!last) return true;
  if (last.contentHash === contentHash) return false;
  return now - last.ts >= minIntervalMs;
}

/**
 * Choose which snapshot IDs to prune under TTL (`maxAgeMs`) and total size
 * (`maxBytes`) budgets, always keeping at least `minKeepPerNotebook` newest
 * snapshots for every notebook.
 */
export function pruneSnapshots(
  snapshots: readonly RecoverySnapshotMeta[],
  now: number,
  maxAgeMs = RECOVERY_MAX_AGE_MS,
  maxBytes = RECOVERY_MAX_BYTES,
  minKeepPerNotebook = RECOVERY_MIN_KEEP_PER_NOTEBOOK,
): string[] {
  const byNotebook = new Map<string, RecoverySnapshotMeta[]>();
  for (const snap of snapshots) {
    const list = byNotebook.get(snap.notebookKey) ?? [];
    list.push(snap);
    byNotebook.set(snap.notebookKey, list);
  }
  const protectedIds = new Set<string>();
  for (const list of byNotebook.values()) {
    list.sort((a, b) => b.ts - a.ts);
    for (let i = 0; i < Math.min(minKeepPerNotebook, list.length); i++) {
      protectedIds.add(list[i].id);
    }
  }

  const drop = new Set<string>();
  const remaining: RecoverySnapshotMeta[] = [];
  for (const snap of snapshots) {
    if (!protectedIds.has(snap.id) && now - snap.ts > maxAgeMs) {
      drop.add(snap.id);
    } else {
      remaining.push(snap);
    }
  }

  let totalBytes = remaining.reduce((sum, s) => sum + s.byteLength, 0);
  if (totalBytes > maxBytes) {
    // Evict oldest unprotected snapshots first.
    const candidates = remaining.filter((s) => !protectedIds.has(s.id)).sort((a, b) => a.ts - b.ts);
    for (const snap of candidates) {
      if (totalBytes <= maxBytes) break;
      drop.add(snap.id);
      totalBytes -= snap.byteLength;
    }
  }

  return [...drop];
}

/** Count total strokes across all pages of `doc`. */
export function countDocumentStrokes(doc: InkDocument): number {
  let total = 0;
  for (const page of doc.pages) total += page.strokes.length;
  return total;
}

/**
 * Non-destructively merge missing strokes and pages from `source` (a backup)
 * into `target`. Never removes or overwrites anything already in `target`, and
 * leaves out what has moved to another page since (`recovery-merge.ts`).
 */
export function mergeSnapshotMissingInk(
  target: InkDocument,
  source: InkDocument,
): { doc: InkDocument; addedStrokes: number; addedPages: string[] } {
  const { doc, addedStrokes, changedPages } = addMissing(target, source, BACKUP_KINDS);
  return { doc, addedStrokes, addedPages: changedPages };
}

/**
 * Recover what the unacknowledged journal entries have and `doc` lacks (e.g.
 * after an iPadOS background kill, or a reopen before the save landed). What
 * an entry says left its page for another one is taken off the old page.
 * `recoveredPages` names every page that changed: they need saving, also when
 * no stroke was recovered.
 */
export function mergeJournalIntoDocument(
  doc: InkDocument,
  entries: readonly UnsavedJournalEntry[],
  fallbackWidth?: number,
): { doc: InkDocument; recoveredStrokes: number; recoveredPages: string[] } {
  const read: InkDocument[] = [];
  for (const entry of [...entries].sort((a, b) => a.ts - b.ts)) {
    try {
      read.push(
        readStoredDocument(JSON.parse(entry.payload) as Record<string, unknown>, fallbackWidth),
      );
    } catch {
      // Corrupt journal entry: skip safely without blocking open.
    }
  }
  // Each page as the journal has it last.
  const pages = new Map(read.flatMap((each) => each.pages).map((page) => [page.id, page]));
  let current = doc;
  let recoveredStrokes = 0;
  const recoveredPages = new Set<string>();
  for (const source of read) {
    const merged = addMissing(current, source, JOURNAL_KINDS, (pageId, kind, id) => {
      const page = pages.get(pageId);
      return page !== undefined && !page[kind]?.some((item) => item.id === id);
    });
    current = merged.doc;
    recoveredStrokes += merged.addedStrokes;
    for (const id of merged.changedPages) recoveredPages.add(id);
  }
  return { doc: current, recoveredStrokes, recoveredPages: [...recoveredPages] };
}
