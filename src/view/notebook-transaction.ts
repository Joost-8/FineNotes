import { type App, TFile, normalizePath } from "obsidian";
import { VIEW_TYPE_INK } from "../constants";
import { t } from "../i18n/translate";
import type { InkDocument } from "../model/document";
import { idsIn, type DotClock } from "../model/dot-ids";
import { devicePagesFolderOf, isDevicePagesPayload, notebookIdOf } from "../model/device-pages";
import { buildInkFile, parseInkFile } from "../model/serialize";
import { rememberNotebookId } from "./device-pages-files";
import { DevicePagesSession, deviceIdOf } from "./device-pages-session";

const activeLocks = new Map<string, Promise<unknown>>();

function parentOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

async function ensureFolderRecursive(app: App, path: string): Promise<void> {
  if (!path || app.vault.getAbstractFileByPath(path)) return;
  await ensureFolderRecursive(app, parentOf(path));
  try {
    await app.vault.createFolder(path);
  } catch (error) {
    if (!app.vault.getAbstractFileByPath(path)) throw error;
  }
}

export function notebookIsOpen(app: App, file: TFile): boolean {
  return app.workspace
    .getLeavesOfType(VIEW_TYPE_INK)
    .some((leaf) => (leaf.view as { file?: TFile | null })?.file?.path === file.path);
}

/**
 * Reads a closed notebook whether it uses the single-file format or the
 * per-device page-files layout (`DevicePages`).
 */
export async function readClosedNotebook(
  app: App,
  file: TFile,
  paperWidth: number,
  /** The page to be edited: refused while its file has not arrived from another device (#450). */
  editing?: string,
): Promise<InkDocument> {
  const raw = await app.vault.read(file);
  const parsed = parseInkFile(raw, paperWidth);
  if (parsed.doc) return parsed.doc;
  if (parsed.payload && isDevicePagesPayload(parsed.payload)) {
    const id = notebookIdOf(parsed.payload);
    rememberNotebookId(file.path, id);
    if (id) {
      const folder = devicePagesFolderOf(file.path, id);
      const session = new DevicePagesSession(
        app,
        file.path,
        parsed.payload,
        folder,
        deviceIdOf(app),
      );
      const texts = await session.readFiles();
      const load = session.load(texts, paperWidth);
      if (load.hold.locked || (editing !== undefined && load.hold.arriving.includes(editing))) {
        throw new Error(t("notebooks.handwrite.errSyncing"));
      }
      session.clock.raise(idsIn(load.doc));
      return load.doc;
    }
  }
  throw new Error(t("notebooks.handwrite.errUnreadable"));
}

/**
 * Serialized read-modify-write transaction for a closed backing notebook.
 * Supports both classic single-file notebooks and `DevicePages` notebooks, and
 * prevents concurrent inline sessions or commands from clobbering each other.
 * An inline editor supplies its clock so element IDs and change stamps share
 * one counter across saves, including while a vault write is in flight.
 */
export async function editClosedNotebook<T>(
  app: App,
  file: TFile,
  paperWidth: number,
  mutate: (doc: InkDocument) => T | Promise<T>,
  changedPageIds?: ReadonlySet<string> | null,
  clock: DotClock | null = null,
): Promise<T> {
  const key = file.path;
  const prev = activeLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  activeLocks.set(
    key,
    prev.then(() => next),
  );

  await prev;
  try {
    if (notebookIsOpen(app, file)) {
      throw new Error(t("notebooks.handwrite.errCloseBeforeWrite"));
    }
    const raw = await app.vault.read(file);
    const parsed = parseInkFile(raw, paperWidth);

    if (parsed.doc) {
      const result = await mutate(parsed.doc);
      if (notebookIsOpen(app, file)) {
        throw new Error(t("notebooks.handwrite.errOpenedWhileSaving"));
      }
      const updated = buildInkFile(parsed.body, parsed.doc);
      await app.vault.modify(file, updated);
      return result;
    }

    if (parsed.payload && isDevicePagesPayload(parsed.payload)) {
      const id = notebookIdOf(parsed.payload);
      rememberNotebookId(file.path, id);
      if (!id) throw new Error(t("notebooks.handwrite.errUnreadable"));
      const folder = devicePagesFolderOf(file.path, id);
      const session = new DevicePagesSession(
        app,
        file.path,
        parsed.payload,
        folder,
        clock?.device ?? deviceIdOf(app),
        null,
        clock,
      );
      const texts = await session.readFiles();
      const load = session.load(texts, paperWidth);
      // A page still arriving is not edited here: its fields (an inline sketch's
      // height) would be set from this device's ink alone (#450).
      const arriving = [...(changedPageIds ?? [])].some((id) => load.hold.arriving.includes(id));
      if (load.hold.locked || !session.writer || arriving) {
        throw new Error(t("notebooks.handwrite.errSyncing"));
      }
      const result = await mutate(load.doc);
      if (notebookIsOpen(app, file)) {
        throw new Error(t("notebooks.handwrite.errOpenedWhileSaving"));
      }
      const writes = session.writer.save(load.doc, changedPageIds ?? null);
      if (writes.length > 0) {
        await ensureFolderRecursive(app, folder);
        for (const { name, text } of writes) {
          const path = normalizePath(`${folder}/${name}`);
          const existing = app.vault.getAbstractFileByPath(path);
          if (existing instanceof TFile) await app.vault.modify(existing, text);
          else await app.vault.create(path, text);
        }
      }
      return result;
    }

    throw new Error(t("notebooks.handwrite.errUnreadable"));
  } finally {
    release();
    if (activeLocks.get(key) === next) activeLocks.delete(key);
  }
}
