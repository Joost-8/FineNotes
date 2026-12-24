/**
 * The AI on the library, wired to the plugin: "Suggest name" on an import's
 * card, "Put in order", and what stands in a folder for "What's in here?".
 * Requests go from here to the user's own service, after the plugin's
 * one-time consent, and only on a tap.
 */

import type { App, TFile } from "obsidian";
import { PRACTICE_FILE_SUFFIX } from "../constants";
import { t } from "../i18n/translate";
import { INBOX_FOLDER } from "../model/inbox";
import {
  ASSETS_FOLDER,
  type AssetFolderSettings,
  LEGACY_STICKER_FOLDER,
  LEGACY_TEMPLATE_FOLDER,
  assetsFolderOf,
  stickerFolderFor,
  templateFolderFor,
} from "../model/vault-folders";
import { type AiVendorConfig, askAi, targetLabel } from "../recognition/ai-client";
import { type AiSetup, textAvailability } from "../recognition/ai-menu-model";
import { OVERVIEW_NOTEBOOKS, overviewQuestion } from "../recognition/folder-overview";
import { ImportSuggest } from "./import-suggest";
import { OrderFiles, type OrderScope } from "./library-order-files";
import { notebookStatOf } from "./library-pages";
import { LibraryText } from "./library-text";
import { type LibraryAsk, type PageReader, PutInOrder } from "./put-in-order";
import { PutInOrderModal } from "./put-in-order-modal";

/** What the plugin (main.ts) gives. */
export interface LibraryAiPlugin {
  readonly app: App;
  readonly settings: AssetFolderSettings & { paperWidth: number; folderNotebooks: boolean };
  textAiConfig(): AiVendorConfig;
  aiSetup(): AiSetup;
  confirmAiSend(config: AiVendorConfig, action: string, what: string): Promise<boolean>;
  isInkFile(file: TFile): boolean;
}

/**
 * The chat on Home, asked about one folder: it shows `asked` and sends what
 * `material` gives; null: no notebook there that the AI may see.
 */
export type HomeChat = (
  folder: string,
  asked: string,
  material: () => Promise<string | null>,
) => void;

export class LibraryAi {
  /** Set by the chat on Home; without one, "What's in here?" shows nowhere. */
  homeChat: HomeChat | null = null;
  readonly suggest: ImportSuggest;
  readonly order: PutInOrder;
  private readonly files: OrderFiles;
  private readonly ai: LibraryAsk;

  constructor(private readonly plugin: LibraryAiPlugin) {
    const { app } = plugin;
    this.ai = {
      offered: () => textAvailability(plugin.aiSetup()).enabled,
      target: () => targetLabel(plugin.textAiConfig()),
      agree: async (action) => {
        const config = plugin.textAiConfig();
        if (!(await plugin.confirmAiSend(config, action, t("notebooks.order.sendsWhat"))))
          return null;
        return async (system, question) =>
          (await askAi(config, system, [{ role: "user", text: question }])).text;
      },
    };
    this.files = new OrderFiles({
      app,
      isNotebook: (path) => this.isNotebook(path),
      closedFolders: () => {
        const { settings } = plugin;
        return [
          INBOX_FOLDER,
          ASSETS_FOLDER,
          LEGACY_TEMPLATE_FOLDER,
          LEGACY_STICKER_FOLDER,
          assetsFolderOf(settings.assetsFolder),
          templateFolderFor(settings),
          stickerFolderFor(settings),
        ];
      },
      edited: (path) => {
        const file = app.vault.getFileByPath(path);
        return file ? notebookStatOf(app, file).mtime : 0;
      },
      paperWidth: () => plugin.settings.paperWidth,
      pairs: () => plugin.settings.folderNotebooks,
    });
    this.order = new PutInOrder(
      this.files,
      this.ai,
      () => this.reader(),
      (files) => this.suggest.drop(files),
    );
    this.suggest = new ImportSuggest(
      app,
      this.ai,
      () => this.order,
      (notebooks) => this.putInOrder({ notebooks }),
    );
  }

  /** Whether an AI service is set up: nothing here shows without one. */
  offered(): boolean {
    return this.ai.offered();
  }

  /** A notebook just made from a PDF of the user's, which opened it. */
  cameFromPdf(made: TFile | null): void {
    if (made) this.suggest.came([made.path], true);
  }

  /** The dialog, about `scope`; a list still waiting for its answers comes first. */
  putInOrder(scope: OrderScope): void {
    this.order.start(scope);
    new PutInOrderModal(this.plugin.app, this.order).open();
  }

  /** Whether a folder's menu has "What's in here?". */
  overviewOffered(): boolean {
    return this.homeChat !== null && this.offered();
  }

  /** "What's in here?" on a folder: a chat about it, with the overview asked. */
  whatsInHere(folder: string): void {
    const name = folder.slice(folder.lastIndexOf("/") + 1);
    const asked = t("notebooks.overview.asked", { folder: name });
    this.homeChat?.(folder, asked, () => this.overview(folder, asked));
  }

  /**
   * The question "What's in here?" sends about `folder`: its notebooks edited
   * last, with the start of their pages. Null when there is none the AI may see.
   */
  async overview(folder: string, asked: string): Promise<string | null> {
    const { items, more } = this.files.find({ folder }, OVERVIEW_NOTEBOOKS);
    if (items.length === 0) return null;
    const reader = this.reader();
    try {
      const notebooks = [];
      for (const item of items) {
        const pages = (await reader.pages(item, 12)) ?? [];
        notebooks.push({ file: item.file, pages: pages.map((page) => page.text) });
      }
      return overviewQuestion(folder, asked, notebooks, more);
    } finally {
      reader.dispose();
    }
  }

  /** Any notebook Home lists: not a practice sheet, nor what is still in the inbox. */
  private isNotebook(path: string): boolean {
    const file = this.plugin.app.vault.getFileByPath(path);
    return (
      file !== null &&
      this.plugin.isInkFile(file) &&
      !path.toLowerCase().endsWith(PRACTICE_FILE_SUFFIX) &&
      !path.startsWith(`${INBOX_FOLDER}/`)
    );
  }

  private reader(): PageReader {
    const text = new LibraryText(this.plugin.app);
    return {
      pages: async (item, readPdf) => {
        const file = this.plugin.app.vault.getFileByPath(item.file);
        return file && text.pages(file, readPdf);
      },
      dispose: () => text.dispose(),
    };
  }
}
