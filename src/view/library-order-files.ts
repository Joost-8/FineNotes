/**
 * Put in order on the vault's files: what there is to put in order, and the
 * steps of `recognition/put-in-order.ts` done one by one. Every rename and
 * move goes through Obsidian's own (`fileManager.renameFile`), as Home's do,
 * so links, stars, a notebook's pages and sync follow. Nothing is
 * overwritten, and nothing but an empty folder it made itself is taken away.
 */

import { type App, type TFile, TFolder, type ViewState, type WorkspaceLeaf } from "obsidian";
import { VIEW_TYPE_INK } from "../constants";
import { t } from "../i18n/translate";
import { SetPageTitle } from "../model/contents";
import { isSharedPagesId, notebookIdOfText } from "../model/device-pages";
import type { Page } from "../model/document";
import { baseName, isFolderNotebook, parentPath } from "../model/folder-notebook";
import { OWN_FOLDERS, inkFileSuffix, stripInkSuffix } from "../model/new-notebook";
import {
  type OrderLibrary,
  type OrderStep,
  type OrderTitle,
  orderKey,
} from "../recognition/put-in-order";
import { errorMessage } from "../util/errors";
import { movePagesFolder } from "./device-pages-files";
import { editClosedNotebook, notebookIsOpen } from "./notebook-transaction";

/** What is looked at: a few notebooks (by their file), or a folder with all below it ("" the vault). */
export type OrderScope = { notebooks: readonly string[] } | { folder: string };

export interface OrderItem {
  /** The notebook's own file. */
  file: string;
  /** Its path as the user thinks of it: `Folder/Name`. */
  path: string;
  /** The file lies loose in the folder, not in a folder of its own. */
  loose: boolean;
  edited: number;
}

export interface OrderFound {
  items: OrderItem[];
  /** How many more there are, edited longer ago. */
  more: number;
  library: OrderLibrary;
}

export interface OrderFilesHost {
  readonly app: App;
  /** Whether the file at this path is a notebook Home lists. */
  isNotebook(path: string): boolean;
  /** Folders that are not the user's, or that the AI may not see. */
  closedFolders(): readonly string[];
  /** When the notebook at this path was last changed. */
  edited(path: string): number;
  paperWidth(): number;
  /** A notebook and its own folder keep one name by themselves (a setting). */
  pairs(): boolean;
}

/** How long the folder of a renamed notebook may take to follow by itself, ms. */
const FOLLOW_MS = 2000;

const join = (folder: string, name: string): string => (folder === "" ? name : `${folder}/${name}`);
const within = (path: string, folder: string): boolean =>
  folder === "" || path === folder || path.startsWith(`${folder}/`);
/** The path's folders, the nearest first, without the vault itself. */
function* above(path: string): Generator<string> {
  for (let at = parentPath(path); at !== ""; at = parentPath(at)) yield at;
}
const titleOf = (file: string): string => stripInkSuffix(baseName(file));

/** Steps done on the files, with what their Undo needs. */
export interface OrderRun {
  /** Each notebook's file now, and whether it lies loose. */
  at: string[];
  readonly loose: readonly boolean[];
  /** The ids of the pages read, by notebook: a page can have moved since. */
  readonly ids: ReadonlyMap<number, readonly string[]>;
  /** Folders that could not be made: nothing goes in what stands there instead. */
  readonly refused: Set<string>;
}

export class OrderFiles {
  constructor(private readonly host: OrderFilesHost) {}

  /** The notebooks in `scope`, the `most` edited last, by path; and what a name can clash with. */
  find(scope: OrderScope, most: number): OrderFound {
    const { app } = this.host;
    const root = "folder" in scope ? scope.folder : "";
    const wanted = "notebooks" in scope ? new Set(scope.notebooks) : null;
    const files = app.vault.getFiles().map((file) => file.path);
    const notebooks = files.filter((path) => this.host.isNotebook(path));
    const held = new Map<string, number>();
    for (const path of notebooks)
      for (const at of above(path)) held.set(at, (held.get(at) ?? 0) + 1);
    /** The folders that are a notebook, and all in them. */
    const own = new Set(
      notebooks
        .filter((path) => isFolderNotebook(path) && held.get(parentPath(path)) === 1)
        .map(parentPath),
    );
    const inOwn = (path: string): boolean => {
      for (const at of above(path)) if (own.has(at)) return true;
      return false;
    };
    const shut = this.host.closedFolders();
    const plumbing = (path: string): boolean => {
      const name = baseName(path);
      if (name.startsWith(".") || isSharedPagesId(name)) return true;
      if (shut.some((folder) => orderKey(folder) === orderKey(path))) return true;
      // Where notebooks without a folder of their own keep their pages and pictures.
      return !held.has(path) && OWN_FOLDERS.some((sub) => orderKey(sub) === orderKey(name));
    };
    const closed: string[] = [];
    const closedFolders = new Set<string>();
    const folders = [root];
    const all = app.vault
      .getAllLoadedFiles()
      .filter((item): item is TFolder => item instanceof TFolder)
      .map((item) => item.path)
      .filter((path) => path !== "" && path !== "/")
      .sort();
    // Closed above the folder asked about counts as well.
    for (const path of all) {
      if (inOwn(path) || own.has(path)) continue;
      if (closedFolders.has(parentPath(path))) closedFolders.add(path);
      else if (plumbing(path)) {
        closedFolders.add(path);
        if (within(path, root)) closed.push(path);
      } else if (path !== root && within(path, root)) folders.push(path);
    }
    const items: OrderItem[] = [];
    const isBook = new Set(notebooks);
    for (const file of files) {
      const folder = parentPath(file);
      const book = isBook.has(file);
      if (!within(file, root) || (inOwn(file) && !book)) continue;
      const loose = !own.has(folder);
      if (closedFolders.has(loose ? folder : parentPath(folder))) continue;
      const path = loose ? (book ? join(folder, titleOf(file)) : file) : folder;
      if (book && (wanted?.has(file) ?? true))
        items.push({ file, path, loose, edited: this.host.edited(file) });
      else closed.push(path);
    }
    items.sort((a, b) => b.edited - a.edited);
    const rest = items.splice(most);
    closed.push(...rest.map((item) => item.path));
    items.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    return {
      items,
      more: rest.length,
      library: { folders: closedFolders.has(root) ? [] : folders, closed, within: root },
    };
  }

  /**
   * Puts the tabs that show these notebooks aside while they are changed,
   * which saves what is in them: an open notebook that saves its pages between
   * two renames leaves files at the place it just came from. What comes back
   * opens the tabs again, each where its notebook is by then.
   */
  async setAside(run: OrderRun, books: readonly number[]): Promise<() => Promise<void>> {
    const { workspace, vault } = this.host.app;
    const aside: { leaf: WorkspaceLeaf; book: number; was: ViewState }[] = [];
    for (const leaf of workspace.getLeavesOfType(VIEW_TYPE_INK)) {
      const was = leaf.getViewState();
      // By its state too: a tab not shown since the app started has no view yet.
      const file = (leaf.view as { file?: TFile | null }).file?.path ?? was.state?.file;
      const book = books.find((one) => run.at[one] === file);
      if (book !== undefined) aside.push({ leaf, book, was });
    }
    for (const { leaf } of aside) await leaf.setViewState({ type: "empty" });
    return async () => {
      for (const { leaf, book, was } of aside) {
        const file = run.at[book];
        if (vault.getFileByPath(file))
          await leaf.setViewState({ ...was, state: { ...was.state, file } });
      }
    };
  }

  /** Does one step; what went wrong, or null. A step that went wrong changed nothing. */
  async run(step: OrderStep, run: OrderRun): Promise<string | null> {
    try {
      switch (step.kind) {
        case "makeFolder":
          return await this.makeFolder(step.path, run);
        case "removeFolder":
          return await this.removeFolder(step.path);
        case "rename":
          return await this.changed(step.book, run, (file) =>
            run.loose[step.book]
              ? this.renameLoose(file, step.name)
              : this.renameWithFolder(file, step.name),
          );
        case "move":
          return await this.changed(step.book, run, (file) => this.move(file, step.folder, run));
        case "titles":
        case "untitle":
          return await this.setTitles(step.book, step.titles, step.kind === "untitle", run);
      }
    } catch (error) {
      return errorMessage(error);
    }
  }

  private has(path: string, but?: string): boolean {
    const { vault } = this.host.app;
    if (path !== but && vault.getAbstractFileByPath(path)) return true;
    // On most devices a name in another case is the same name.
    const folder = parentPath(path);
    const at = folder === "" ? vault.getRoot() : vault.getFolderByPath(folder);
    return (at?.children ?? []).some(
      (child) => child.path !== but && orderKey(child.path) === orderKey(path),
    );
  }

  private async rename(from: string, to: string): Promise<void> {
    const item = this.host.app.vault.getAbstractFileByPath(from);
    if (!item) throw new Error(t("notebooks.order.gone", { name: titleOf(from) }));
    if (this.has(to, from)) throw new Error(t("notebooks.home.existsThere", { name: titleOf(to) }));
    if (from !== to) await this.host.app.fileManager.renameFile(item, to);
  }

  private async makeFolder(path: string, run: OrderRun): Promise<string | null> {
    const { vault } = this.host.app;
    const parent = parentPath(path);
    if ((parent === "" || vault.getFolderByPath(parent)) && !this.has(path)) {
      try {
        await vault.createFolder(path);
        return null;
      } catch {
        // Said below, as for one that is in the way.
      }
    }
    run.refused.add(path);
    return t("notebooks.order.folderNotMade", { folder: path });
  }

  /** Only when it is empty: something put in it since keeps it. */
  private async removeFolder(path: string): Promise<string | null> {
    const folder = this.host.app.vault.getFolderByPath(path);
    if (folder && folder.children.length === 0) await this.host.app.fileManager.trashFile(folder);
    return null;
  }

  /** Runs `change` on the notebook's file as it was planned, and keeps where it is after. */
  private async changed(
    book: number,
    run: OrderRun,
    change: (file: string) => Promise<string>,
  ): Promise<string | null> {
    const file = run.at[book];
    const name = titleOf(file);
    if (!this.host.app.vault.getFileByPath(file)) return t("notebooks.order.gone", { name });
    // It moves alone, or with its own folder, as planned: never with a folder that is the user's.
    if (this.isLoose(file) !== run.loose[book]) return t("notebooks.order.notChanged", { name });
    run.at[book] = await change(file);
    return null;
  }

  private isLoose(file: string): boolean {
    if (!isFolderNotebook(file)) return true;
    const folder = `${parentPath(file)}/`;
    return this.host.app.vault
      .getFiles()
      .some(({ path }) => path !== file && path.startsWith(folder) && this.host.isNotebook(path));
  }

  private async renameLoose(file: string, name: string): Promise<string> {
    const to = join(parentPath(file), `${name}${inkFileSuffix(baseName(file)) ?? ""}`);
    await this.rename(file, to);
    return to;
  }

  /** The notebook first, as Home does; its folder follows by itself, or here. */
  private async renameWithFolder(file: string, name: string): Promise<string> {
    const { vault } = this.host.app;
    const folder = parentPath(file);
    const toFolder = join(parentPath(folder), name);
    if (this.has(toFolder, folder)) throw new Error(t("notebooks.home.existsThere", { name }));
    const between = await this.renameLoose(file, name);
    const to = `${toFolder}/${baseName(between)}`;
    const there = (): boolean => vault.getFileByPath(to) !== null;
    // Obsidian's own rename has ended before the folder's begins, a moment later.
    if (this.host.pairs() && orderKey(folder) !== orderKey(toFolder)) {
      for (const until = Date.now() + FOLLOW_MS; !there() && Date.now() < until;)
        await new Promise((resolve) => window.setTimeout(resolve, 25));
    }
    if (there()) return to;
    try {
      await this.rename(folder, toFolder);
    } catch (error) {
      if (there()) return to;
      // Half done is not done: the notebook gets the name of its folder back.
      await this.rename(between, file);
      throw error;
    }
    return to;
  }

  private async move(file: string, to: string, run: OrderRun): Promise<string> {
    if (run.refused.has(to) || (to !== "" && !this.host.app.vault.getFolderByPath(to)))
      throw new Error(t("notebooks.order.folderGone", { folder: to }));
    const loose = this.isLoose(file);
    const unit = loose ? file : parentPath(file);
    const target = join(to, baseName(unit));
    await this.rename(unit, target);
    if (!loose) return `${target}/${baseName(file)}`;
    await this.pagesFollow(file, target);
    return target;
  }

  /** The page files of a loose notebook go with it; waited for, as a later step may read them. */
  private async pagesFollow(from: string, to: string): Promise<void> {
    const { app } = this.host;
    const file = app.vault.getFileByPath(to);
    const id = file && notebookIdOfText(await app.vault.cachedRead(file));
    if (id) await movePagesFolder(app, from, to, id);
  }

  /** Titles for pages that have none; or taken off those that still have the one set. */
  private async setTitles(
    book: number,
    titles: readonly OrderTitle[],
    off: boolean,
    run: OrderRun,
  ): Promise<string | null> {
    const { app } = this.host;
    const file = app.vault.getFileByPath(run.at[book]);
    const name = titleOf(run.at[book]);
    if (!file) return t("notebooks.order.gone", { name });
    if (notebookIsOpen(app, file)) return t("notebooks.order.open", { name });
    const ids = run.ids.get(book) ?? [];
    const wanted = new Map<string, string>();
    for (const { page, title } of titles) {
      const id = ids[page - 1];
      if (id !== undefined && !wanted.has(id)) wanted.set(id, title);
    }
    const fits = (page: Page, title: string): boolean =>
      off ? page.title === title : page.title === undefined && (page.sections ?? []).length === 0;
    try {
      await editClosedNotebook(
        app,
        file,
        this.host.paperWidth(),
        (doc) => {
          for (const [id, title] of wanted) {
            const page = doc.pages.find((p) => p.id === id);
            if (page && fits(page, title)) new SetPageTitle(page, off ? null : title).apply(doc);
          }
        },
        new Set(wanted.keys()),
      );
      return null;
    } catch {
      return t("notebooks.order.notChanged", { name });
    }
  }
}
