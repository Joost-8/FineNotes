/**
 * Import PDF's Selected pages (FineNotes#495): Export's own chooser, so pages
 * are picked the same way in both: Select all, None, the typed range and
 * every page as a tile. The order the pages are ticked is the order they are
 * added in; each ticked page shows its place.
 */

import {
  type RangeResult,
  allPages,
  formatPageRange,
  parsePageRange,
  toggleSelection,
} from "../export/page-range";
import { t } from "../i18n/translate";
import type { DialogKeyboard } from "./dialog-keyboard";
import { PageGrid } from "./page-grid";
import { PdfPreviews } from "./pdf-pages";

/** The PDF's pages to look at: their shapes, and a painter (`PdfPreviews`). */
export interface PdfPagePreviews {
  sizes: ReadonlyArray<{ width: number; height: number }>;
  paint: (canvas: HTMLCanvasElement, index: number, cssWidth: number) => Promise<void>;
  /** The dialog closed. */
  dispose: () => void;
}

/** The previews of the PDF in `bytes`; nothing is opened until a page is drawn. */
export function pdfPagePreviews(
  bytes: ArrayBuffer,
  sizes: PdfPagePreviews["sizes"],
  label: string,
): PdfPagePreviews {
  const { paint, dispose } = new PdfPreviews(bytes, label);
  return { sizes, paint, dispose };
}

export class PdfPageChoice {
  private readonly el: HTMLElement;
  private readonly field: HTMLInputElement;
  private grid: PageGrid | null = null;
  /** The ticked pages, 0-based, in the order they are added. */
  private chosen: number[] = [];
  /** Where a shift-click span starts: the last page tapped. */
  private anchor: number | null = null;

  constructor(
    parent: HTMLElement,
    private readonly total: number,
    private readonly previews: PdfPagePreviews | undefined,
    keyboard: DialogKeyboard,
  ) {
    this.el = parent.createDiv({ cls: "goodobsidian-pdf-import-pages" });
    const bar = this.el.createDiv({ cls: "goodobsidian-export-choose" });
    const choose = (label: string, pages: number[]): void => {
      const button = bar.createEl("button", { cls: "clickable-icon", text: label });
      button.addEventListener("click", () => this.choose(pages));
    };
    choose(t("notebooks.export.selectAll"), allPages(total));
    choose(t("notebooks.export.selectNone"), []);
    this.field = bar.createEl("input", {
      cls: "goodobsidian-export-range",
      type: "text",
      attr: {
        placeholder: t("notebooks.export.rangePlaceholder"),
        "aria-label": t("notebooks.pdfImport.range"),
        autocapitalize: "off",
        autocomplete: "off",
        spellcheck: "false",
        enterkeyhint: "done",
      },
    });
    this.field.addEventListener("input", () => {
      // Half a range ("1-3,") ticks nothing new; Import says what is wrong with it.
      const typed = this.read();
      if (typed.ok) this.tick(typed.pages);
      else if (!this.field.value.trim()) this.tick([]);
    });
    keyboard.watch(this.field, bar);
    this.el.toggleClass("is-hidden", true);
  }

  /** Shown while Selected pages is the choice; the pages are drawn from then on. */
  show(shown: boolean): void {
    this.el.toggleClass("is-hidden", !shown);
    const { previews } = this;
    if (!shown || this.grid || !previews) return;
    this.grid = new PageGrid(
      this.el,
      {
        pageCount: this.total,
        pageSize: (index) => previews.sizes[index],
        paintPreview: previews.paint,
      },
      (index, extend) => {
        const pages = toggleSelection(this.chosen, index, this.anchor, extend);
        this.anchor = index;
        this.choose(pages);
      },
    );
    this.tick(this.chosen);
  }

  /** The pages chosen, or why there are none. */
  read(): RangeResult {
    return parsePageRange(this.field.value, this.total, "import");
  }

  destroy(): void {
    this.grid?.destroy();
    this.grid = null;
    this.previews?.dispose();
  }

  private choose(pages: number[]): void {
    this.field.value = formatPageRange(pages);
    this.tick(pages);
  }

  private tick(pages: number[]): void {
    this.chosen = pages;
    this.grid?.setSelection(pages, true);
  }
}
