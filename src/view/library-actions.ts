/**
 * The library's Move, Duplicate and Delete, done on the vault. Each acts on
 * a notebook's own folder when it has one (model/library-files.ts), so a
 * notebook never leaves its pictures, recordings and transcripts behind.
 */

import { type App, Notice, type TFile, TFolder } from "obsidian";
import {
  classifyFolderEntry,
  isDevicePagesPayload,
  isSharedPagesId,
  notebookIdOf,
  notebookIdOfText,
} from "../model/device-pages";
import { devicePagesNotebookText } from "../model/device-pages-writer";
import { parseInkFile } from "../model/serialize";
import { pagesFolderFor, pagesIdFor } from "./pages-place";
import { readDevicePagesFolder } from "./device-pages-files";
import { t } from "../i18n/translate";
import { parentPath } from "../model/folder-notebook";
import { withoutCompanionKeys } from "../model/companion-pdf";
import {
  type Picked,
  duplicatePlan,
  notebookUnit,
  trashPlan,
  trashQuestion,
} from "../model/library-files";
import { readCardFiles } from "./card-files";
import { ConfirmModal } from "../ui/confirm-modal";

/** Asks before a Delete; the dialog unless a test gives its own answer. */
export type AskToTrash = (question: { title: string; message: string }) => Promise<boolean>;

export class LibraryActions {
  constructor(
    private readonly app: App,
    /** Whether the file at a vault path is a notebook. */
    private readonly isNotebook: (path: string) => boolean,
    private readonly ask: AskToTrash = (question) =>
      ConfirmModal.confirm(app, { ...question, cta: t("common.delete"), warning: true }),
  ) {}

  private files(): string[] {
    return this.app.vault.getFiles().map((file) => file.path);
  }

  /** What a library item is on disk: a notebook's own folder, or the item itself. */
  unit(path: string): string {
    return this.isNotebook(path) ? notebookUnit(path, this.files(), this.isNotebook) : path;
  }

  /** Whether `unit` (see `unit`) may go into `dir`: not where it is, and not into itself. */
  static canMove(unit: string, dir: string): boolean {
    return parentPath(unit) !== dir && dir !== unit && !dir.startsWith(`${unit}/`);
  }

  /** The notebook or folder at `path` into `dir` ("" the root); a notice says why not. Whether it moved. */
  async move(path: string, dir: string): Promise<boolean> {
    const unit = this.unit(path);
    const item = this.app.vault.getAbstractFileByPath(unit);
    if (!item || parentPath(unit) === dir) return false;
    if (!LibraryActions.canMove(unit, dir)) {
      new Notice(t("notebooks.home.intoItself"));
      return false;
    }
    const target = dir === "" ? item.name : `${dir}/${item.name}`;
    if (this.app.vault.getAbstractFileByPath(target)) {
      new Notice(t("notebooks.home.existsThere", { name: item.name }));
      return false;
    }
    await this.app.fileManager.renameFile(item, target);
    return true;
  }

  /** A copy of the notebook at `path` beside it, in an own folder of its own if it has one. Its path. */
  async duplicate(path: string): Promise<string | null> {
    const file = this.app.vault.getFileByPath(path);
    if (!file) return null;
    const { vault } = this.app;
    const plan = duplicatePlan(
      path,
      this.unit(path),
      (p) => vault.getAbstractFileByPath(p) !== null,
    );
    // Kept as one file per page per device (#274): the copy is a notebook of its own,
    // with an id of its own, made of every device's pages as they are now.
    const forked = await this.forkDevicePages(file, plan.note);
    if (forked === undefined) {
      new Notice(t("notebooks.handwrite.errSyncing"));
      return null;
    }
    for (const folder of plan.folders) {
      if (!vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
    }
    // A copy keeps no companion PDF: the original's stays the original's.
    const text = forked ?? (await vault.read(file));
    const copy = withoutCompanionKeys(text);
    if (forked !== null || copy !== text) await vault.create(plan.note, copy);
    else await vault.copy(file, plan.note);
    return plan.note;
  }

  /**
   * A copy's file text for a notebook kept as page files, `null` for any other
   * notebook, `undefined` while a part of it is not there: a copy would lack it.
   */
  private async forkDevicePages(file: TFile, to: string): Promise<string | null | undefined> {
    const { body, payload } = parseInkFile(await this.app.vault.read(file));
    const id =
      payload !== undefined && isDevicePagesPayload(payload) ? notebookIdOf(payload) : null;
    if (id === null || payload === undefined) return null;
    const doc = await readDevicePagesFolder(
      this.app,
      payload,
      pagesFolderFor(this.app, file.path, id),
      undefined,
      undefined,
      true,
    );
    return doc ? devicePagesNotebookText(body, doc, pagesIdFor(this.app, to)) : undefined;
  }

  /**
   * The pages of `going` in the vault's folder for pages (#524), but those
   * that a copy made by hand, left here, also reads.
   */
  private async sharedPagesOf(going: readonly string[]): Promise<string[]> {
    const { vault } = this.app;
    const idOf = async (path: string): Promise<string | null> => {
      const file = vault.getFileByPath(path);
      const id = file && notebookIdOfText(await vault.cachedRead(file));
      return id && isSharedPagesId(id) ? id : null;
    };
    const ids = new Set((await Promise.all(going.map(idOf))).filter((id) => id !== null));
    if (ids.size === 0) return [];
    const gone = new Set(going);
    const left = this.files().filter((path) => this.isNotebook(path) && !gone.has(path));
    for (const path of left) {
      const id = await idOf(path);
      if (id) ids.delete(id);
    }
    // Only the page files, and the folder with them when it holds nothing else.
    return [...ids].flatMap((id) => {
      const folder = vault.getAbstractFileByPath(pagesFolderFor(this.app, "", id));
      if (!(folder instanceof TFolder)) return [];
      const paths = folder.children.map((child) => child.path);
      const pages = folder.children.filter((child) => classifyFolderEntry(child.name));
      return pages.length === paths.length ? [folder.path] : pages.map((child) => child.path);
    });
  }

  /**
   * Ask once, naming what goes and what stays, then put it in the trash.
   * `keep`: a card file that stays whatever goes. Whether anything went.
   */
  async trash(picked: readonly Picked[], keep?: string): Promise<boolean> {
    const files = this.files();
    const decks = [...(await readCardFiles(this.app, this.isNotebook))].flatMap(([path, text]) =>
      text === null || path === keep ? [] : [path],
    );
    const first = trashPlan(picked, files, this.isNotebook, decks);
    if (first.trash.length === 0) return false;
    // Pages in the folder for pages go with their notebook: not among what "stays".
    const pages = await this.sharedPagesOf(first.notebooks);
    const others = files.filter(
      (path) => !pages.includes(parentPath(path)) && !pages.includes(path),
    );
    const plan = pages.length > 0 ? trashPlan(picked, others, this.isNotebook, decks) : first;
    if (!(await this.ask(trashQuestion(plan)))) return false;
    for (const path of [...pages, ...plan.trash]) {
      const item = this.app.vault.getAbstractFileByPath(path);
      if (item) await this.app.fileManager.trashFile(item);
    }
    return true;
  }
}
