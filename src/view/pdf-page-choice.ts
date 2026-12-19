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
import { onEnterKey } from "./enter-key";
import { PageGrid } from "./page-grid";
import { PdfPreviews } from "./pdf-pages";

/** The PDF's pages to look at: their shapes, and a painter (`PdfPreviews`). */
export interface PdfPagePreviews {
  sizes: ReadonlyArray<{ width: number; height: number }>;
  paint: (canvas: HTMLCanvasElement, index: number, cssWidth: number) => Promise<void>;
  /** Let the PDF go until a page is drawn again. */
  release: () => void;
}

/** The previews of the PDF in `bytes`; nothing is opened until a page is drawn. */
export function pdfPagePreviews(
  bytes: ArrayBuffer,
  sizes: PdfPagePreviews["sizes"],
  label: string,
): PdfPagePreviews {
  const { paint, release } = new PdfPreviews(bytes, label);
  return { sizes, paint, release };
}

export class PdfPageChoice {
  private readonly el: HTMLElement;
  private readonly field: HTMLInputElement;
  private grid: PageGrid | null = null;
  /** The ticked pages, 0-based, in the order they are added. */
  private chosen: number[] = [];
  /** Where a shift-click span starts: the last page tapped. */
  private anchor: number | null = null;
  private locked = false;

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
    onEnterKey(this.field, () => this.field.blur());
    keyboard.watch(this.field, bar);
    this.el.toggleClass("is-hidden", true);
  }

  /** Shown while Selected pages is the choice; the pages are drawn from then on. */
  show(shown: boolean): void {
    this.el.toggleClass("is-hidden", !shown);
    const { previews } = this;
    if (!shown) previews?.release();
    if (!shown || this.grid || !previews) return;
    this.grid = new PageGrid(
      this.el,
      {
        pageCount: this.total,
        pageSize: (index) => previews.sizes[index],
        paintPreview: (canvas, index, width) =>
          this.locked
            ? Promise.reject(new Error("importing"))
            : previews.paint(canvas, index, width),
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

  /**
   * While the pages are arranged and saved: no more choosing, and the
   * previews' copy of the PDF is let go (a textbook is held once, not twice).
   */
  lock(locked: boolean): void {
    this.locked = locked;
    this.el.toggleClass("is-busy", locked);
    this.field.disabled = locked;
    if (locked) this.previews?.release();
    else this.grid?.repaint();
  }

  destroy(): void {
    this.grid?.destroy();
    this.grid = null;
    this.previews?.release();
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
