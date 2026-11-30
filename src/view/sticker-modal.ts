import { setFineNotesIcon as setIcon } from "./icon-pack";
/**
 * The sticker picker: the built-in pack (`model/stickers`), recoloured from
 * one row of swatches, and the user's own collections — the subfolders of
 * the stickers folder in the vault, each a set of pictures. Before them,
 * once they hold anything, Favorites and Recent (`model/sticker-shelf`,
 * discussion #342): every sticker has Home's star in its corner, and the
 * stickers placed last are kept newest first. The + after the tabs makes a
 * new collection, and a collection's first cell adds pictures to it from the
 * device (Photos or Files).
 *
 *   Stickers
 *   (Favorites) (Recent) (Arrows) (Labels) … (My stickers) (Travel) … (+)
 *   ● ● ● ● ● ● ●                       ← colour, built-in stickers only
 *   ┌──☆┐ ┌──★┐ ┌──☆┐ ┌──☆┐
 *   │ ↗ │ │ ⟳ │ │ → │ │ ↔ │             ← tap one to place it, ☆ to keep it
 *   └───┘ └───┘ └───┘ └───┘
 *
 * A tap closes the picker and hands the choice to the host, which saves it
 * beside the notebook and places it: a built-in sticker as its SVG, one of
 * the user's as a copy of its file, so the notebook never depends on the
 * plugin or on the stickers folder staying as it is.
 */

import { type App, Modal, Notice, TFile, TFolder } from "obsidian";
import { PALETTE } from "../constants";
import { availablePath, isImagePath } from "../canvas/image-raster";
import { cleanName } from "../model/library-style";
import {
  STICKERS,
  STICKER_CATEGORIES,
  type Sticker,
  type StickerCategory,
  stickerSvg,
} from "../model/stickers";
import {
  FAVOURITE_STICKERS_MAX,
  RECENT_STICKERS_MAX,
  builtinRef,
  fileRef,
  parseStickerRef,
  stickerBaseName,
  stickerRefsOf,
  toggledFavourite,
  withRecentSticker,
} from "../model/sticker-shelf";
import { t } from "../i18n/translate";
import { errorMessage } from "../util/errors";
import { pickImageFiles, prepareImageBytes } from "./image-import";
import { RenameModal } from "./rename-modal";

/** What the user picked: a built-in sticker in a colour, or a file of theirs. */
export type StickerChoice =
  { kind: "builtin"; sticker: Sticker; color: string } | { kind: "file"; file: TFile };

/** The user's Favorites and Recent as stored, and where a change goes. */
export interface StickerShelves {
  favourites: unknown;
  recent: unknown;
  save: (favourites: string[], recent: string[]) => void;
}

/** The collection stickers saved from a selection go into. */
export const SAVED_STICKERS_COLLECTION = "My stickers";

const FAVOURITES_TAB = "favourites";
const RECENT_TAB = "recent";

/** The colour the picker opens with, remembered for the session. */
let lastColor: string = PALETTE[3];
/** The tab it opens on, remembered for the session; none yet opens Recent, else Arrows. */
let lastTab = "";

/** A sticker as a cell shows it. */
interface StickerCell {
  ref: string;
  label: string;
  src: string;
  choice: StickerChoice;
}

export class StickerModal extends Modal {
  private tab = lastTab;
  private color = lastColor;
  private favourites: string[];
  private recent: string[];

  constructor(
    app: App,
    /** Vault folder of the user's collections; may not exist yet. */
    private readonly folder: string,
    private readonly pick: (choice: StickerChoice) => void,
    private readonly shelves?: StickerShelves,
  ) {
    super(app);
    this.favourites = stickerRefsOf(shelves?.favourites, FAVOURITE_STICKERS_MAX);
    this.recent = stickerRefsOf(shelves?.recent, RECENT_STICKERS_MAX);
  }

  override onOpen(): void {
    this.modalEl.addClass("goodobsidian-dialog", "goodobsidian-sticker-modal");
    this.titleEl.setText(t("notebooks.stickerModal.title"));
    this.render();
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  /**
   * The user's collections: one per subfolder, an empty one too (just made
   * here, it waits for its first picture), then loose files as "My stickers".
   */
  private collections(): Array<{ name: string; path: string; files: TFile[] }> {
    const root = this.app.vault.getFolderByPath(this.folder);
    if (!(root instanceof TFolder)) return [];
    const images = (folder: TFolder): TFile[] =>
      folder.children
        .filter((c): c is TFile => c instanceof TFile && isImagePath(c.path))
        .sort((a, b) => a.basename.localeCompare(b.basename));
    const out: Array<{ name: string; path: string; files: TFile[] }> = [];
    const loose = images(root);
    for (const child of root.children) {
      if (child instanceof TFolder) {
        out.push({ name: child.name, path: child.path, files: images(child) });
      }
    }
    // Loose pictures are "My stickers"; once that subfolder exists too (Save
    // as sticker makes it), they join it rather than vanish behind it.
    const saved = out.find((c) => c.name === SAVED_STICKERS_COLLECTION);
    if (saved) saved.files.push(...loose);
    else if (loose.length > 0) {
      out.push({ name: SAVED_STICKERS_COLLECTION, path: root.path, files: loose });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** A built-in sticker's cell, in the colour picked. */
  private builtinCell(sticker: Sticker): StickerCell {
    const svg = stickerSvg(sticker, this.color);
    return {
      ref: builtinRef(sticker.id),
      label: sticker.name,
      src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      choice: { kind: "builtin", sticker, color: this.color },
    };
  }

  private fileCell(file: TFile): StickerCell {
    return {
      ref: fileRef(file.path),
      label: file.basename,
      src: this.app.vault.getResourcePath(file),
      choice: { kind: "file", file },
    };
  }

  /** The cells of a shelf, skipping stickers that are gone (a renamed file). */
  private shelfCells(refs: readonly string[]): StickerCell[] {
    const out: StickerCell[] = [];
    for (const ref of refs) {
      const target = parseStickerRef(ref);
      if (target?.kind === "builtin") {
        const sticker = STICKERS.find((s) => s.id === target.id);
        if (sticker) out.push(this.builtinCell(sticker));
      } else if (target?.kind === "file") {
        const file = this.app.vault.getAbstractFileByPath(target.path);
        if (file instanceof TFile && isImagePath(file.path)) out.push(this.fileCell(file));
      }
    }
    return out;
  }

  /** Draw the picker; `keepScroll` for a star or a colour, never for a new tab. */
  private render(keepScroll = false): void {
    const body = this.contentEl;
    const grid0 = keepScroll ? body.querySelector(".goodobsidian-sticker-grid") : null;
    const scrolled = grid0?.scrollTop ?? 0;
    body.empty();
    const collections = this.collections();
    const favourites = this.shelfCells(this.favourites);
    const recent = this.shelfCells(this.recent);
    const tabs: Array<{ id: string; label: string }> = [
      ...(favourites.length ? [{ id: FAVOURITES_TAB, label: t("notebooks.home.favorites") }] : []),
      ...(recent.length ? [{ id: RECENT_TAB, label: t("notebooks.home.recent") }] : []),
      ...STICKER_CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
      ...collections.map((c) => ({ id: `mine:${c.name}`, label: c.name })),
    ];
    if (this.tab === "" && recent.length) this.tab = RECENT_TAB;
    if (!tabs.some((entry) => entry.id === this.tab)) this.tab = "arrows";

    const chips = body.createDiv({ cls: "goodobsidian-sticker-tabs", attr: { role: "tablist" } });
    for (const entry of tabs) {
      const chip = chips.createEl("button", {
        cls: "goodobsidian-sticker-tab clickable-icon",
        text: entry.label,
        attr: { role: "tab", "aria-selected": String(entry.id === this.tab) },
      });
      chip.toggleClass("is-active", entry.id === this.tab);
      chip.addEventListener("click", () => {
        this.tab = entry.id;
        lastTab = entry.id;
        this.render();
      });
    }
    const add = chips.createEl("button", {
      cls: "goodobsidian-sticker-tab clickable-icon",
      attr: { "aria-label": t("notebooks.home.newFolder") },
    });
    setIcon(add, "folder-plus");
    add.addEventListener("click", () => this.newCollection());

    const mine = collections.find((c) => `mine:${c.name}` === this.tab);
    const cells =
      this.tab === FAVOURITES_TAB
        ? favourites
        : this.tab === RECENT_TAB
          ? recent
          : mine
            ? mine.files.map((file) => this.fileCell(file))
            : STICKERS.filter((s) => s.category === (this.tab as StickerCategory)).map((s) =>
                this.builtinCell(s),
              );
    // The colours recolour the built-in stickers; a shelf of files alone has none.
    if (cells.some((cell) => cell.choice.kind === "builtin")) this.renderColors(body);
    const grid = body.createDiv({ cls: "goodobsidian-sticker-grid" });
    if (mine) this.addCell(grid, mine.path);
    for (const cell of cells) this.cell(grid, cell);
    grid.scrollTop = scrolled;
  }

  /** A new collection, named as Home names a new folder, opened at once. */
  private newCollection(): void {
    new RenameModal(
      this.app,
      t("notebooks.home.newFolder"),
      (typed) => {
        const name = cleanName(typed);
        if (name === "") return;
        const open = (): void => {
          this.tab = `mine:${name}`;
          lastTab = this.tab;
          this.render();
        };
        const path = this.folder ? `${this.folder}/${name}` : name;
        // A collection of that name is opened; a file of that name is in the way.
        if (this.collections().some((c) => c.name === name)) {
          open();
          return;
        }
        if (this.app.vault.getAbstractFileByPath(path)) {
          new Notice(t("notebooks.home.existsHere", { name }));
          return;
        }
        void this.makeFolder(path).then((made) => {
          if (made) open();
        });
      },
      t("notebooks.home.newFolder"),
      t("notebooks.newNotebook.create"),
    ).open();
  }

  /** The stickers folder if it is not there yet, then `path` in it. */
  private async makeFolder(path: string): Promise<boolean> {
    try {
      if (this.folder && !this.app.vault.getFolderByPath(this.folder)) {
        await this.app.vault.createFolder(this.folder);
      }
      await this.app.vault.createFolder(path);
      return true;
    } catch (error) {
      new Notice(errorMessage(error));
      return false;
    }
  }

  /** A collection's first cell: pictures from the device, copied into its folder. */
  private addCell(grid: HTMLElement, folder: string): void {
    const slot = grid.createDiv({ cls: "goodobsidian-sticker-slot" });
    const button = slot.createEl("button", {
      cls: "goodobsidian-sticker-cell goodobsidian-sticker-add clickable-icon",
      attr: { "aria-label": t("notebooks.home.addImage") },
    });
    setIcon(button, "image-plus");
    // Opened inside the tap: iPadOS shows a picker only for a click made in a gesture.
    button.addEventListener("click", () => {
      void pickImageFiles(this.contentEl, false).then((files) => this.addFiles(folder, files));
    });
  }

  /**
   * Each picture as every other picture comes in (`prepareImageBytes`: type
   * read from the bytes, HEIC converted, the long side capped), then saved.
   */
  private async addFiles(folder: string, files: readonly File[]): Promise<void> {
    if (files.length === 0) return;
    const exists = (path: string): boolean => this.app.vault.getAbstractFileByPath(path) !== null;
    for (const file of files) {
      try {
        const prepared = await prepareImageBytes(await file.arrayBuffer(), file.type);
        const path = availablePath(folder, stickerBaseName(file.name), prepared.ext, exists);
        await this.app.vault.createBinary(path, prepared.bytes);
      } catch (error) {
        new Notice(t("view.image.addFailed", { message: errorMessage(error) }), 8000);
      }
    }
    this.render(true);
  }

  private renderColors(body: HTMLElement): void {
    const row = body.createDiv({ cls: "goodobsidian-sticker-colors" });
    for (const color of PALETTE) {
      if (color === "#ffffff") continue;
      const swatch = row.createEl("button", {
        cls: "goodobsidian-sticker-swatch clickable-icon",
        attr: {
          "aria-label": t("notebooks.stickerModal.colour", { color }),
          "aria-pressed": String(color === this.color),
        },
      });
      swatch
        .createSpan({ cls: "goodobsidian-sticker-swatch-disc" })
        .setCssStyles({ backgroundColor: color });
      swatch.toggleClass("is-active", color === this.color);
      swatch.addEventListener("click", () => {
        this.color = color;
        lastColor = color;
        this.render(true);
      });
    }
  }

  /** A sticker to tap, with Home's star in its corner (a sibling: buttons do not nest). */
  private cell(grid: HTMLElement, cell: StickerCell): void {
    const slot = grid.createDiv({ cls: "goodobsidian-sticker-slot" });
    const button = slot.createEl("button", {
      cls: "goodobsidian-sticker-cell clickable-icon",
      attr: { "aria-label": cell.label, title: cell.label },
    });
    button.createEl("img", { attr: { src: cell.src, alt: "", draggable: "false" } });
    button.addEventListener("click", () => this.choose(cell.ref, cell.choice));
    const on = this.favourites.includes(cell.ref);
    const star = slot.createEl("button", {
      cls: "clickable-icon goodobsidian-library-star",
      attr: {
        type: "button",
        "aria-label": on
          ? t("notebooks.home.starRemove", { name: cell.label })
          : t("notebooks.home.starAdd", { name: cell.label }),
        "aria-pressed": String(on),
      },
    });
    star.toggleClass("is-on", on);
    setIcon(star, "star");
    star.addEventListener("click", () => {
      this.favourites = toggledFavourite(this.favourites, cell.ref);
      this.save();
      this.render(true);
    });
  }

  private save(): void {
    this.shelves?.save([...this.favourites], [...this.recent]);
  }

  private choose(ref: string, choice: StickerChoice): void {
    this.recent = withRecentSticker(this.recent, ref);
    this.save();
    this.close();
    this.pick(choice);
  }
}
