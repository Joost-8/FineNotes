/** A notebook and the folder of its own keep one name (`model/folder-notebook.ts`), on the vault. */

import { type App, Notice, type TAbstractFile, TFile, TFolder } from "obsidian";
import { PRACTICE_FILE_SUFFIX } from "../constants";
import { t } from "../i18n/translate";
import { followPairRename, sharesItsFolder } from "../model/folder-notebook";
import { errorMessage } from "../util/errors";

/** After `file` was renamed from `oldPath`: what else is renamed, a moment later. */
export function keepNotebookPaired(
  app: App,
  file: TAbstractFile,
  oldPath: string,
  isInkFile: (file: TFile) => boolean,
): void {
  const folder = file instanceof TFolder ? file : file.parent;
  if (!folder) return;
  const entries = folder.children.map((child) => ({
    name: child.name,
    folder: child instanceof TFolder,
  }));
  const pair = followPairRename(oldPath, file.path, file instanceof TFolder, entries);
  if (!pair) return;
  // A folder with more notebooks in it is the user's: it keeps its name.
  const books = app.vault.getMarkdownFiles().filter(isInkFile);
  const paths = books.map((one) => one.path).filter((one) => !one.endsWith(PRACTICE_FILE_SUFFIX));
  if (file instanceof TFile && sharesItsFolder(file.path, paths)) return;
  window.setTimeout(() => {
    const from = app.vault.getAbstractFileByPath(pair.from);
    if (!from || app.vault.getAbstractFileByPath(pair.to)) return;
    app.fileManager.renameFile(from, pair.to).catch((error: unknown) => {
      new Notice(
        t("notebooks.notice.renameFailed", { path: pair.from, reason: errorMessage(error) }),
        8000,
      );
    });
  }, 0);
}
