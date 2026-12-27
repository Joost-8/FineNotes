/**
 * The vault files Ask AI may look at, read into `VaultDoc`s for
 * `search_vault` and `read_note` (`recognition/vault-context.ts` decides
 * what is in scope and how it reads).
 *
 * A notebook is read as text, page by page: Home's kept text for it when
 * that is still the file's, else its pages read now, with this device's
 * reading of the handwriting, its PDF text and the transcript server's
 * file. A PDF is the printed
 * text this device has read of it; one never read has none. A Markdown note
 * is its text.
 */

import { type App, TFile } from "obsidian";
import type { InkDocument } from "../model/document";
import { type IndexedPage, assemblePages, notebookText } from "../search/library-search";
import {
  type PageText,
  folderNotebookSidecarPath,
  transcriptSidecarPath,
  transcriptsByKey,
} from "../search/notebook-search";
import { readTextSection } from "../recognition/text-layer";
import {
  type AskVaultScope,
  MAX_NOTE_BYTES,
  MAX_SCANNED_FILES,
  type VaultDoc,
  inScope,
  isSavedChat,
  noteText,
} from "../recognition/vault-context";
import {
  type KeptReading,
  type NotebookTextRecord,
  loadNotebookTexts,
  loadPrinted,
  loadReadings,
  printedKey,
  readingKey,
  vaultKeyOf,
} from "./search-store";
import { notebookStatOf } from "./device-pages-files";

/** How long a read of the vault is reused: within one question, not across a day. */
const KEEP_MS = 20_000;
/** Notebooks Home has not read as they are now that one look reads itself, the newest first. */
const MAX_READ_NOW = 30;

/** What this device worked out about pages, by notebook and page. */
interface Kept {
  texts: ReadonlyMap<string, NotebookTextRecord>;
  readings: ReadonlyMap<string, KeptReading>;
  printed: ReadonlyMap<string, { stamp: string; text: string }>;
  printedOf: (pdf: { path: string; page: number }) => string | undefined;
}

export class VaultContextSource {
  /** How many more notebooks this look may read itself. */
  private readsLeft = 0;
  private kept: { at: number; key: string; docs: VaultDoc[] } | null = null;

  constructor(
    private readonly app: App,
    private readonly isNotebook: (file: TFile) => boolean,
    /** A notebook's pages as they are in its files now. */
    private readonly readNow: (file: TFile) => Promise<InkDocument>,
  ) {}

  /** The files in scope, newest first, read as text. */
  async docs(notebookPath: string, scope: AskVaultScope): Promise<VaultDoc[]> {
    const key = `${notebookPath}\n${scope}`;
    const now = Date.now();
    if (this.kept && this.kept.key === key && now - this.kept.at < KEEP_MS) return this.kept.docs;
    const files = this.files(notebookPath, scope);
    const vault = vaultKeyOf(this.app);
    const [texts, readings, printed] = await Promise.all([
      loadNotebookTexts(vault).catch(() => new Map<string, NotebookTextRecord>()),
      loadReadings(vault).catch(() => new Map<string, KeptReading>()),
      files.some((f) => f.extension === "pdf")
        ? loadPrinted(vault).catch(() => new Map<string, { stamp: string; text: string }>())
        : Promise.resolve(new Map<string, { stamp: string; text: string }>()),
    ]);
    const printedOf = (pdf: { path: string; page: number }): string | undefined => {
      const kept = printed.get(printedKey(pdf.path, pdf.page));
      const file = this.app.vault.getFileByPath(pdf.path);
      return kept && file && kept.stamp === `${file.stat.mtime}:${file.stat.size}`
        ? kept.text
        : undefined;
    };
    const docs: VaultDoc[] = [];
    this.readsLeft = MAX_READ_NOW;
    for (const file of files) {
      try {
        const doc = await this.read(file, { texts, readings, printed, printedOf });
        if (doc) docs.push(doc);
      } catch {
        // A file that cannot be read now is left out of this search.
      }
    }
    this.kept = { at: now, key, docs };
    return docs;
  }

  /** The paths in scope, for finding the file `read_note` names. */
  paths(notebookPath: string, scope: AskVaultScope): string[] {
    return this.files(notebookPath, scope).map((f) => f.path);
  }

  private files(notebookPath: string, scope: AskVaultScope): TFile[] {
    if (scope === "off") return [];
    return this.app.vault
      .getFiles()
      .filter(
        (f) =>
          (f.extension === "md" || f.extension === "pdf") &&
          // A plain note that large is data. A notebook is large with its ink, and
          // only its text layer is read, so it is never left out for its size.
          (f.extension !== "md" || f.stat.size <= MAX_NOTE_BYTES || this.isNotebook(f)) &&
          inScope(f.path, notebookPath, scope),
      )
      .sort((a, b) => b.stat.mtime - a.stat.mtime)
      .slice(0, MAX_SCANNED_FILES);
  }

  private async read(file: TFile, kept: Kept): Promise<VaultDoc | null> {
    const { texts, readings, printed, printedOf } = kept;
    if (file.extension === "pdf") {
      const pages: PageText[] = [];
      const prefix = printedKey(file.path, 0).replace(/0$/, "");
      for (const key of printed.keys()) {
        if (!key.startsWith(prefix)) continue;
        const page = Number(key.slice(prefix.length));
        const text = Number.isInteger(page) ? printedOf({ path: file.path, page }) : undefined;
        if (text?.trim()) pages.push({ pageIndex: page - 1, sources: [{ kind: "pdf", text }] });
      }
      pages.sort((a, b) => a.pageIndex - b.pageIndex);
      // A PDF never read on this device is still found by its name.
      return { path: file.path, kind: "pdf", pages, paged: true };
    }
    if (this.isNotebook(file)) {
      const sidecar = await this.sidecar(file.path);
      const record = texts.get(file.path);
      // Its pages may be files of their own: as new as the newest of them.
      const { mtime, size } = notebookStatOf(this.app, file);
      let own: readonly IndexedPage[] | null = null;
      if (record && record.mtime === mtime && record.size === size) own = record.pages;
      else if (this.readsLeft > 0) {
        this.readsLeft--;
        const layer = readTextSection(await this.app.vault.cachedRead(file));
        const doc = await this.readNow(file).catch(() => null);
        if (doc) own = notebookText(doc.pages, layer);
      }
      if (own) {
        const pages = assemblePages(own, {
          sidecar: sidecar ? transcriptsByKey(sidecar) : undefined,
          reading: (page) => {
            const read = readings.get(readingKey(file.path, page.id));
            return read && read.hash === page.hash ? read.text : undefined;
          },
          printed: printedOf,
        });
        return { path: file.path, kind: "notebook", pages, paged: true };
      }
      // One too many to read now, or one that cannot be: its text layer, and the transcript server's file.
      const layer = readTextSection(await this.app.vault.cachedRead(file)) ?? "";
      const text = [layer, sidecar ?? ""].filter((t) => t.trim()).join("\n\n");
      return {
        path: file.path,
        kind: "notebook",
        pages: [{ pageIndex: 0, sources: text ? [{ kind: "handwriting", text }] : [] }],
        paged: false,
      };
    }
    const raw = await this.app.vault.cachedRead(file);
    // A saved Ask chat repeats old questions and would outrank the notes it was about.
    if (isSavedChat(raw)) return null;
    const text = noteText(raw);
    return {
      path: file.path,
      kind: "note",
      pages: [{ pageIndex: 0, sources: text ? [{ kind: "text", text }] : [] }],
      paged: false,
    };
  }

  private async sidecar(path: string): Promise<string | null> {
    for (const candidate of [transcriptSidecarPath(path), folderNotebookSidecarPath(path)]) {
      const file = candidate ? this.app.vault.getFileByPath(candidate) : null;
      if (file instanceof TFile) return this.app.vault.cachedRead(file);
    }
    return null;
  }
}
