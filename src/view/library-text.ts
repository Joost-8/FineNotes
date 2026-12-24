/**
 * The text of a notebook's pages as Home knows it, for its search and for
 * what the AI is asked about the library: the note's own transcription and
 * text boxes, a transcript kept beside it, this device's reading of the
 * handwriting, and a PDF's printed text.
 */

import type { App, TFile } from "obsidian";
import type { PdfBackdrop } from "../model/document";
import { nearbyTarget } from "../model/moved-files";
import { type IndexedPage, type PageExtras, assemblePages } from "../search/library-search";
import {
  folderNotebookSidecarPath,
  transcriptSidecarPath,
  transcriptsByKey,
} from "../search/notebook-search";
import { NotebookPages, notebookStatOf } from "./library-pages";
import { PdfTextCache } from "./pdf-text-source";
import {
  type KeptPrinted,
  type KeptReading,
  loadPrinted,
  loadReadings,
  printedKey,
  readingKey,
  vaultKeyOf,
} from "./search-store";

/** What this device worked out about notebooks' pages (search-store.ts). */
export interface SearchExtras {
  readings: Map<string, KeptReading>;
  printed: Map<string, KeptPrinted>;
}

export async function loadSearchExtras(vault: string): Promise<SearchExtras> {
  const [readings, printed] = await Promise.all([loadReadings(vault), loadPrinted(vault)]);
  return { readings, printed };
}

/** The transcript kept beside the notebook at `path`, if there is one. */
export function sidecarFileOf(app: App, path: string): TFile | null {
  for (const at of [transcriptSidecarPath(path), folderNotebookSidecarPath(path)]) {
    const file = at ? app.vault.getFileByPath(at) : null;
    if (file) return file;
  }
  return null;
}

/** What `extras` hold of the notebook at `path`, as long as the page or the PDF is unchanged. */
export function pageLookup(
  app: App,
  path: string,
  extras: SearchExtras,
): Required<Pick<PageExtras, "reading" | "printed">> {
  return {
    reading: (page) => {
      const kept = extras.readings.get(readingKey(path, page.id));
      return kept && kept.hash === page.hash ? kept.text : undefined;
    },
    printed: (pdf) => {
      const kept = extras.printed.get(printedKey(pdf.path, pdf.page));
      if (!kept) return undefined;
      const file = app.vault.getFileByPath(pdf.path);
      return file && kept.stamp === `${file.stat.mtime}:${file.stat.size}` ? kept.text : undefined;
    },
  };
}

/** One page as the AI is told of it. */
export interface TextPage {
  id: string;
  title?: string;
  text: string;
}

/** Only how a PDF page's lines are laid out goes by its size; an A4 page reads any. */
const PDF_PAGE = { width: 595, height: 842 };

/** Reads notebooks for one request to the AI; {@link dispose} it after. */
export class LibraryText {
  private readonly notebooks: NotebookPages;
  private pdf: PdfTextCache | null = null;
  private extras: Promise<SearchExtras> | null = null;

  constructor(private readonly app: App) {
    this.notebooks = new NotebookPages(app, () => {
      throw new Error("no page is drawn here");
    });
  }

  /**
   * The pages of `file` as they are now, null when it cannot be read. Of a
   * PDF nobody opened yet, the printed text of up to `readPdf` pages is read.
   */
  async pages(file: TFile, readPdf: number): Promise<TextPage[] | null> {
    const { text: read } = await this.notebooks.readEntry(
      file,
      notebookStatOf(this.app, file).mtime,
      false,
    );
    if (!read) return null;
    // Just moved with its files: its pages may still name the PDF where it was.
    const exists = (path: string): boolean => this.app.vault.getAbstractFileByPath(path) !== null;
    const text = read.map((page) => {
      const moved = page.pdf && nearbyTarget(file.path, exists, page.pdf.path);
      return page.pdf && moved ? { ...page, pdf: { ...page.pdf, path: moved } } : page;
    });
    this.extras ??= loadSearchExtras(vaultKeyOf(this.app));
    const lookup = pageLookup(this.app, file.path, await this.extras);
    const sidecar = await this.sidecar(file.path);
    const fresh = await this.printed(text, lookup.printed, readPdf);
    const pages = assemblePages(text, {
      ...(sidecar ? { sidecar } : {}),
      reading: lookup.reading,
      printed: (pdf) => lookup.printed(pdf) ?? fresh.get(printedKey(pdf.path, pdf.page)),
    });
    return text.map(({ id, title }, i) => ({
      id,
      ...(title === undefined ? {} : { title }),
      text: pages[i].sources.map((source) => source.text).join(" "),
    }));
  }

  dispose(): void {
    this.notebooks.dispose();
    this.pdf?.destroy();
    this.pdf = null;
  }

  private async sidecar(path: string): Promise<Map<string, string> | undefined> {
    const file = sidecarFileOf(this.app, path);
    if (!file) return undefined;
    return this.app.vault
      .cachedRead(file)
      .then(transcriptsByKey)
      .catch(() => undefined);
  }

  /** The printed text of the first `most` PDF pages not known yet. */
  private async printed(
    pages: readonly IndexedPage[],
    known: (pdf: { path: string; page: number }) => string | undefined,
    most: number,
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const wanted = pages.flatMap(({ pdf }) => (pdf && known(pdf) === undefined ? [pdf] : []));
    for (const { path, page } of wanted.slice(0, most)) {
      this.pdf ??= new PdfTextCache(this.app);
      const backdrop: PdfBackdrop = { kind: "pdf", path, page };
      out.set(printedKey(path, page), await this.pdf.readSearchText(backdrop, PDF_PAGE));
    }
    return out;
  }
}
