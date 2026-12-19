/**
 * "Move existing pages" in settings: the page folders of notebooks made
 * before the Folder for pages setting was set, brought into that folder
 * (discussion #524).
 */

import type { App, TFile } from "obsidian";
import {
  isSharedPagesId,
  notebookIdOfText,
  sharedPagesId,
  withSharedPages,
} from "../model/device-pages";
import { isFolderNotebook } from "../model/folder-notebook";
import { rememberNotebookId } from "./device-pages-files";
import { notebookIsOpen } from "./notebook-transaction";
import { gatherPages, sharedPlace } from "./pages-place";

export interface PagesMoved {
  moved: number;
  /** Left for now: open, so being written. */
  open: number;
  failed: number;
}

/** Move the pages of every notebook of `notebooks` without a folder of its own. */
export async function moveExistingPages(
  app: App,
  notebooks: readonly TFile[],
): Promise<PagesMoved> {
  const result: PagesMoved = { moved: 0, open: 0, failed: 0 };
  for (const file of notebooks) {
    if (isFolderNotebook(file.path)) continue;
    try {
      const id = notebookIdOfText(await app.vault.cachedRead(file));
      if (id === null) continue;
      const place = sharedPlace(app, sharedPagesId(id));
      if (place.to === null) return result;
      if (isSharedPagesId(id)) {
        if (place.found.length === 0 || place.found.includes(place.to)) continue;
      } else if (place.found.length > 0) {
        // A copy made by hand of a notebook already moved: the two would share pages.
        continue;
      }
      if (notebookIsOpen(app, file)) {
        result.open++;
        continue;
      }
      // The label first: with its pages still beside it, opening the notebook
      // brings them over (`gatherPages`); the other way round they would be lost from sight.
      if (!isSharedPagesId(id)) {
        await app.vault.process(file, (text) => withSharedPages(text) ?? text);
        rememberNotebookId(file.path, sharedPagesId(id));
      }
      await gatherPages(app, file.path, sharedPagesId(id), place.to);
      result.moved++;
    } catch (error) {
      console.error("FineNotes: could not move a notebook's pages", error);
      result.failed++;
    }
  }
  return result;
}
