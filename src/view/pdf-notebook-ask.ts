/**
 * Home's PDF import, asking first: the Import PDF dialog in its
 * new-notebook form (summary, Pages, Room for notes with Arrange…, Create)
 * before the notebook is made. The FineNotes inbox and links never ask.
 */

import type { App } from "obsidian";
import type { RoomChoice } from "../model/page-arrange";
import { type MarginPaperChoice, paperForRuling } from "../model/page-margin";
import type { Ruling } from "../model/document";
import { sizeGeometry } from "../model/templates";
import { arrangePdfPage } from "./arrange-host";
import { PdfImportModal } from "./pdf-import-modal";
import { pdfPagePreviews } from "./pdf-page-choice";

/** What the dialog chose: the PDF's pages (0-based) and the room each gets. */
export interface PdfNotebookPick {
  pages: number[];
  room: RoomChoice;
  /** The room's paper: what the New notebook dialog's paper goes with. */
  paper: MarginPaperChoice;
}

/** The dialog, resolved with the choice, or null where it was closed without Create. */
export function askPdfNotebook(
  app: App,
  options: {
    name: string;
    bytes: ArrayBuffer;
    sizes: ReadonlyArray<{ width: number; height: number }>;
    /** The notebook choices: their page size is what a PDF page is fitted to. */
    choices: { size: string; landscape: boolean; ruling?: Ruling };
  },
): Promise<PdfNotebookPick | null> {
  return new Promise((resolve) => {
    let picked: PdfNotebookPick | null = null;
    const paper = options.choices.ruling ? paperForRuling(options.choices.ruling) : "lined";
    class Ask extends PdfImportModal {
      override onClose(): void {
        super.onClose();
        resolve(picked);
      }
    }
    new Ask(
      app,
      options.name,
      options.sizes.length,
      (pages, room) => {
        picked = { pages, room, paper };
        return Promise.resolve(true);
      },
      undefined,
      {
        create: true,
        previews: pdfPagePreviews(options.bytes, options.sizes, options.name),
        arrange: (first, initial) =>
          arrangePdfPage({
            app,
            bytes: options.bytes,
            pageIndex: first,
            size: options.sizes[first],
            shape: sizeGeometry(options.choices.size, options.choices.landscape),
            initial,
            paper,
            label: options.name,
          }),
      },
    ).open();
  });
}
