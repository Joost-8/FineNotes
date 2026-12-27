/**
 * A notebook Ask AI made, as it stands: what is compared before Ask AI works
 * in it again or puts it in the trash. All of it but where it was last left
 * (its view): the pages, recordings, PDFs beside the notes and settings, the
 * note's own text, and every file that would go to the trash with it.
 */

import { type App, TFile, TFolder } from "obsidian";
import { classifyFolderEntry } from "../model/device-pages";
import type { InkDocument } from "../model/document";
import { isDeckFile } from "../model/flashcard-files";
import { parentPath } from "../model/folder-notebook";
import { trashPlan } from "../model/library-files";
import { parseInkFile } from "../model/serialize";
import { syncLinkIndex } from "../recognition/page-transcripts";
import { syncTaskIndex } from "../recognition/task-index";
import { devicePagesFolderFor } from "./device-pages-files";
import { LibraryActions } from "./library-actions";
import { readClosedNotebook } from "./notebook-transaction";

/** Everything that goes with the notebook `file`: its folder's content, its page files, its cards. */
export function filesOfNotebook(
  app: App,
  file: TFile,
  isNotebook: (path: string) => boolean,
): { files: TFile[]; folders: TFolder[] } {
  const { vault } = app;
  const all = vault.getFiles().map(({ path }) => path);
  const unit = new LibraryActions(app, isNotebook).unit(file.path);
  const files = new Map<string, TFile>([[file.path, file]]);
  const folders = new Map<string, TFolder>();
  const take = (path: string): void => {
    const item = vault.getAbstractFileByPath(path);
    if (item instanceof TFile) files.set(path, item);
    else if (item instanceof TFolder) {
      folders.set(path, item);
      for (const child of item.children) take(child.path);
    }
  };
  if (unit !== file.path) take(unit);
  // By name alone: a note of the user's own with a card file's name is one to notice, too.
  const decks = all.filter(isDeckFile);
  const plan = trashPlan([{ path: file.path, folder: false }], all, isNotebook, decks);
  for (const path of plan.trash) {
    take(path);
  }
  const pages = devicePagesFolderFor(app, file);
  if (pages) take(pages.path);
  return { files: [...files.values()], folders: [...folders.values()] };
}

/** The document without where it, and each PDF beside it, was last left. */
function contentOf(doc: InkDocument): string {
  const { view: _view, beside, ...rest } = doc;
  return JSON.stringify({
    ...rest,
    ...(beside ? { beside: beside.map(({ view: _left, ...pdf }) => pdf) } : {}),
  });
}

/** The note around the notebook, but the lists of links and tasks its view writes from the pages. */
function noteOf(raw: string, paperWidth: number): string {
  const { body } = parseInkFile(raw, paperWidth);
  return syncTaskIndex(syncLinkIndex(body, []), []).trim();
}

/** The notebook as text, to compare with later; throws when any of it cannot be read whole. */
export async function madeNotebookState(
  app: App,
  file: TFile,
  isNotebook: (path: string) => boolean,
  paperWidth: number,
): Promise<string> {
  const doc = await readClosedNotebook(app, file, paperWidth);
  const note = noteOf(await app.vault.read(file), paperWidth);
  const pages = devicePagesFolderFor(app, file)?.path;
  // A page file is in `doc`; opening the notebook alone may write one, and its folder.
  const isPageFile = (path: string): boolean =>
    pages !== undefined &&
    parentPath(path) === pages &&
    ["meta", "page"].includes(
      classifyFolderEntry(path.slice(path.lastIndexOf("/") + 1))?.kind ?? "",
    );
  const { files, folders } = filesOfNotebook(app, file, isNotebook);
  const listed = [
    ...files
      .filter(({ path }) => path !== file.path && !isPageFile(path))
      .map(({ path, stat }) => `${path} ${stat.size} ${stat.mtime}`),
    ...folders
      .filter(({ path }) => pages === undefined || (path !== pages && path !== parentPath(pages)))
      .map(({ path }) => `${path}/`),
  ].sort();
  return JSON.stringify([contentOf(doc), note, listed]);
}
