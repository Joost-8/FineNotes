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

import { type App, Notice, type TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import { t } from "../i18n/translate";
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
    : sharedPagesId(asSpelled(app, normalizePath(root)), id);
}

/** The page files in the folder at `path`, by name. */
function pageFilesIn(app: App, path: string): Map<string, TFile> {
  const folder = app.vault.getAbstractFileByPath(path);
  const files = folder instanceof TFolder ? folder.children : [];
  return new Map(
    files
      .filter((file): file is TFile => file instanceof TFile && !!classifyFolderEntry(file.name))
      .map((file) => [file.name, file]),
  );
}

/** When a notebook's folder at `path` was last written; `null` when no device's `_meta` is in it. */
function lastWritten(app: App, path: string): number | null {
  const files = [...pageFilesIn(app, path).values()];
  if (!files.some((file) => classifyFolderEntry(file.name)?.kind === "meta")) return null;
  return Math.max(...files.map((file) => file.stat.mtime));
}

/**
 * The page folder of the notebook at `path` with `id` (`notebookIdOf`), there
 * or not yet. One in the folder for pages that is gone, or left empty, was
 * moved: it is then the folder of its name last written to, so an old backup
 * is not taken for it.
 */
export function pagesFolderFor(app: App, path: string, id: string): string {
  if (!isSharedPagesId(id)) return devicePagesFolderOf(path, id);
  if (lastWritten(app, id) !== null) return id;
  const found = foldersNamed(app, nameOf(id))
    .map((folder) => ({ folder, at: lastWritten(app, folder) }))
    .filter((one): one is { folder: string; at: number } => one.at !== null);
  return found.sort((a, b) => b.at - a.at)[0]?.folder ?? id;
}

/**
 * A second folder of a notebook's pages holding a file that the one read
 * (`folder`) lacks or has older: the folder was moved while another device
 * still wrote to the old place. Nothing is moved by itself, since only the
 * user knows which is a backup.
 */
export function pagesElsewhere(app: App, folder: string): string | undefined {
  if (!isSharedPagesId(folder)) return undefined;
  const here = pageFilesIn(app, folder);
  return foldersNamed(app, nameOf(folder)).find(
    (other) =>
      other !== folder &&
      [...pageFilesIn(app, other)].some(
        ([name, file]) => file.stat.mtime > (here.get(name)?.stat.mtime ?? -1),
      ),
  );
}

const told = new Set<string>();

/** Says once that a notebook's pages are in two folders ({@link pagesElsewhere}). */
export function tellOfSecondFolder(app: App, folder: string): void {
  const other = pagesElsewhere(app, folder);
  if (other === undefined || told.has(`${folder}\n${other}`)) return;
  told.add(`${folder}\n${other}`);
  new Notice(t("view.pagesInTwoFolders", { folder, other }), 15000);
}
