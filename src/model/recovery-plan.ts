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

import type { InkDocument, Page } from "./document";
import { readStoredDocument } from "./serialize";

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
 * Non-destructively merge missing strokes and pages from `source` into `target`.
 * Never removes or overwrites anything already in `target`.
 */
export function mergeSnapshotMissingInk(
  target: InkDocument,
  source: InkDocument,
): { doc: InkDocument; addedStrokes: number; addedPages: string[] } {
  const nextPages: Page[] = target.pages.map((p) => ({
    ...p,
    strokes: [...p.strokes],
    images: [...p.images],
    textBoxes: [...p.textBoxes],
  }));
  const byId = new Map(nextPages.map((p) => [p.id, p]));
  let addedStrokes = 0;
  const addedPages: string[] = [];

  for (const srcPage of source.pages) {
    const existing = byId.get(srcPage.id);
    if (!existing) {
      nextPages.push({
        ...srcPage,
        strokes: [...srcPage.strokes],
        images: [...srcPage.images],
        textBoxes: [...srcPage.textBoxes],
      });
      addedStrokes += srcPage.strokes.length;
      addedPages.push(srcPage.id);
      continue;
    }
    const seenStrokes = new Set(existing.strokes.map((s) => s.id));
    let pageChanged = false;
    for (const stroke of srcPage.strokes) {
      if (!seenStrokes.has(stroke.id)) {
        existing.strokes.push(stroke);
        seenStrokes.add(stroke.id);
        addedStrokes++;
        pageChanged = true;
      }
    }
    const seenTexts = new Set(existing.textBoxes.map((tb) => tb.id));
    for (const tb of srcPage.textBoxes) {
      if (!seenTexts.has(tb.id)) {
        existing.textBoxes.push(tb);
        seenTexts.add(tb.id);
        pageChanged = true;
      }
    }
    if (pageChanged) addedPages.push(srcPage.id);
  }

  return {
    doc: { ...target, pages: nextPages },
    addedStrokes,
    addedPages,
  };
}

/**
 * Additively recover any strokes/elements from unacknowledged WAL journal
 * entries that are missing from `doc` (e.g. after an iPadOS background kill).
 */
export function mergeJournalIntoDocument(
  doc: InkDocument,
  entries: readonly UnsavedJournalEntry[],
  fallbackWidth?: number,
): { doc: InkDocument; recoveredStrokes: number; recoveredPages: string[] } {
  let current = doc;
  let recoveredStrokes = 0;
  const recoveredPages = new Set<string>();
  const sorted = [...entries].sort((a, b) => a.ts - b.ts);
  for (const entry of sorted) {
    try {
      const parsed = JSON.parse(entry.payload) as Record<string, unknown>;
      const recoveredDoc = readStoredDocument(parsed, fallbackWidth);
      const merged = mergeSnapshotMissingInk(current, recoveredDoc);
      current = merged.doc;
      recoveredStrokes += merged.addedStrokes;
      for (const id of merged.addedPages) recoveredPages.add(id);
    } catch {
      // Corrupt journal entry: skip safely without blocking open.
    }
  }
  return { doc: current, recoveredStrokes, recoveredPages: [...recoveredPages] };
}
