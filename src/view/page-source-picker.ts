/**
 * Add page's "From a PDF or picture…" (FineNotes#443): the system picker for
 * one PDF or one picture. A PDF goes to Import PDF's own flow (its page
 * picker and Room for notes); a picture is made fit for a synced notebook,
 * as every picture is (`prepareImageBytes`), and handed back to become a
 * page of its own (`buildScanInsert`). Where the pages go is the caller's.
 */

import { Notice } from "obsidian";
import { PAGE_SOURCE_ACCEPT, pageSourceKind } from "../model/add-page-sources";
import { t } from "../i18n/translate";
import { errorMessage } from "../util/errors";
import { pickImageFiles, prepareImageBytes } from "./image-import";
import type { EncodedScan } from "./scan-io";

export interface PageSourceTakers {
  pdf: (file: File) => Promise<void>;
  /** A picture ready to save, and the name it came with. */
  picture: (scan: EncodedScan, name: string) => Promise<unknown>;
}

/**
 * Open the picker. Must run inside the user's tap, like every file picker
 * on the iPad; what follows the choice is asynchronous.
 */
export function pickPageSource(host: HTMLElement, take: PageSourceTakers): void {
  void pickImageFiles(host, false, PAGE_SOURCE_ACCEPT, false).then(async ([file]) => {
    if (!file) return;
    const kind = pageSourceKind(file);
    if (kind === "pdf") return take.pdf(file);
    if (kind !== "image") return;
    const progress = new Notice(t("view.image.adding"), 0);
    try {
      const prepared = await prepareImageBytes(await file.arrayBuffer(), file.type);
      await take.picture({ kind: "image", ...prepared }, file.name || "Image");
    } catch (error) {
      new Notice(t("view.image.addFailed", { message: errorMessage(error) }), 8000);
    } finally {
      progress.hide();
    }
  });
}
