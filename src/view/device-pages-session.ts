/**
 * The notebook view's side of a notebook kept as one file per page per
 * device (FineNotes#274): this device's id, reading the page folder, and
 * writing this device's files in it, one save at a time.
 *
 * The writing itself is decided by `model/device-pages-writer`; this only
 * does the vault's part, so it stays small.
 */

import { type App, TFile, TFolder, normalizePath } from "obsidian";
import type { InkDocument } from "../model/document";
import {
  isSharedPagesId,
  notebookIdOf,
  type DevicePagesLoad,
  classifyFolderEntry,
  readDeviceFileName,
  readDevicePagesNotebook,
  readMetaFile,
  readPageFile,
} from "../model/device-pages";
import { gatherPages, pagesFolderFor } from "./pages-place";
import { type SyncHoldState, computeSyncHold } from "../model/device-pages-hold";
import {
  type DeviceFileWrite,
  DevicePagesWriter,
  movedNotebook,
  movedNotebookSteps,
  randomId,
} from "../model/device-pages-writer";
import { type Steps, runSliced } from "../model/steps";
import { type DotClock, attachDotClock } from "../model/dot-ids";
import { isDeviceId } from "../model/provenance";
import { mergeReload } from "../model/reload-merge";
import { decodeDocument, encodeDocument } from "../model/serialize";
import { siblingWrites } from "../model/sibling-writes";

/** Where this install keeps its device id: the app's local storage, never data.json (it syncs). */
const DEVICE_ID_KEY = "finenotes-device-id";

/** This install's device id, made on first use. */
export function deviceIdOf(app: App): string {
  try {
    const kept: unknown = app.loadLocalStorage(DEVICE_ID_KEY);
    if (isDeviceId(kept)) return kept;
  } catch {
    // No local storage: a new id, kept if it can be.
  }
  const id = randomId();
  try {
    app.saveLocalStorage(DEVICE_ID_KEY, id);
  } catch {
    // Not kept: this session still writes as one device.
  }
  return id;
}

/** The last part of a vault path. */
function lastSegment(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** The folder a vault path is in ("" for the root). */
function parentOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/** The count of this device's writes a read of the page folder began at (#426). */
const readAt = new WeakMap<ReadonlyMap<string, string>, number>();

/** One open notebook kept as one file per page per device. */
export class DevicePagesSession {
  /** Set once the notebook is writable (not whole-notebook locked): then it can be written. */
  writer: DevicePagesWriter | null = null;
  /** Per-page vs whole-notebook sync hold state from the most recent `load()`. */
  hold: SyncHoldState = {
    locked: false,
    lockReason: null,
    arrivingPages: new Set(),
    newerPages: new Set(),
    items: [],
    pendingCount: 0,
  };
  /** Most recent load result (for diagnostics and status popover). */
  lastLoad: DevicePagesLoad | null = null;
  readonly clock: DotClock;
  /**
   * The last text of each file that read whole, by name. A file a sync is
   * writing (empty first, or cut short) is read as this meanwhile, so the
   * page it holds never blanks; it is read again once it is whole.
   */
  private readonly whole = new Map<string, string>();
  /**
   * The count of this device's writes to the page folder this session has
   * read up to (`siblingWrites`): behind it, another view of the notebook
   * wrote, and this one reads again before it writes over anything (#426).
   */
  private seen: number;
  /**
   * What a merge starts from, and the width the files were read at: the
   * files as this session knows them (as last loaded, with its own writes
   * since), or, once it has carried its changes onto another view's, the
   * notebook it carried (as stored).
   */
  private base: {
    width: number;
    texts: ReadonlyMap<string, string> | null;
    doc: InkDocument | null;
  } | null = null;
  /**
   * The notebook's id, which names its page folder: how its views find each
   * other in `siblingWrites`, before and after the notebook moves.
   */
  private readonly notebook: string;

  constructor(
    private readonly app: App,
    /** The notebook file's path. */
    readonly path: string,
    /** The notebook file's payload: the legacy notebook. */
    readonly payload: string,
    /** The page folder's vault path when the session began ({@link folder}). */
    private readonly folderThen: string,
    readonly device: string,
    /** The session this one follows (the same notebook read again): its writes come first. */
    previous: DevicePagesSession | null = null,
    /** The clock the notebook's ids already come from (a notebook moving here), if any. */
    clock: DotClock | null = null,
  ) {
    this.notebook = lastSegment(folderThen);
    this.clock = siblingWrites.clock(this.notebook, device, clock ?? undefined);
    this.seen = siblingWrites.count(this.notebook);
    if (!previous) return;
    if (previous.notebook === this.notebook) {
      // The same notebook, moved or not: its files keep their names, and its views' writes count on.
      for (const [name, text] of previous.whole) this.whole.set(name, text);
      this.base = previous.base;
      this.seen = previous.seen;
    } else {
      // Another notebook's writes come first.
      void siblingWrites.queue(this.notebook, () => siblingWrites.settled(previous.notebook));
    }
  }

  /** The page folder's vault path: one in the vault's folder for pages may move meanwhile (#524). */
  get folder(): string {
    const id = notebookIdOf(this.payload);
    return id !== null && isSharedPagesId(id)
      ? pagesFolderFor(this.app, this.path, id)
      : this.folderThen;
  }

  /** The writes and reads of this notebook's folder under way, by any of its views. */
  private get writing(): Promise<void> {
    return siblingWrites.settled(this.notebook);
  }

  /**
   * Whether a change to `name` (a file in the page folder) is this session's
   * own write: a file this device writes, while no other view of the
   * notebook here has written since this one last read (#426).
   */
  isOwn(name: string): boolean {
    return readDeviceFileName(name)?.device === this.device && !this.behind();
  }

  /** Whether another view of this notebook on this device wrote since this session last read. */
  private behind(): boolean {
    return siblingWrites.count(this.notebook) !== this.seen;
  }

  /** The text of every file of the layout in the page folder, by name. */
  readFiles(): Promise<Map<string, string>> {
    // In turn with every view's writes: a save is read once it is on disk, never half way.
    return siblingWrites.queue(this.notebook, async () => {
      await gatherPages(this.app, this.path, notebookIdOf(this.payload) ?? "");
      const at = siblingWrites.count(this.notebook);
      const texts = await this.readTexts();
      readAt.set(texts, at);
      return texts;
    });
  }

  /** The files' texts as they are now, without waiting for the writes under way. */
  private async readTexts(): Promise<Map<string, string>> {
    const texts = new Map<string, string>();
    const folder = this.app.vault.getAbstractFileByPath(this.folder);
    const children = folder instanceof TFolder ? folder.children : [];
    await Promise.all(
      children.map(async (file) => {
        const kind = file instanceof TFile ? classifyFolderEntry(file.name) : null;
        if (!(file instanceof TFile) || !kind) return;
        let text: string | null = null;
        try {
          text = await this.app.vault.read(file);
        } catch {
          // Unreadable: as one being written.
        }
        if (kind.kind === "conflict") {
          if (text !== null) texts.set(file.name, text);
          return;
        }
        const read =
          text === null
            ? null
            : kind.kind === "meta"
              ? readMetaFile(text, kind.device)
              : readPageFile(text, kind.device);
        // Not whole (empty, cut short, or read threw): what it last held, if anything.
        // If nothing was cached yet (initial open over an evicted/unreadable file),
        // record "" so the reader marks it unreadable instead of silently dropping it.
        if (text === null || read === "unreadable" || read === "not-a-file") {
          const last = this.whole.get(file.name);
          if (last !== undefined) texts.set(file.name, last);
          else texts.set(file.name, text ?? "");
          return;
        }
        this.whole.set(file.name, text);
        texts.set(file.name, text);
      }),
    );
    return texts;
  }

  /**
   * The notebook made of `texts`. When nothing is still syncing, this device
   * may write it from now on ({@link writer}); otherwise it is shown as it is
   * and nothing is written. Throws when the legacy payload cannot be read.
   */
  load(texts: ReadonlyMap<string, string>, fallbackWidth: number): DevicePagesLoad {
    const load = readDevicePagesNotebook(this.payload, texts, fallbackWidth);
    attachDotClock(load.doc, this.clock);
    const hold = computeSyncHold(load, this.device);
    this.hold = hold;
    this.lastLoad = load;
    this.writer = hold.locked
      ? null
      : DevicePagesWriter.fromRead(
          this.device,
          this.clock,
          load.doc,
          load.sources,
          load.union,
          !load.syncing && load.conflicts.length === 0,
        );
    this.seen = readAt.get(texts) ?? this.seen;
    this.base = { texts, width: fallbackWidth, doc: null };
    return load;
  }

  /** Begin writing a notebook just moved to the layout, with a writer made when it was read. */
  startWith(writer: DevicePagesWriter, doc: InkDocument): void {
    attachDotClock(doc, this.clock);
    this.writer = writer;
  }

  /**
   * Begin writing a notebook just moved to the layout: `legacy` is the
   * notebook its payload holds, `doc` the one shown (what changed since is
   * written to page files at the next save).
   */
  startFresh(legacy: InkDocument, doc: InkDocument): void {
    attachDotClock(doc, this.clock);
    this.writer = DevicePagesWriter.fresh(this.device, this.clock, legacy);
  }

  /**
   * Write what changed in `doc` since the last save: this device's changed
   * page files, then its meta. `changed`: the pages that may have changed
   * (`null`: any). Returns `true` when all writes landed (or nothing needed
   * writing), `false` when a write failed so callers keep dirty pages queued.
   */
  save(doc: InkDocument, changed: ReadonlySet<string> | null = null): Promise<boolean> {
    const writer = this.writer;
    if (!writer) return this.writing.then(() => true);
    // Another view of the notebook wrote: what this one changed goes onto that (#426).
    if (this.behind()) return this.queue(() => this.carryOnto(doc, changed));
    const writes = writer.save(doc, changed);
    if (writes.length === 0) return this.writing.then(() => true);
    return this.queue(async () => {
      if (this.behind()) {
        // Another view wrote while this save waited its turn.
        writer.unwritten();
        return this.carryOnto(doc, changed);
      }
      // Counted before the files change, so the other views' file events see it.
      this.seen = siblingWrites.wrote(this.notebook, this.seen);
      // What it wrote is what it knows the files hold: a later merge starts there.
      const base = this.base;
      const ok = await this.write(writes, writer);
      if (ok && base?.texts) {
        const texts = new Map(base.texts);
        for (const { name, text } of writes) texts.set(name, text);
        this.base = { texts, width: base.width, doc: null };
      }
      return ok;
    });
  }

  /** Run `step` in turn with every view's reads and writes of this notebook's folder. */
  private queue<T>(step: () => Promise<T>): Promise<T> {
    return siblingWrites.queue(this.notebook, step);
  }

  /**
   * Write what `doc` changed since this session last read onto the files as
   * another view of the notebook left them (#426): read them, merge (as a
   * one-file notebook merges a reload, `mergeReload`) and write the pages
   * `changed` names. The session stays behind until the view reads the files
   * again, so every save until then merges too.
   */
  private async carryOnto(doc: InkDocument, changed: ReadonlySet<string> | null): Promise<boolean> {
    const base = this.base;
    const stale = this.writer;
    if (!base || !stale) {
      // Never read (just moved to page files): nothing to tell its changes from the other's.
      const writes = stale?.save(doc, changed) ?? [];
      if (!stale || writes.length === 0) return true;
      this.seen = siblingWrites.wrote(this.notebook, this.seen);
      return this.write(writes, stale);
    }
    try {
      const texts = await this.readTexts();
      const width = base.width;
      const now = readDevicePagesNotebook(this.payload, texts, width);
      // Files another device is still syncing: written whole once the view has read them.
      if (now.syncing) {
        stale.unwritten();
        return false;
      }
      attachDotClock(now.doc, this.clock);
      const writer = DevicePagesWriter.fromRead(
        this.device,
        this.clock,
        now.doc,
        now.sources,
        now.union,
      );
      // All three as stored, so state the view keeps at run time never looks like a change.
      const stored = (notebook: InkDocument): InkDocument =>
        decodeDocument(encodeDocument(notebook), width);
      const before =
        base.doc ??
        stored(readDevicePagesNotebook(this.payload, base.texts ?? new Map(), width).doc);
      const mine = stored(doc);
      // The other view's files are not an older copy: what they lack, it erased.
      const merged = mergeReload(before, mine, stored(now.doc), { whole: true }).doc;
      const writes = writer.save(merged, changed);
      if (writes.length === 0) {
        this.writer = writer;
        this.base = { width, texts: null, doc: stored(doc) };
        return true;
      }
      // Counted before the files change, so the other views' file events see it.
      this.seen = siblingWrites.wrote(this.notebook, this.seen);
      if (await this.write(writes, writer)) {
        this.writer = writer;
        // A later carry, before the view reads again, starts from what this one carried:
        // else a change it made to something it carried would look made over there.
        this.base = { width, texts: null, doc: stored(doc) };
        return true;
      }
      stale.unwritten();
      return false;
    } catch (error) {
      console.error("FineNotes: could not save a page of this notebook", error);
      stale.unwritten();
      return false;
    }
  }

  /**
   * Write `writes` to the page folder: whether they all landed. On a
   * failure, commits only the files that landed and rolls back the rest so
   * `_meta` never advertises an unwritten page file.
   */
  private async write(
    writes: readonly DeviceFileWrite[],
    writer: DevicePagesWriter,
  ): Promise<boolean> {
    const written = new Set<string>();
    try {
      await this.ensureFolder(this.folder);
      for (const { name, text } of writes) {
        const path = normalizePath(`${this.folder}/${name}`);
        const file = this.app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) await this.app.vault.modify(file, text);
        else await this.app.vault.create(path, text);
        written.add(name);
      }
      writer.commit(written);
      return true;
    } catch (error) {
      console.error("FineNotes: could not save a page of this notebook", error);
      writer.unwritten(written);
      return false;
    }
  }

  /** Make `path` and the folders above it, as far as they are missing. */
  private async ensureFolder(path: string): Promise<void> {
    if (!path || this.app.vault.getAbstractFileByPath(path)) return;
    await this.ensureFolder(parentOf(path));
    try {
      await this.app.vault.createFolder(path);
    } catch (error) {
      // Made meanwhile (a sync): fine.
      if (!this.app.vault.getAbstractFileByPath(path)) throw error;
    }
  }
}

/** A one-file notebook's move to page files, worked out for `path` before its first save. */
export interface PlannedMove {
  path: string;
  as: { id: string; payload: string } | null;
}

/**
 * Work out `move`'s move to page files now, a slice at a time: its id hashes
 * the whole file, half a second in one block on an iPad when it was done at
 * the first save, between two strokes (#275). Waits while `held` (the pen is
 * down); given up once `wanted` is not.
 */
export async function planMove(
  move: { payload: string; moved?: PlannedMove },
  path: string,
  wanted: () => boolean,
  held: () => boolean,
): Promise<void> {
  const done = await inSlices(movedNotebookSteps(path, move.payload), () => !wanted(), held);
  if (done) move.moved = { path, as: done.value };
}

/** `move` moved to page files at `path`: as planned, or worked out now. */
export function plannedMove(
  move: { payload: string; moved?: PlannedMove },
  path: string,
): PlannedMove["as"] {
  return move.moved?.path === path ? move.moved.as : movedNotebook(path, move.payload);
}

/**
 * `runSliced` on this window's timer: `steps` a few ms at a time, given up
 * once `stop`, held (checked every 100 ms) while `held`.
 */
export function inSlices<T>(
  steps: Steps<T>,
  stop: () => boolean,
  held: () => boolean = () => false,
): Promise<{ value: T } | null> {
  const wait = (ms: number): Promise<void> => new Promise((done) => window.setTimeout(done, ms));
  const pause = async (): Promise<void> => {
    await wait(0);
    while (held() && !stop()) await wait(100);
  };
  return runSliced(steps, { stop, pause });
}
