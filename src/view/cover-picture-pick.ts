/**
 * Choosing a picture for a notebook's cover (`model/cover-picture.ts`), with
 * the image menu every notebook already has (Photos, Take photo, From vault),
 * and keeping it: a picture from the device is saved into the vault as an
 * attachment of the notebook, as a placed picture is (downscaled the same
 * way, in the notebook's own Images folder or where the vault's attachment
 * setting says); a picture already in the vault is used where it is.
 *
 * The New notebook dialog chooses before the notebook exists, so a choice is
 * held as it came ({@link CoverPictureChoice}) and saved once the notebook's
 * path is known ({@link saveCoverPicture}); Change cover saves at once.
 */

import { type App, Notice } from "obsidian";
import { BUILT_IN_IMAGE_ENTRIES, ImageMenuPopover } from "./image-menu";
import { measureImage, prepareImageBytes, saveImageAttachment } from "./image-import";
import { t } from "../i18n/translate";
import { errorMessage } from "../util/errors";
import { type InkDocument, isCoverRuling } from "../model/document";
import { type PictureSize, placeCoverPicture } from "../model/cover-image";

/** A picture chosen for a cover: bytes from the device, or a file already in the vault. */
export type CoverPictureChoice =
  | { kind: "bytes"; bytes: ArrayBuffer; mime: string; name: string }
  | { kind: "vault"; path: string };

/**
 * The image menu, titled for a cover, hung from `anchor`; `done` once a
 * picture is chosen. Call inside the tap: Photos opens a file picker.
 * Only the built-in entries of the device: a scan or a generated picture is
 * not a cover, and a picture from a link goes on a page (FineNotes#573).
 */
export function chooseCoverPicture(
  app: App,
  anchor: HTMLElement,
  host: HTMLElement,
  done: (choice: CoverPictureChoice) => void,
): ImageMenuPopover {
  const entries = BUILT_IN_IMAGE_ENTRIES.filter(
    (entry) => entry.id !== "link" && (entry.isAvailable?.() ?? true),
  );
  const menu = new ImageMenuPopover(
    anchor,
    entries,
    {
      app,
      notePath: "",
      host,
      insertBytes: (bytes, mime, name) => {
        done({ kind: "bytes", bytes, mime, name });
        return Promise.resolve(null);
      },
      // Several photos chosen at once: the first is the cover.
      insertManyBytes: ([first]) => {
        if (first) done({ kind: "bytes", bytes: first.bytes, mime: first.mime, name: first.name });
        return Promise.resolve();
      },
      insertVaultFile: (path) => {
        done({ kind: "vault", path });
        return Promise.resolve(null);
      },
    },
    t("notebooks.cover.picture"),
  );
  // Over the New notebook dialog too, which sits above every popover.
  menu.el.addClass("goodobsidian-imagemenu-cover");
  return menu;
}

/** A URL to show `choice` in an `<img>`, and how to let it go; `null` if it cannot be shown. */
export function coverPicturePreview(
  app: App,
  choice: CoverPictureChoice,
): { url: string; release: () => void } | null {
  if (choice.kind === "bytes") {
    const url = URL.createObjectURL(new Blob([choice.bytes], { type: choice.mime }));
    return { url, release: () => URL.revokeObjectURL(url) };
  }
  return vaultPictureUrl(app, choice.path);
}

/** A URL to show the vault picture at `path`, or `null` when it is not there. */
export function vaultPictureUrl(
  app: App,
  path: string,
): { url: string; release: () => void } | null {
  const file = app.vault.getFileByPath(path);
  return file ? { url: app.vault.getResourcePath(file), release: () => undefined } : null;
}

/** A cover picture kept in the vault, and its size when it could be read. */
export interface SavedCoverPicture {
  path: string;
  size: PictureSize | null;
}

/**
 * `choice` kept for the notebook at `notePath`: a device picture saved as
 * its attachment (in `folder` when the notebook has its own Images folder),
 * a vault picture as it is; with the picture's size, which gives the cover
 * page its shape. `null` when it could not be saved; the user has been told.
 */
export async function saveCoverPicture(
  app: App,
  choice: CoverPictureChoice,
  notePath: string,
  folder?: string,
): Promise<SavedCoverPicture | null> {
  if (choice.kind === "vault") {
    return { path: choice.path, size: await vaultPictureSize(app, choice.path) };
  }
  try {
    const prepared = await prepareImageBytes(choice.bytes, choice.mime);
    const file = await saveImageAttachment(app, prepared, choice.name, notePath, folder);
    return { path: file.path, size: { width: prepared.width, height: prepared.height } };
  } catch (error) {
    new Notice(t("view.image.addFailed", { message: errorMessage(error) }), 8000);
    return null;
  }
}

/** The size of the vault picture at `path`; `null` when it cannot be read (the cover keeps its shape). */
async function vaultPictureSize(app: App, path: string): Promise<PictureSize | null> {
  try {
    const file = app.vault.getFileByPath(path);
    return file ? await measureImage(await app.vault.readBinary(file), "") : null;
  } catch {
    return null;
  }
}

/**
 * A new notebook's cover (its first page) given the picture `choice`, saved
 * for the notebook at `notePath`: the page takes the picture's shape and the
 * picture fills it, locked, as Home's New › Add image makes a page. The
 * picture's vault path, or `null` when the cover is as it was (no cover
 * page, or the picture could not be saved; the user has been told).
 */
export async function applyCoverPicture(
  app: App,
  doc: InkDocument,
  choice: CoverPictureChoice,
  notePath: string,
  folder?: string,
): Promise<string | null> {
  const cover = doc.pages[0];
  const backdrop = cover?.backdrop;
  if (!cover || !backdrop || backdrop.kind === "pdf" || !isCoverRuling(backdrop.kind)) return null;
  const saved = await saveCoverPicture(app, choice, notePath, folder);
  if (!saved) return null;
  return placeCoverPicture(doc, cover, saved.path, saved.size) ? saved.path : null;
}
