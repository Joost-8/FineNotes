/**
 * Where a notebook's page folder is. Beside the notebook (`Pages/<id>`), or,
 * for a notebook without a folder of its own and with the Folder for pages
 * setting set, in that one folder (`<folder>/pages-<id>`, discussion #524).
 *
 * Which of the two a notebook uses is in its own file (`pages-folder` in its
 * label), never in the setting alone: the setting may not sync, and a device
 * looking in the wrong place would show the notebook without its pages. The
 * folder itself is looked for by name in the whole vault, so it may also be
 * moved, or be in another device's folder for pages.
 */

import { type App, type TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import { cleanFolder } from "../model/attachment-folders";
import {
  barePagesId,
  classifyFolderEntry,
  devicePagesFolderOf,
  isSharedPagesId,
  sharedPagesId,
} from "../model/device-pages";
import { randomId } from "../model/device-pages-writer";
import { isFolderNotebook } from "../model/folder-notebook";

/** The Folder for pages setting; `undefined` while it is empty. */
let root: string | undefined;

/** The Folder for pages setting as it is now. */
export function setPagesRoot(folder: string | undefined): void {
  root = cleanFolder(folder);
}

/** The folders named `pages-<id>` in the vault, by that name; kept while {@link foldersChanged} tells. */
let shared: { app: App; folders: Map<string, string[]> } | null = null;
let watched = false;

/** A folder was made, moved or deleted: look again. Called for every such file event. */
export function foldersChanged(file: TAbstractFile): void {
  watched = true;
  if (file instanceof TFolder) shared = null;
}

function sharedFolders(app: App, id: string): string[] {
  if (watched && shared?.app === app) return shared.folders.get(id) ?? [];
  const found = new Map<string, string[]>();
  for (const item of app.vault.getAllLoadedFiles()) {
    const name = item.path.slice(item.path.lastIndexOf("/") + 1);
    if (!(item instanceof TFolder) || !isSharedPagesId(name)) continue;
    found.set(name, [...(found.get(name) ?? []), item.path].sort());
  }
  shared = { app, folders: found };
  return found.get(id) ?? [];
}

/** The id for a notebook made at `path`, which says where its page folder goes. */
export function pagesIdFor(path: string, id: string = randomId()): string {
  return root !== undefined && !isFolderNotebook(path) ? sharedPagesId(id) : id;
}

/** The page folder of the notebook at `path` with `id` (`notebookIdOf`), there or not yet. */
export function pagesFolderFor(app: App, path: string, id: string): string {
  if (!isSharedPagesId(id)) return devicePagesFolderOf(path, id);
  const inRoot = root === undefined ? null : normalizePath(`${root}/${id}`);
  const found = sharedFolders(app, id);
  if (inRoot !== null && found.includes(inRoot)) return inRoot;
  return found[0] ?? inRoot ?? devicePagesFolderOf(path, id);
}

/**
 * Bring every page file of a notebook in the folder for pages together in
 * `to`: those still beside it (it was moved here on another device while this
 * one wrote there), and those in a second folder of its name. Nothing is
 * lost: where both hold a file of one name, the newer keeps it and the other
 * stays as a conflict copy, which the reader joins in.
 */
export function gatherPages(app: App, path: string, id: string, to?: string): Promise<void> {
  if (!isSharedPagesId(id)) return Promise.resolve();
  const run = gathering.then(() => gatherNow(app, path, id, to ?? pagesFolderFor(app, path, id)));
  gathering = run.catch((error: unknown) => {
    console.error("FineNotes: could not bring a notebook's pages together", error);
  });
  return gathering;
}

/** One at a time: two views opening a notebook must not both move its files. */
let gathering: Promise<void> = Promise.resolve();

async function gatherNow(app: App, path: string, id: string, to: string): Promise<void> {
  const beside = devicePagesFolderOf(path, barePagesId(id));
  for (const from of [beside, ...sharedFolders(app, id)]) {
    if (from === to) continue;
    const folder = app.vault.getAbstractFileByPath(from);
    if (!(folder instanceof TFolder)) continue;
    await ensureFolder(app, to.slice(0, Math.max(0, to.lastIndexOf("/"))));
    if (!app.vault.getAbstractFileByPath(to)) {
      await app.fileManager.renameFile(folder, to);
    } else {
      for (const child of [...folder.children]) {
        if (child instanceof TFile && classifyFolderEntry(child.name))
          await joinFile(app, child, to);
      }
      if (folder.children.length === 0) await app.fileManager.trashFile(folder);
    }
    if (from !== beside) continue;
    const pages = app.vault.getAbstractFileByPath(from.slice(0, from.lastIndexOf("/")));
    if (pages instanceof TFolder && pages.children.length === 0) {
      await app.fileManager.trashFile(pages);
    }
  }
}

/** `file` into the page folder `to`, whatever is there under its name. */
async function joinFile(app: App, file: TFile, to: string): Promise<void> {
  const { vault, fileManager } = app;
  const place = `${to}/${file.name}`;
  const there = vault.getAbstractFileByPath(place);
  if (!(there instanceof TFile)) {
    await fileManager.renameFile(file, place);
    return;
  }
  if ((await vault.read(there)) === (await vault.read(file))) {
    await fileManager.trashFile(file);
    return;
  }
  const stem = file.name.slice(0, -".md".length);
  let aside = `${to}/${stem} (conflicted copy).md`;
  for (let n = 2; vault.getAbstractFileByPath(aside); n++) {
    aside = `${to}/${stem} (conflicted copy ${n}).md`;
  }
  if (file.stat.mtime > there.stat.mtime) {
    await fileManager.renameFile(there, aside);
    await fileManager.renameFile(file, place);
  } else {
    await fileManager.renameFile(file, aside);
  }
}

async function ensureFolder(app: App, path: string): Promise<void> {
  if (!path || app.vault.getAbstractFileByPath(path)) return;
  await ensureFolder(app, path.slice(0, Math.max(0, path.lastIndexOf("/"))));
  await app.vault.createFolder(path);
}

/** Whether `id`'s page folder is in the vault already, and where the setting puts it. */
export function sharedPlace(app: App, id: string): { found: string[]; to: string | null } {
  return {
    found: sharedFolders(app, id),
    to: root === undefined ? null : normalizePath(`${root}/${id}`),
  };
}
