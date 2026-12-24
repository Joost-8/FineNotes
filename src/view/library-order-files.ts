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
import { baseName, isFolderNotebook, parentPath, sharesItsFolder } from "../model/folder-notebook";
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
  /** The notebook's own file: its path when it was found, and the file itself, wherever it goes. */
  file: string;
  at: TFile;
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
/** A notebook's name without its ending; an older one can be a plain `.md`. */
export function titleOf(file: string): string {
  const name = baseName(file);
  return inkFileSuffix(name) ? stripInkSuffix(name) : name.replace(/\.md$/i, "");
}

/** Steps done on the files, with what their Undo needs. */
export interface OrderRun {
  /** Each notebook's file, where these steps left it last, and whether it lies loose. */
  readonly files: readonly TFile[];
  readonly at: string[];
  readonly loose: readonly boolean[];
  /** The ids of the pages read, by notebook: a page can have moved since. */
  readonly ids: ReadonlyMap<number, readonly string[]>;
  /** Folders that could not be made: nothing goes in what stands there instead. */
  readonly refused: Set<string>;
}

/** Why a step was not done; `over`: trying again would not help. */
export interface OrderFailure {
  why: string;
  over: boolean;
}

class Over extends Error {}

export class OrderFiles {
  constructor(private readonly host: OrderFilesHost) {}

  /** The notebooks in `scope`, the `most` edited last, by path; and what a name can clash with. */
  find(scope: OrderScope, most: number): OrderFound {
    const { app } = this.host;
    const root = "folder" in scope ? scope.folder : "";
    const wanted = "notebooks" in scope ? new Set(scope.notebooks) : null;
    const found = new Map(app.vault.getFiles().map((file) => [file.path, file]));
    const files = [...found.keys()];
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
    // Also those that are not there yet: nothing may be made in their place.
    const closed = shut.filter((path) => path !== "" && within(path, root));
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
        if (within(path, root) && !closed.includes(path)) closed.push(path);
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
        items.push({ file, at: found.get(file)!, path, loose, edited: this.host.edited(file) });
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
   * Puts the tabs that show these notebooks aside while they are changed: an
   * open notebook that saves its pages between two renames leaves files at the
   * place it just came from. One that cannot save all it holds is not touched
   * (`busy`): what is only in its view goes by its path. `reopen` shows the
   * notebooks again, each where it is by then, in the tabs still empty.
   */
  async setAside(
    run: OrderRun,
    books: readonly number[],
  ): Promise<{ busy: ReadonlySet<number>; reopen: () => Promise<void> }> {
    const { workspace, vault } = this.host.app;
    const tabs: { leaf: WorkspaceLeaf; book: number; was: ViewState }[] = [];
    for (const leaf of workspace.getLeavesOfType(VIEW_TYPE_INK)) {
      const was = leaf.getViewState();
      // By its state too: a tab not shown since the app started has no view yet.
      const file = (leaf.view as { file?: TFile | null }).file?.path ?? was.state?.file;
      const book = books.find((one) => run.files[one].path === file);
      if (book !== undefined) tabs.push({ leaf, book, was });
    }
    const busy = new Set<number>();
    const aside: typeof tabs = [];
    for (const tab of tabs) {
      if (busy.has(tab.book)) continue;
      const { leaf } = tab;
      const view = leaf.view as { allSaved?: () => Promise<boolean> };
      try {
        if (view.allSaved && !(await view.allSaved())) {
          busy.add(tab.book);
          continue;
        }
        aside.push(tab);
        await leaf.setViewState({ type: "empty" });
      } catch (error) {
        console.error("FineNotes: could not put a notebook's tab aside", error);
        busy.add(tab.book);
      }
    }
    const reopen = async (): Promise<void> => {
      for (const { leaf, book, was } of aside) {
        const file = run.files[book];
        // Closed meanwhile, or the user opened something else in it.
        if (!workspace.getLeavesOfType("empty").includes(leaf)) continue;
        if (vault.getFileByPath(file.path) !== file) continue;
        try {
          const state = { ...was.state, file: file.path };
          await leaf.setViewState({ ...was, active: false, state });
        } catch (error) {
          console.error("FineNotes: could not show a notebook again", error);
        }
      }
    };
    return { busy, reopen };
  }

  /** Does one step; what went wrong, or null. A step that went wrong changed nothing. */
  async run(step: OrderStep, run: OrderRun): Promise<OrderFailure | null> {
    const again = (why: string | null): OrderFailure | null =>
      why === null ? null : { why, over: false };
    try {
      switch (step.kind) {
        case "makeFolder":
          return again(await this.makeFolder(step.path, run));
        case "removeFolder":
          await this.removeFolder(step.path);
          break;
        case "rename":
          await this.change(
            step.book,
            run,
            (file) =>
              run.loose[step.book]
                ? this.renameLoose(file, step.name)
                : this.renameWithFolder(file, step.name),
            (path) =>
              titleOf(path) === step.name &&
              (run.loose[step.book] || baseName(parentPath(path)) === step.name),
          );
          break;
        case "move":
          await this.change(
            step.book,
            run,
            (file) => this.move(file, step.folder, run),
            (path) => parentPath(run.loose[step.book] ? path : parentPath(path)) === step.folder,
          );
          break;
        case "titles":
        case "untitle":
          await this.setTitles(step.book, step.titles, step.kind === "untitle", run);
      }
      return null;
    } catch (error) {
      return { why: errorMessage(error), over: error instanceof Over };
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
  private async removeFolder(path: string): Promise<void> {
    const folder = this.host.app.vault.getFolderByPath(path);
    if (folder && folder.children.length === 0) await this.host.app.fileManager.trashFile(folder);
  }

  /** The notebook's file, as long as it is there: another one at its path is not it. */
  private fileOf(book: number, run: OrderRun): TFile {
    const file = run.files[book];
    if (this.host.app.vault.getFileByPath(file.path) !== file)
      throw new Over(t("notebooks.order.gone", { name: titleOf(run.at[book]) }));
    return file;
  }

  /** Runs `change` on the notebook where it was left, and keeps where it is after. */
  private async change(
    book: number,
    run: OrderRun,
    change: (path: string) => Promise<void>,
    done: (path: string) => boolean,
  ): Promise<void> {
    const file = this.fileOf(book, run);
    const { path } = file;
    const name = titleOf(path);
    // The user gave it another name or place since: that one stays.
    if (path !== run.at[book]) throw new Over(t("notebooks.order.changedSince", { name }));
    // It moves alone, or with its own folder, as planned: never with a folder that is the user's.
    if (this.isLoose(path) !== run.loose[book])
      throw new Error(t("notebooks.order.notChanged", { name }));
    try {
      await change(path);
    } catch (error) {
      // What went wrong came after it had moved (a link that was not updated).
      if (file.path === path || !done(file.path)) throw error;
      console.error("FineNotes: a notebook was moved, but not all after it was done", error);
    } finally {
      run.at[book] = file.path;
    }
  }

  private isLoose(file: string): boolean {
    if (!isFolderNotebook(file)) return true;
    const files = this.host.app.vault.getFiles().map(({ path }) => path);
    return sharesItsFolder(
      file,
      files.filter((path) => this.host.isNotebook(path)),
    );
  }

  private async renameLoose(file: string, name: string): Promise<void> {
    await this.rename(file, this.renamed(file, name));
  }

  private renamed(file: string, name: string): string {
    return join(parentPath(file), `${name}${inkFileSuffix(baseName(file)) ?? ".md"}`);
  }

  /** The notebook first, as Home does; its folder follows by itself, or here. */
  private async renameWithFolder(file: string, name: string): Promise<void> {
    const { vault } = this.host.app;
    const folder = parentPath(file);
    const toFolder = join(parentPath(folder), name);
    if (this.has(toFolder, folder)) throw new Error(t("notebooks.home.existsThere", { name }));
    const between = this.renamed(file, name);
    await this.rename(file, between);
    const to = `${toFolder}/${baseName(between)}`;
    const there = (): boolean => vault.getFileByPath(to) !== null;
    // Obsidian's own rename has ended before the folder's begins, a moment later.
    if (this.host.pairs() && orderKey(folder) !== orderKey(toFolder)) {
      for (const until = Date.now() + FOLLOW_MS; !there() && Date.now() < until;)
        await new Promise((resolve) => window.setTimeout(resolve, 25));
    }
    if (there()) return;
    try {
      await this.rename(folder, toFolder);
    } catch (error) {
      if (there()) return;
      // Half done is not done: the notebook gets the name of its folder back.
      await this.rename(between, file);
      throw error;
    }
  }

  private async move(file: string, to: string, run: OrderRun): Promise<void> {
    if (run.refused.has(to) || (to !== "" && !this.host.app.vault.getFolderByPath(to)))
      throw new Error(t("notebooks.order.folderGone", { folder: to }));
    const loose = this.isLoose(file);
    const unit = loose ? file : parentPath(file);
    const target = join(to, baseName(unit));
    await this.rename(unit, target);
    if (loose) await this.pagesFollow(file, target);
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
  ): Promise<void> {
    const { app } = this.host;
    const file = this.fileOf(book, run);
    const name = titleOf(file.path);
    if (notebookIsOpen(app, file)) throw new Error(t("notebooks.order.open", { name }));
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
    } catch {
      throw new Error(t("notebooks.order.notChanged", { name }));
    }
  }
}
