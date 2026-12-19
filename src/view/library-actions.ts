/**
 * The library's Move, Duplicate and Delete, done on the vault. Each acts on
 * a notebook's own folder when it has one (model/library-files.ts), so a
 * notebook never leaves its pictures, recordings and transcripts behind.
 */

import { type App, Notice, type TFile } from "obsidian";
import {
  isDevicePagesPayload,
  isSharedPagesId,
  notebookIdOf,
  notebookIdOfText,
} from "../model/device-pages";
import { devicePagesNotebookText } from "../model/device-pages-writer";
import { parseInkFile } from "../model/serialize";
import { pagesFolderFor, pagesIdFor } from "./pages-place";
import { pagesIdInUse, readDevicePagesFolder } from "./device-pages-files";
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
    for (const folder of plan.folders) {
      if (!vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
    }
    // Kept as one file per page per device (#274): the copy is a notebook of its own,
    // with an id of its own, made of every device's pages as they are now.
    const forked = await this.forkDevicePages(file, plan.note);
    // A copy keeps no companion PDF: the original's stays the original's.
    const text = forked ?? (await vault.read(file));
    const copy = withoutCompanionKeys(text);
    if (forked !== null || copy !== text) await vault.create(plan.note, copy);
    else await vault.copy(file, plan.note);
    return plan.note;
  }

  /** A copy's file text for a notebook kept as page files, or `null` for any other notebook. */
  private async forkDevicePages(file: TFile, to: string): Promise<string | null> {
    const { body, payload } = parseInkFile(await this.app.vault.read(file));
    const id =
      payload !== undefined && isDevicePagesPayload(payload) ? notebookIdOf(payload) : null;
    if (id === null || payload === undefined) return null;
    const doc = await readDevicePagesFolder(
      this.app,
      payload,
      pagesFolderFor(this.app, file.path, id),
    );
    return doc ? devicePagesNotebookText(body, doc, pagesIdFor(to)) : null;
  }

  /** The page folders of `going` in the vault's folder for pages (#524) no other notebook uses. */
  private async sharedPagesOf(going: readonly string[]): Promise<string[]> {
    const gone = new Set(going);
    const folders = new Set<string>();
    for (const path of going) {
      const file = this.app.vault.getFileByPath(path);
      const id = file && notebookIdOfText(await this.app.vault.cachedRead(file));
      if (!id || !isSharedPagesId(id) || pagesIdInUse(this.app, id, gone)) continue;
      folders.add(pagesFolderFor(this.app, path, id));
    }
    return [...folders];
  }

  /** Ask once, naming what goes and what stays, then put it in the trash. Whether anything went. */
  async trash(picked: readonly Picked[]): Promise<boolean> {
    const plan = trashPlan(picked, this.files(), this.isNotebook);
    if (plan.trash.length === 0) return false;
    if (!(await this.ask(trashQuestion(plan)))) return false;
    const pages = await this.sharedPagesOf(plan.notebooks);
    for (const path of [...plan.trash, ...pages]) {
      const item = this.app.vault.getAbstractFileByPath(path);
      if (item) await this.app.fileManager.trashFile(item);
    }
    return true;
  }
}
