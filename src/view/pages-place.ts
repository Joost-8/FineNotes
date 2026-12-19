/**
 * Where a notebook's page folder is. Beside the notebook (`Pages/<id>`), or,
 * for a notebook made without a folder of its own while the Folder for pages
 * setting is set, in that one folder (`<folder>/pages-<id>`, discussion #524).
 *
 * A notebook's own file says which, with the folder's path (`pages-folder` in
 * its label), and it never changes: each device writes its own files there,
 * and one that looked anywhere else would show the notebook without its ink.
 * Only when that folder is gone, moved by the user, is it looked for by name.
 */

import { type App, type TAbstractFile, TFile, TFolder } from "obsidian";
import { cleanFolder } from "../model/attachment-folders";
import {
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

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** The folders named `pages-<id>` in the vault, by that name; kept while {@link foldersChanged} tells. */
let shared: { app: App; folders: Map<string, string[]> } | null = null;
let watched = false;

/** A file or folder was made, moved or deleted: called for every such event. */
export function foldersChanged(file: TAbstractFile): void {
  watched = true;
  if (file instanceof TFolder) shared = null;
}

function foldersNamed(app: App, name: string): string[] {
  if (watched && shared?.app === app) return shared.folders.get(name) ?? [];
  const found = new Map<string, string[]>();
  for (const { path } of app.vault.getAllLoadedFiles().filter((f) => f instanceof TFolder)) {
    const at = nameOf(path);
    if (isSharedPagesId(at)) found.set(at, [...(found.get(at) ?? []), path].sort());
  }
  shared = { app, folders: found };
  return found.get(name) ?? [];
}

/** `folder` as the vault spells it: one in another case is the same folder on most devices. */
function asSpelled(app: App, folder: string): string {
  let at = app.vault.getRoot();
  const path: string[] = [];
  for (const part of folder.split("/")) {
    const same = at?.children.filter((child) => child.name.toLowerCase() === part.toLowerCase());
    const next = same?.find((child) => child.name === part) ?? same?.[0];
    path.push(next?.name ?? part);
    at = next instanceof TFolder ? next : (null as never);
  }
  return path.join("/");
}

/** The id for a notebook made at `path`, which says where its page folder goes. */
export function pagesIdFor(app: App, path: string, id: string = randomId()): string {
  return root === undefined || isFolderNotebook(path)
    ? id
    : sharedPagesId(asSpelled(app, root), id);
}

/** The page folder of the notebook at `path` with `id` (`notebookIdOf`), there or not yet. */
export function pagesFolderFor(app: App, path: string, id: string): string {
  if (!isSharedPagesId(id)) return devicePagesFolderOf(path, id);
  if (app.vault.getAbstractFileByPath(id)) return id;
  return foldersNamed(app, nameOf(id))[0] ?? id;
}

/**
 * The page files of a notebook in the folder for pages that are in a second
 * folder of its name, brought to the one read: the user moved the folder
 * while another device still wrote to the old place. A file that is in both
 * stays in both, and the one read counts.
 */
export function gatherPages(app: App, path: string, id: string): Promise<void> {
  if (!isSharedPagesId(id)) return Promise.resolve();
  // One at a time: two views opening a notebook must not both move its files.
  gathering = gathering
    .then(() => gatherNow(app, path, id))
    .catch((error: unknown) => {
      console.error("FineNotes: could not bring a notebook's pages together", error);
    });
  return gathering;
}

let gathering: Promise<void> = Promise.resolve();

async function gatherNow(app: App, path: string, id: string): Promise<void> {
  const to = pagesFolderFor(app, path, id);
  for (const from of foldersNamed(app, nameOf(id))) {
    const folder = from === to ? null : app.vault.getAbstractFileByPath(from);
    if (!(folder instanceof TFolder)) continue;
    for (const child of [...folder.children]) {
      const place = `${to}/${child.name}`;
      if (!(child instanceof TFile) || !classifyFolderEntry(child.name)) continue;
      if (!app.vault.getAbstractFileByPath(place)) await app.fileManager.renameFile(child, place);
    }
    if (folder.children.length === 0) await app.fileManager.trashFile(folder);
  }
}
