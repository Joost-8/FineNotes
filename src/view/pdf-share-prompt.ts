import { type App, type Plugin, type TAbstractFile, TFile } from "obsidian";
import { t } from "../i18n/translate";
import {
  SHARED_PDF_DEBOUNCE_MS,
  type SharedPdfFacts,
  shouldOfferSharedPdf,
} from "../model/pdf-share-import";
import { FolderSuggestModal } from "./folder-suggest";

/** What the share prompt needs from the plugin. */
export interface PdfShareHost {
  /** The setting is on, on a device the prompt is for (a phone or tablet). */
  enabled: () => boolean;
  /** Make the notebook from `pdf` in `folder` ("" is the vault root), moving the PDF in beside it. */
  importPdf: (pdf: TFile, folder: string) => Promise<unknown>;
}

/** Obsidian's folder for new attachments; not in its typings, so read defensively. */
function attachmentFolder(app: App): string {
  const config = (app.vault as unknown as { getConfig?: (key: string) => unknown }).getConfig;
  const value = typeof config === "function" ? config.call(app.vault, "attachmentFolderPath") : "";
  return typeof value === "string" ? value : "";
}

/** The folder list, which tells the prompt when it closes, whether a folder was chosen or not. */
class ShareFolderModal extends FolderSuggestModal {
  constructor(
    app: App,
    onChoose: (path: string) => void,
    placeholder: string,
    private readonly closed: () => void,
  ) {
    super(app, onChoose, placeholder);
  }

  override onClose(): void {
    super.onClose();
    // After the choice, which Obsidian reports around closing the list.
    window.setTimeout(this.closed, 0);
  }
}

/**
 * Offers to make a notebook of a PDF shared into the vault: asks which folder
 * (the same searchable list as New notebook), then imports it there. Closing
 * the list keeps the PDF as it is. See `model/pdf-share-import.ts` for which
 * PDFs are offered.
 */
export class PdfSharePrompt {
  private readonly handled = new Set<string>();
  private readonly pending = new Set<string>();
  private readonly timers = new Set<number>();
  /** One question at a time: PDFs shared together are asked about in turn. */
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly plugin: Plugin,
    private readonly host: PdfShareHost,
  ) {}

  /** Start watching: call once the workspace is ready. */
  start(): void {
    const app = this.plugin.app;
    this.plugin.register(() => {
      for (const timer of this.timers) window.clearTimeout(timer);
      this.timers.clear();
      this.pending.clear();
    });
    this.plugin.registerEvent(
      app.workspace.on("file-open", (file) => {
        if (file instanceof TFile) this.opened(file);
      }),
    );
    // Obsidian Mobile's "Import into vault" creates the PDF without opening it.
    this.plugin.registerEvent(
      app.vault.on("create", (file) => {
        if (!(file instanceof TFile)) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        this.opened(file);
      }),
    );
    // A PDF that has been imported moves; its old path must not be asked about again.
    this.plugin.registerEvent(
      app.vault.on("rename", (file: TAbstractFile, oldPath: string) => {
        if (this.handled.delete(oldPath)) this.handled.add(file.path);
      }),
    );
    // Catch a PDF opened before workspace layout finished (e.g. cold start from Share).
    const active = app.workspace.getActiveFile();
    if (active instanceof TFile) this.opened(active);
  }

  private facts(file: TFile): SharedPdfFacts {
    const app = this.plugin.app;
    return {
      enabled: this.host.enabled(),
      path: file.path,
      attachmentFolder: attachmentFolder(app),
      configDir: app.vault.configDir,
      ctime: file.stat.ctime,
      mtime: file.stat.mtime,
      now: Date.now(),
      handled: this.handled.has(file.path),
      notebooks: app.vault
        .getMarkdownFiles()
        .map((note) => ({ name: note.name, mtime: note.stat.mtime })),
    };
  }

  private opened(file: TFile): void {
    if (!this.host.enabled()) return;
    if (!/\.pdf$/i.test(file.path)) return;
    if (this.handled.has(file.path) || this.pending.has(file.path)) return;
    this.pending.add(file.path);
    const timer = window.setTimeout(() => {
      this.timers.delete(timer);
      this.pending.delete(file.path);
      this.queue = this.queue.then(() => this.offer(file)).catch(() => undefined);
    }, SHARED_PDF_DEBOUNCE_MS);
    this.timers.add(timer);
  }

  private async offer(file: TFile): Promise<void> {
    const app = this.plugin.app;
    // Gone, or moved, while the question waited its turn.
    if (app.vault.getFileByPath(file.path) !== file) return;
    // Evaluate after the debounce so file.stat has settled if Obsidian was still writing it.
    if (!shouldOfferSharedPdf(this.facts(file))) return;
    // Asked about once, whatever is chosen, so closing the list never asks again.
    this.handled.add(file.path);
    const folder = await this.askFolder(file);
    if (folder === null) return;
    await this.host.importPdf(file, folder);
    this.handled.add(file.path);
  }

  /** The folder chosen for `file` ("" for the root), or null when the list was closed. */
  private askFolder(file: TFile): Promise<string | null> {
    return new Promise((resolve) => {
      let chosen: string | null = null;
      new ShareFolderModal(
        this.plugin.app,
        (path) => {
          chosen = path;
        },
        t("notebooks.sharedPdf.placeholder", { name: file.basename }),
        () => resolve(chosen),
      ).open();
    });
  }
}
