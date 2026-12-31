/**
 * Out-of-vault IndexedDB recovery store (`finenotes-recovery`).
 *
 * Holds:
 * 1. `watermarks`: monotonic `(maxRev, maxDot, installNonce)` per notebook
 *    for device-ID collision and backup-rollback detection (`device-identity.ts`).
 * 2. `journal`: write-ahead log of dirty pages cleared only after confirmed
 *    vault writes (recovers ink lost to iPadOS background kills).
 * 3. `snapshots`: rolling compressed DEFLATE checkpoints (14-day TTL, 50 MB LRU).
 *
 * Sync tools (Obsidian Sync, iCloud, Drive, Syncthing, Git) never see IndexedDB.
 * Every writer copies its inputs synchronously before its first `await`.
 */

import type { DeviceWatermark } from "../model/device-identity";
import type { InkDocument } from "../model/document";
import {
  type RecoverySnapshotMeta,
  type UnsavedJournalEntry,
  countDocumentStrokes,
  pruneSnapshots,
  shouldTakeSnapshot,
} from "../model/recovery-plan";
import { payloadHash } from "../model/device-pages";
import { decodeDocument, encodeDocument, storedPage } from "../model/serialize";

const DB_NAME = "finenotes-recovery";
const DB_VERSION = 1;
const STORE_WATERMARKS = "watermarks";
const STORE_JOURNAL = "journal";
const STORE_SNAPSHOTS = "snapshots";

interface StoredSnapshot extends RecoverySnapshotMeta {
  readonly payload: string;
}

interface StoredJournal extends UnsavedJournalEntry {
  readonly key: string;
}

interface StoredWatermark extends DeviceWatermark {
  readonly key: string;
}

function idbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase | null> {
  if (!idbAvailable()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_WATERMARKS)) {
          db.createObjectStore(STORE_WATERMARKS, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(STORE_JOURNAL)) {
          const j = db.createObjectStore(STORE_JOURNAL, { keyPath: "key" });
          j.createIndex("notebookKey", "notebookKey", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          const s = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: "id" });
          s.createIndex("notebookKey", "notebookKey", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export class RecoveryStore {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private readonly lastSnap = new Map<string, { ts: number; contentHash: string }>();

  constructor(private readonly vaultId: string) {}

  private db(): Promise<IDBDatabase | null> {
    this.dbPromise ??= openDb();
    return this.dbPromise;
  }

  private nbKey(notebookKey: string): string {
    return `${this.vaultId}\n${notebookKey}`;
  }

  // --- Watermarks (collision & rollback guard) --------------------------------

  async getWatermark(notebookId: string): Promise<DeviceWatermark | null> {
    const db = await this.db();
    if (!db) return null;
    try {
      const tx = db.transaction(STORE_WATERMARKS, "readonly");
      const rec = await reqPromise(
        tx.objectStore(STORE_WATERMARKS).get(this.nbKey(notebookId)) as IDBRequest<
          StoredWatermark | undefined
        >,
      );
      return rec ?? null;
    } catch {
      return null;
    }
  }

  async putWatermark(notebookId: string, watermark: DeviceWatermark): Promise<void> {
    const record: StoredWatermark = { ...watermark, key: this.nbKey(notebookId) };
    const db = await this.db();
    if (!db) return;
    try {
      const tx = db.transaction(STORE_WATERMARKS, "readwrite");
      tx.objectStore(STORE_WATERMARKS).put(record);
      await txDone(tx);
    } catch {
      // Non-fatal: never block vault saves.
    }
  }

  // --- Write-ahead journal ----------------------------------------------------

  async writeJournal(
    notebookKey: string,
    doc: InkDocument,
    pageIds: readonly string[],
  ): Promise<void> {
    // Copy & serialize synchronously before first await (model-data.md:266).
    const nk = this.nbKey(notebookKey);
    const now = Date.now();
    const records: StoredJournal[] = [];
    const byId = new Map(doc.pages.map((p) => [p.id, p]));
    for (const pageId of pageIds) {
      const page = byId.get(pageId);
      if (!page) continue;
      const mini = JSON.stringify({ pages: [storedPage(page)] });
      records.push({ key: `${nk}\n${pageId}`, notebookKey: nk, pageId, payload: mini, ts: now });
    }
    if (records.length === 0) return;
    const db = await this.db();
    if (!db) return;
    try {
      const tx = db.transaction(STORE_JOURNAL, "readwrite");
      const store = tx.objectStore(STORE_JOURNAL);
      for (const rec of records) store.put(rec);
      await txDone(tx);
    } catch {
      // Non-fatal.
    }
  }

  async readJournal(notebookKey: string): Promise<UnsavedJournalEntry[]> {
    const nk = this.nbKey(notebookKey);
    const db = await this.db();
    if (!db) return [];
    try {
      const tx = db.transaction(STORE_JOURNAL, "readonly");
      const idx = tx.objectStore(STORE_JOURNAL).index("notebookKey");
      const rows = await reqPromise(idx.getAll(nk) as IDBRequest<StoredJournal[]>);
      return rows ?? [];
    } catch {
      return [];
    }
  }

  /**
   * What this device has of a notebook: whether it kept a snapshot, and its
   * journal. Unlike the reads above it throws when the store cannot answer,
   * for a caller to whom "none" and "not known" are not the same.
   */
  async evidenceOf(
    notebookKey: string,
  ): Promise<{ backedUp: boolean; journal: UnsavedJournalEntry[] }> {
    const nk = this.nbKey(notebookKey);
    const db = await this.db();
    if (!db) throw new Error("no recovery store");
    const tx = db.transaction([STORE_SNAPSHOTS, STORE_JOURNAL], "readonly");
    const [snapshots, journal] = await Promise.all([
      reqPromise(tx.objectStore(STORE_SNAPSHOTS).index("notebookKey").count(nk)),
      reqPromise(
        tx.objectStore(STORE_JOURNAL).index("notebookKey").getAll(nk) as IDBRequest<
          StoredJournal[]
        >,
      ),
    ]);
    return { backedUp: snapshots > 0, journal };
  }

  async clearJournal(notebookKey: string, pageIds?: readonly string[]): Promise<void> {
    const nk = this.nbKey(notebookKey);
    const ids = pageIds ? [...pageIds] : null;
    const db = await this.db();
    if (!db) return;
    try {
      const tx = db.transaction(STORE_JOURNAL, "readwrite");
      const store = tx.objectStore(STORE_JOURNAL);
      if (ids) {
        for (const pageId of ids) store.delete(`${nk}\n${pageId}`);
      } else {
        const idx = store.index("notebookKey");
        const keys = await reqPromise(idx.getAllKeys(nk));
        for (const k of keys) store.delete(k);
      }
      await txDone(tx);
    } catch {
      // Non-fatal.
    }
  }

  // --- Rolling compressed snapshots -------------------------------------------

  async maybeSnapshot(notebookKey: string, doc: InkDocument, force = false): Promise<void> {
    const nk = this.nbKey(notebookKey);
    const now = Date.now();
    const payload = encodeDocument(doc);
    const contentHash = payloadHash(payload);
    const last = this.lastSnap.get(nk) ?? null;
    if (!force && !shouldTakeSnapshot(last, contentHash, now)) return;
    if (last?.contentHash === contentHash) return;
    this.lastSnap.set(nk, { ts: now, contentHash });

    const record: StoredSnapshot = {
      id: `${nk}\n${now}\n${contentHash.slice(0, 8)}`,
      notebookKey: nk,
      ts: now,
      contentHash,
      byteLength: payload.length,
      pageCount: doc.pages.length,
      strokeCount: countDocumentStrokes(doc),
      payload,
    };

    const db = await this.db();
    if (!db) return;
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
      const store = tx.objectStore(STORE_SNAPSHOTS);
      store.put(record);
      const all = await reqPromise(store.getAll() as IDBRequest<StoredSnapshot[]>);
      const metas: RecoverySnapshotMeta[] = all.map(({ payload: _p, ...m }) => m);
      for (const dropId of pruneSnapshots(metas, now)) store.delete(dropId);
      await txDone(tx);
    } catch {
      // Non-fatal.
    }
  }

  async listSnapshots(notebookKey: string): Promise<RecoverySnapshotMeta[]> {
    const nk = this.nbKey(notebookKey);
    const db = await this.db();
    if (!db) return [];
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
      const idx = tx.objectStore(STORE_SNAPSHOTS).index("notebookKey");
      const rows = await reqPromise(idx.getAll(nk) as IDBRequest<StoredSnapshot[]>);
      return rows.map(({ payload: _p, ...m }) => m).sort((a, b) => b.ts - a.ts);
    } catch {
      return [];
    }
  }

  async loadSnapshot(id: string, fallbackWidth?: number): Promise<InkDocument | null> {
    const db = await this.db();
    if (!db) return null;
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
      const row = await reqPromise(
        tx.objectStore(STORE_SNAPSHOTS).get(id) as IDBRequest<StoredSnapshot | undefined>,
      );
      return row ? decodeDocument(row.payload, fallbackWidth) : null;
    } catch {
      return null;
    }
  }
}
