/**
 * The vault side of a notebook kept as one file per page per device
 * (FineNotes#274, `model/device-pages`): finding its page folder, its stamp,
 * and reading it, for the readers that are not the notebook view (Home,
 * page embeds). Read-only: nothing here writes.
 */

import { type App, TFile, TFolder } from "obsidian";
import type { InkDocument } from "../model/document";
import { pageFileName } from "../model/device-pages-writer";
import {
  type FileStamp,
  classifyFolderEntry,
  devicePagesFolderOf,
  isSharedPagesId,
  notebookStat,
  pagesFolderMove,
  readDeviceFileName,
  readDevicePagesNotebook,
} from "../model/device-pages";
import { normalizeVaultPathKey } from "../model/empty-open";
import { pagesFolderFor } from "./pages-place";

/**
 * The id of each notebook kept as page files, by path, as its file was last
 * read here (the id is in its payload's label, which only a read sees).
 * What asks without reading (Home's stamps) goes by this.
 */
const knownIds = new Map<string, { id: string | null; stamp?: string }>();

/**
 * A notebook's file was read: remember its id (`null`: not kept as page
 * files), and the file's `stamp` (`<mtime>:<size>`) when the reader knows it.
 */
export function rememberNotebookId(path: string, id: string | null, stamp?: string): void {
  knownIds.set(path, { id, stamp });
}

/** The id read in the file at `path` as of `stamp`: `undefined` when not read as of then. */
export function knownNotebookId(path: string, stamp: string): string | null | undefined {
  const known = knownIds.get(path);
  return known && known.stamp === stamp ? known.id : undefined;
}

/** The vault path of a notebook's page folder, from the id last read in its file (`null`: none). */
export function devicePagesFolderPath(app: App, file: TFile): string | null {
  const id = knownIds.get(file.path)?.id;
  return id ? pagesFolderFor(app, file.path, id) : null;
}

/** A notebook's page folder, when it is kept as page files and the folder is there. */
export function devicePagesFolderFor(app: App, file: TFile): TFolder | null {
  const path = devicePagesFolderPath(app, file);
  const folder = path === null ? null : app.vault.getAbstractFileByPath(path);
  return folder instanceof TFolder ? folder : null;
}

/** Whether a notebook other than those in `gone` is known to keep its pages under `id`. */
export function pagesIdInUse(app: App, id: string, gone: ReadonlySet<string>): boolean {
  return [...knownIds].some(
    ([path, known]) => known.id === id && !gone.has(path) && app.vault.getFileByPath(path) !== null,
  );
}

/**
 * A notebook kept as page files moved from `from` to `to` (closed, or open:
 * the view calls this too): its page folder follows, exactly, when it was
 * left behind (`pagesFolderMove`). Several callers may ask for one move;
 * the first does it and the others find nothing left to move.
 */
export function movePagesFolder(app: App, from: string, to: string, id: string): Promise<void> {
  // In the vault's folder for pages (#524): it stays where it is.
  if (isSharedPagesId(id)) return Promise.resolve();
  // One move at a time, each looking afresh: two callers asking at once (the
  // view and the rename handler) must not both move the folder.
  const run = moving.then(() => moveNow(app, from, to, id));
  moving = run.catch(() => undefined);
  return run;
}

/** The moves asked for, in turn. */
let moving: Promise<void> = Promise.resolve();

async function moveNow(app: App, from: string, to: string, id: string): Promise<void> {
  const exists = (path: string): boolean => app.vault.getAbstractFileByPath(path) !== null;
  const oldPath = devicePagesFolderOf(from, id);
  const nextPath = devicePagesFolderOf(to, id);
  if (oldPath === nextPath) return;
  const move = pagesFolderMove(from, to, id, exists);
  const folder = app.vault.getAbstractFileByPath(oldPath);
  if (!(folder instanceof TFolder)) return;
  try {
    if (move) {
      const parent = move.to.slice(0, move.to.lastIndexOf("/"));
      if (parent && !exists(parent)) await app.vault.createFolder(parent);
      await app.fileManager.renameFile(folder, move.to);
    } else if (exists(nextPath)) {
      // Destination already exists (e.g. a peer synced a file to the new folder first):
      // merge non-colliding files from `oldPath` into `nextPath` so nothing is orphaned.
      for (const child of [...folder.children]) {
        if (!(child instanceof TFile)) continue;
        const dest = `${nextPath}/${child.name}`;
        if (!exists(dest)) await app.fileManager.renameFile(child, dest);
      }
      if (folder.children.length === 0) await app.fileManager.trashFile(folder);
    } else {
      return;
    }
    // The `Pages/` it left, when nothing else is in it now.
    const left = app.vault.getAbstractFileByPath(oldPath.slice(0, oldPath.lastIndexOf("/")));
    if (left instanceof TFolder && left.children.length === 0) {
      await app.fileManager.trashFile(left);
    }
  } catch (error) {
    // Moved meanwhile by another caller, or the place was taken: left as it is.
    if (exists(oldPath)) console.error("FineNotes: could not move a notebook's pages", error);
  }
}

/** The files of a page folder that belong to the layout (including conflict copies). */
function deviceFilesIn(folder: TFolder): TFile[] {
  return (Array.isArray(folder.children) ? folder.children : []).filter(
    (child): child is TFile => child instanceof TFile && classifyFolderEntry(child.name) !== null,
  );
}

/**
 * A notebook file's size and last change, counting the files in its page
 * folder: a notebook kept as one file per page per device saves without its
 * own file changing.
 */
export function notebookStatOf(app: App, file: TFile): FileStamp {
  const folder = devicePagesFolderFor(app, file);
  if (!folder) return file.stat;
  return notebookStat(
    file.stat,
    deviceFilesIn(folder).map((page) => page.stat),
  );
}

/** The text of `files` (Obsidian's cached copies), by name; an unreadable one is left out. */
async function textsOf(app: App, files: readonly TFile[]): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  await Promise.all(
    files.map(async (file) => {
      try {
        texts.set(file.name, await app.vault.cachedRead(file));
      } catch {
        // Unreadable: as one not synced yet.
      }
    }),
  );
  return texts;
}

/**
 * A notebook kept as one file per page per device, joined from the files in
 * its page folder at `folderPath` (none yet: the legacy notebook alone).
 * With `onlyPage` (an index), only that page's files are read besides the
 * metas, so an embed of one page reads one page: the notebook's other pages
 * are then as the legacy notebook and the metas have them. `null` when the
 * notebook file's own payload cannot be read.
 */
export async function readDevicePagesFolder(
  app: App,
  payload: string,
  folderPath: string,
  fallbackWidth?: number,
  /** One page alone: by its index, or by its id. */
  onlyPage?: number | string,
): Promise<InkDocument | null> {
  const folder = app.vault.getAbstractFileByPath(folderPath);
  let files = folder instanceof TFolder ? deviceFilesIn(folder) : [];
  try {
    if (onlyPage !== undefined) {
      const metas = files.filter((file) => readDeviceFileName(file.name)?.kind === "meta");
      const order = readDevicePagesNotebook(payload, await textsOf(app, metas), fallbackWidth);
      const id =
        typeof onlyPage === "string"
          ? order.doc.pages.find((page) => page.id === onlyPage)?.id
          : order.doc.pages[onlyPage]?.id;
      const devices = new Set(files.map((file) => readDeviceFileName(file.name)?.device));
      const names = new Set(
        id === undefined
          ? []
          : [...devices].flatMap((device) =>
              device ? [normalizeVaultPathKey(pageFileName(id, device))] : [],
            ),
      );
      files = [...metas, ...files.filter((file) => names.has(normalizeVaultPathKey(file.name)))];
    }
    return readDevicePagesNotebook(payload, await textsOf(app, files), fallbackWidth).doc;
  } catch {
    return null;
  }
}
