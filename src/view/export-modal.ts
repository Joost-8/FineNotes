/**
 * The toolbar's share button: "Export", as in GoodNotes, as one PDF or as a
 * picture per page (PNG or JPG; the format control beside the actions,
 * remembered by the host). What will be exported is shown, not described:
 *
 * - **All pages** — every page in a scrollable grid, all ticked.
 * - **This page** — the page being read, large.
 * - **Choose pages** — the same grid; a tap ticks or unticks a page
 *   (shift-click ticks a span on a desktop), with Select all / None, and
 *   the choice also typed as `1-3, 5` for a long notebook. **The order the
 *   pages are ticked is the PDF's page order**; each ticked page shows its
 *   place in it. A tap on a page under All pages switches here with that
 *   page unticked.
 *
 * Pages chosen beforehand (the overview's selection) are not asked for
 * again: the dialog opens on just those pages, with only the format and
 * the switches left to choose (discussion #107, point 17).
 *
 * Previews are painted as the file will look, only for tiles near the
 * visible part of the grid, and freed again when scrolled far away: a
 * 200-page notebook must not hold 200 canvases on an iPad.
 *
 * The file is saved next to the notebook (over an existing file only when
 * its name was typed, FineNotes#318), or several pictures into a new folder
 * there; then a single file can be
 * opened in Obsidian, and any of them handed to the system share sheet.
 */

import { type App, Modal, setIcon } from "obsidian";
import { holdForHint } from "./hold-hint";
import {
  EXPORT_FORMATS,
  EXPORT_MARGINS,
  type ExportFormat,
  type ExportMargins,
  type ExportTarget,
  exportOpening,
  exportSummary,
  formatLabel,
  savedText,
} from "../export/export-choice";
import {
  type ExportScope,
  allPages,
  formatPageRange,
  parsePageRange,
  toggleSelection,
} from "../export/page-range";
import { DialogKeyboard } from "./dialog-keyboard";
import { onEnterKey } from "./enter-key";
import { releaseCanvas } from "./image-import";
import { errorMessage } from "../util/errors";
import { t } from "../i18n/translate";

export interface ExportedFiles {
  /** Vault paths saved at, one per file, in export order. */
  paths: string[];
  /** The one file's path, or the folder holding the pictures. */
  where: string;
  /** The same files, for the share sheet. */
  files: File[];
  /** Link this exact saved export as the notebook’s companion. */
  keepUpdated?: () => Promise<void>;
}

export interface ExportPdfHost {
  /** "notebook" or "page": only the wording changes. */
  noun: string;
  pageCount: number;
  /** 0-based page being read. */
  currentPage: number;
  /** A page's size in page px, for its preview's shape. */
  pageSize: (index: number) => { width: number; height: number };
  /** The note's "PDF exports" folder, or `null` when PDFs are saved next to the note. */
  folder: string | null;
  /** Pages already chosen (the overview's selection): the dialog shows only these, not the chooser. */
  chosen?: readonly number[];
  /** The format last exported in; PDF when not given. */
  format?: ExportFormat;
  /** The format control was changed: remember it. */
  setFormat?: (format: ExportFormat) => void;
  /** Paint page `index`'s preview into `canvas`, `cssWidth` CSS px wide, as it will export. */
  paintPreview: (canvas: HTMLCanvasElement, index: number, cssWidth: number) => Promise<void>;
  /** The file, or folder of pictures, the pages would be saved as; `typed` is the PDF name field. */
  targetFor: (pages: readonly number[], format: ExportFormat, typed?: string) => ExportTarget;
  /** Render and save; `onProgress` counts finished pages. Rejects with an `AbortError` when cancelled. */
  export: (
    pages: readonly number[],
    format: ExportFormat,
    onProgress: (done: number, total: number) => void,
    cancelled: () => boolean,
    typed?: string,
  ) => Promise<ExportedFiles>;
  /**
   * The PDF name last typed for this notebook ("" for none): given, the
   * dialog shows a name field while PDF is picked (FineNotes#318). A typed
   * name replaces a file of that name; left empty, the PDF gets a free name.
   */
  pdfName?: string;
  /** A PDF was saved under the name field's text: remember it ("" forgets it). */
  setPdfName?: (typed: string, file: string) => void;
  /** Open a saved file in Obsidian. */
  open: (path: string) => void;
  /**
   * Whether pages export on plain paper, their template (lines, grid, dots)
   * left out; remembered by the host, which `paintPreview` and `export` read.
   */
  plainPaper?: boolean;
  /** The template switch was flipped: remember it. Previews are painted again after. */
  setPlainPaper?: (plain: boolean) => void;
  /**
   * Whether pages export without what was written on them (#387), only the
   * PDF or paper under it. Not remembered: every export starts with them.
   */
  withoutAnnotations?: boolean;
  /**
   * The annotations switch was flipped. Given only when the notebook has a
   * PDF page; previews are painted again after.
   */
  setWithoutAnnotations?: (without: boolean) => void;
  /** Whether the cover tapes are left out of the export; remembered by the host. */
  withoutTapes?: boolean;
  /**
   * The tapes switch was flipped: remember it. Given only when the notebook
   * has a tape; previews are painted again after.
   */
  setWithoutTapes?: (without: boolean) => void;
  /** Which page margins export; remembered by the host. */
  margins?: ExportMargins;
  /**
   * The margins button was pressed: remember its new choice. Given only when
   * the notebook has a margin; previews are painted again after, and their
   * shapes follow `pageSize`.
   */
  setMargins?: (margins: ExportMargins) => void;
  /**
   * `false`: no All / This page / Choose segment; the grid opens with every
   * page ticked, and a tap unticks one (a text note, which has no page in view).
   */
  scopes?: false;
  /** `false`: pages export in their own order, ticks show no place numbers. */
  ordered?: false;
  /** `false`: no PDF / PNG / JPG control; the host exports in its one format. */
  formats?: false;
  /** The dialog's title; "Export" when not given. */
  title?: string;
}

/** The margins button's icon and name for each choice: the name is its tooltip. */
const MARGIN_LOOKS: Record<ExportMargins, { icon: string; label: string; hint: string }> = {
  all: {
    icon: "panel-right",
    get label() {
      return t("notebooks.export.margins.all");
    },
    get hint() {
      return t("notebooks.export.margins.allHint");
    },
  },
  inked: {
    icon: "panel-right-dashed",
    get label() {
      return t("notebooks.export.margins.inked");
    },
    get hint() {
      return t("notebooks.export.margins.inkedHint");
    },
  },
  none: {
    icon: "square",
    get label() {
      return t("notebooks.export.margins.none");
    },
    get hint() {
      return t("notebooks.export.margins.noneHint");
    },
  },
};

/** What each page choice does, shown on a long press (`holdForHint`). */
const SCOPE_HINTS: Record<ExportScope, string> = {
  get all() {
    return t("notebooks.export.scopeHint.all");
  },
  get current() {
    return t("notebooks.export.scopeHint.current");
  },
  get custom() {
    return t("notebooks.export.scopeHint.custom");
  },
};

/** What each format makes, shown on a long press. */
const FORMAT_HINTS: Record<ExportFormat, string> = {
  get pdf() {
    return t("notebooks.export.formatHint.pdf");
  },
  get png() {
    return t("notebooks.export.formatHint.png");
  },
  get jpg() {
    return t("notebooks.export.formatHint.jpg");
  },
};

/** Width of a page tile in the grid, CSS px; the grid fits as many per row as it can. */
const TILE_WIDTH = 112;
/** Width of the single-page preview, CSS px. */
const SINGLE_WIDTH = 260;

export class ExportPdfModal extends Modal {
  /** Not `scope`: Modal has one (Obsidian's keymap scope). */
  private pageScope: ExportScope;
  /** The ticked pages under Choose pages, in the order they will export. */
  private chosen: number[];
  /** The pages were chosen before the dialog opened: show them, do not ask again. */
  private readonly preset: boolean;
  private format: ExportFormat;
  /** Where a shift-click span starts: the last page tapped. */
  private anchor: number | null = null;
  private busy = false;
  private cancelled = false;
  private closed = false;
  private readonly keyboard: DialogKeyboard;
  private readonly scopeButtons = new Map<ExportScope, HTMLButtonElement>();
  private grid: PageGrid | null = null;
  private single: HTMLCanvasElement | null = null;

  constructor(
    app: App,
    private readonly host: ExportPdfHost,
  ) {
    super(app);
    this.keyboard = new DialogKeyboard(this.modalEl);
    const opening = exportOpening(host.chosen, host.pageCount, host.currentPage);
    this.preset = opening.preset;
    this.pageScope = opening.scope;
    this.chosen = opening.chosen;
    if (host.scopes === false && !opening.preset) {
      this.pageScope = "custom";
      this.chosen = allPages(host.pageCount);
    }
    this.format = host.format ?? "pdf";
  }

  override onOpen(): void {
    this.closed = false;
    this.modalEl.addClass("goodobsidian-export-modal", "goodobsidian-dialog");
    this.titleEl.setText(this.host.title ?? t("notebooks.export.title"));
    this.renderChoose();
  }

  override onClose(): void {
    this.closed = true;
    // A running export stops after the page it is on.
    this.cancelled = true;
    this.keyboard.end();
    this.disposePreviews();
    this.contentEl.empty();
  }

  /** The pages the current choice exports. */
  private pages(): number[] {
    if (this.pageScope === "all") return allPages(this.host.pageCount);
    if (this.pageScope === "current") return [this.host.currentPage];
    return this.host.ordered === false ? [...this.chosen].sort((a, b) => a - b) : this.chosen;
  }

  // --- Choose pages ----------------------------------------------------------

  private renderChoose(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("goodobsidian-ask");
    this.scopeButtons.clear();
    const { pageCount, currentPage } = this.host;

    if (pageCount > 1 && !this.preset && this.host.scopes !== false) {
      const seg = contentEl.createDiv({ cls: "goodobsidian-segmented goodobsidian-export-scope" });
      const scopes: ReadonlyArray<{ id: ExportScope; label: string }> = [
        { id: "all", label: t("notebooks.export.scopeAll", { count: pageCount }) },
        { id: "current", label: t("notebooks.export.scopeCurrent", { page: currentPage + 1 }) },
        { id: "custom", label: t("notebooks.export.scopeCustom") },
      ];
      for (const { id, label } of scopes) {
        const button = seg.createEl("button", { cls: "clickable-icon", text: label });
        button.addEventListener("click", () => {
          if (this.busy || this.pageScope === id) return;
          this.pageScope = id;
          sync(true);
        });
        holdForHint(button, () => SCOPE_HINTS[id]);
        this.scopeButtons.set(id, button);
      }
    }

    // Choose pages: select all / none and the typed form of the choice.
    const bar = contentEl.createDiv({ cls: "goodobsidian-export-choose" });
    const selectAll = bar.createEl("button", {
      cls: "clickable-icon",
      text: t("notebooks.export.selectAll"),
    });
    const selectNone = bar.createEl("button", {
      cls: "clickable-icon",
      text: t("notebooks.export.selectNone"),
    });
    holdForHint(selectAll, () => t("notebooks.export.selectAllHint"));
    holdForHint(selectNone, () => t("notebooks.export.selectNoneHint"));
    const field = bar.createEl("input", {
      cls: "goodobsidian-export-range",
      type: "text",
      attr: {
        placeholder: t("notebooks.export.rangePlaceholder"),
        "aria-label": t("notebooks.export.rangeLabel"),
        autocapitalize: "off",
        autocomplete: "off",
        spellcheck: "false",
        enterkeyhint: "done",
      },
    });
    this.keyboard.watch(field, bar);

    const stage = contentEl.createDiv({ cls: "goodobsidian-export-stage" });
    const summary = contentEl.createDiv({ cls: "goodobsidian-ask-note" });
    const status = contentEl.createDiv({ cls: "goodobsidian-ask-status" });
    const actions = contentEl.createDiv({ cls: "goodobsidian-ask-actions" });
    const nameField = this.nameField(actions, () => sync(false));
    const formats = this.formatControl(actions, () => sync(false));
    const notes = this.annotationsSwitch(actions);
    const template = this.templateSwitch(actions);
    const tapes = this.tapesSwitch(actions);
    const margins = this.marginsSwitch(actions);
    const cancel = actions.createEl("button", { text: t("common.cancel") });
    cancel.addEventListener("click", () => this.close());
    holdForHint(cancel, () => t("notebooks.export.cancelHint"));
    const go = actions.createEl("button", { cls: "mod-cta", text: t("notebooks.export.go") });
    holdForHint(go, () => t("notebooks.export.goHint"));

    /** A typed range that does not parse, shown instead of the summary. */
    let rangeError: string | null = null;

    const setChosen = (pages: number[], fromField = false): void => {
      this.chosen = pages;
      rangeError = null;
      if (!fromField) field.value = formatPageRange(pages);
      sync(false);
    };

    selectAll.addEventListener("click", () => setChosen(allPages(pageCount)));
    selectNone.addEventListener("click", () => setChosen([]));
    field.addEventListener("input", () => {
      if (!field.value.trim()) {
        setChosen([], true);
        return;
      }
      const parsed = parsePageRange(field.value, pageCount);
      if (parsed.ok) {
        setChosen(parsed.pages, true);
      } else {
        rangeError = parsed.error;
        sync(false);
      }
    });
    onEnterKey(field, () => field.blur());

    const onTap = (index: number, extend: boolean): void => {
      if (this.busy) return;
      if (this.pageScope === "all") {
        // Unticking a page of "all" is choosing the rest.
        this.pageScope = "custom";
        this.chosen = allPages(pageCount);
      }
      this.chosen = toggleSelection(this.chosen, index, this.anchor, extend);
      this.anchor = index;
      setChosen(this.chosen);
    };

    /** Show what the current choice exports; `scopeChanged` re-centres the view on it. */
    const sync = (scopeChanged: boolean): void => {
      for (const [id, button] of this.scopeButtons) {
        button.toggleClass("is-active", id === this.pageScope);
        button.setAttribute("aria-pressed", String(id === this.pageScope));
      }
      bar.toggleClass("is-hidden", this.pageScope !== "custom" || this.preset);
      if (this.pageScope === "custom" && document.activeElement !== field) {
        field.value = formatPageRange(this.chosen);
      }

      if (this.preset) {
        // Only the pages chosen, as they will export; nothing to tick.
        this.grid ??= new PageGrid(stage, this.host, null, this.chosen);
      } else if (this.pageScope === "current") {
        this.grid?.setHidden(true);
        this.showSingle(stage);
      } else {
        this.single?.parentElement?.addClass("is-hidden");
        if (!this.grid) this.grid = new PageGrid(stage, this.host, onTap);
        this.grid.setHidden(false);
        this.grid.setSelection(this.pages(), this.pageScope === "custom");
        if (scopeChanged) this.grid.reveal(this.pageScope === "custom" ? currentPage : 0);
      }

      const pages = this.pages();
      const n = pages.length;
      summary.toggleClass("is-error", rangeError !== null);
      if (rangeError !== null) {
        summary.setText(rangeError);
      } else if (n === 0) {
        summary.setText(t("notebooks.export.tapPages"));
      } else {
        summary.setText(
          exportSummary({
            pages,
            picked: this.pageScope === "custom",
            target: this.target(pages, nameField),
            format: this.format,
            folder: this.host.folder,
            noun: this.host.noun,
          }),
        );
      }
      nameField?.toggleClass("is-hidden", this.format !== "pdf");
      if (nameField && n > 0) {
        // The free name these pages would take: the placeholder of an empty field.
        const free = this.host.targetFor(pages, "pdf");
        nameField.placeholder = free.kind === "file" ? free.name.replace(/\.pdf$/i, "") : "";
      }
      const target = n > 0 ? this.target(pages, nameField) : null;
      const replaces = target?.kind === "file" && target.replaces === true;
      go.setText(t(replaces ? "notebooks.export.replace" : "notebooks.export.go"));
      go.disabled = n === 0 || rangeError !== null || this.busy;
      this.keyboard.update();
    };

    const run = async (): Promise<void> => {
      const pages = this.pages();
      if (pages.length === 0 || this.busy) return;
      this.busy = true;
      this.cancelled = false;
      go.disabled = true;
      contentEl.addClass("is-busy");
      for (const button of this.scopeButtons.values()) button.disabled = true;
      for (const button of formats) button.disabled = true;
      if (notes) notes.disabled = true;
      if (template) template.disabled = true;
      if (tapes) tapes.disabled = true;
      if (margins) margins.disabled = true;
      if (nameField) nameField.disabled = true;
      status.removeClass("is-error");
      try {
        const saved = await this.host.export(
          pages,
          this.format,
          (done, total) => {
            if (this.closed) return;
            status.setText(
              done < total
                ? t("notebooks.export.rendering", { page: done + 1, total })
                : t("notebooks.export.saving"),
            );
          },
          () => this.cancelled,
          this.typed(nameField),
        );
        if (this.format === "pdf" && nameField && saved.paths.length === 1) {
          this.host.setPdfName?.(nameField.value, saved.paths[0]);
        }
        if (this.closed) return;
        this.renderDone(saved);
      } catch (error) {
        if (this.closed || (error instanceof DOMException && error.name === "AbortError")) return;
        this.busy = false;
        contentEl.removeClass("is-busy");
        status.addClass("is-error");
        status.setText(errorMessage(error));
        for (const button of this.scopeButtons.values()) button.disabled = false;
        for (const button of formats) button.disabled = false;
        if (notes) notes.disabled = false;
        if (template) template.disabled = false;
        if (tapes) tapes.disabled = false;
        if (margins) margins.disabled = false;
        if (nameField) nameField.disabled = false;
        sync(false);
      }
    };
    go.addEventListener("click", () => void run());
    sync(true);
  }

  /** The name field's text while PDF is picked; nothing for pictures. */
  private typed(field: HTMLInputElement | null): string | undefined {
    return field && this.format === "pdf" ? field.value : undefined;
  }

  private target(pages: readonly number[], field: HTMLInputElement | null): ExportTarget {
    return this.host.targetFor(pages, this.format, this.typed(field));
  }

  /**
   * The PDF's name (FineNotes#318), when the host remembers one: empty, the
   * export takes the free name shown as the placeholder (kept current by
   * `sync`); a typed name may replace the file this notebook's export wrote
   * under it (the button then says so). `changed` runs on every keystroke.
   */
  private nameField(parent: HTMLElement, changed: () => void): HTMLInputElement | null {
    if (this.host.pdfName === undefined || this.host.formats === false) return null;
    const field = parent.createEl("input", {
      cls: "goodobsidian-export-name",
      type: "text",
      attr: {
        "aria-label": t("notebooks.export.nameLabel"),
        autocomplete: "off",
        spellcheck: "false",
        enterkeyhint: "done",
      },
    });
    field.value = this.host.pdfName;
    field.addEventListener("input", changed);
    onEnterKey(field, () => field.blur());
    this.keyboard.watch(field, field);
    return field;
  }

  /**
   * PDF / PNG / JPG, at the start of the actions: one PDF, or a picture of
   * each page. `changed` runs after a pick, for the summary to follow.
   */
  private formatControl(parent: HTMLElement, changed: () => void): HTMLButtonElement[] {
    if (this.host.formats === false) return [];
    const seg = parent.createDiv({
      cls: "goodobsidian-segmented goodobsidian-export-format",
      attr: { role: "group", "aria-label": t("notebooks.export.format") },
    });
    const show = (): void => {
      buttons.forEach((button, i) => {
        const on = EXPORT_FORMATS[i] === this.format;
        button.toggleClass("is-active", on);
        button.setAttribute("aria-pressed", String(on));
      });
    };
    const buttons = EXPORT_FORMATS.map((format) => {
      const button = seg.createEl("button", { cls: "clickable-icon", text: formatLabel(format) });
      holdForHint(button, () => FORMAT_HINTS[format]);
      button.addEventListener("click", () => {
        if (this.busy || this.format === format) return;
        this.format = format;
        this.host.setFormat?.(format);
        show();
        changed();
      });
      return button;
    });
    show();
    return buttons;
  }

  /**
   * The annotations switch, beside the actions, only in a notebook with a PDF
   * page: a pen icon, lit while pages export with what was written on them,
   * off for the PDF alone (#387). The previews follow at once.
   */
  private annotationsSwitch(parent: HTMLElement): HTMLButtonElement | null {
    const set = this.host.setWithoutAnnotations;
    if (!set) return null;
    let without = this.host.withoutAnnotations === true;
    const button = parent.createEl("button", {
      cls: "clickable-icon goodobsidian-export-annotations",
      attr: { "aria-label": t("notebooks.export.annotations") },
    });
    setIcon(button, "pen-line");
    holdForHint(button, () =>
      without ? t("notebooks.export.annotationsOffHint") : t("notebooks.export.annotationsHint"),
    );
    const show = (): void => {
      button.toggleClass("is-active", !without);
      button.setAttribute("aria-pressed", String(!without));
    };
    show();
    button.addEventListener("click", () => {
      if (this.busy) return;
      without = !without;
      show();
      set(without);
      this.repaintPreviews();
    });
    return button;
  }

  /**
   * The template switch, beside the actions: a grid icon, lit while pages
   * export with their template (lines, grid, dots) and plain without. The
   * previews follow at once. `null` when the host remembers no such choice.
   */
  private templateSwitch(parent: HTMLElement): HTMLButtonElement | null {
    const set = this.host.setPlainPaper;
    if (!set) return null;
    let plain = this.host.plainPaper === true;
    const button = parent.createEl("button", {
      cls: "clickable-icon goodobsidian-export-template",
      attr: { "aria-label": t("notebooks.export.template") },
    });
    setIcon(button, "grid");
    holdForHint(button, () =>
      plain ? t("notebooks.export.templatePlainHint") : t("notebooks.export.templateHint"),
    );
    const show = (): void => {
      button.toggleClass("is-active", !plain);
      button.setAttribute("aria-pressed", String(!plain));
    };
    show();
    button.addEventListener("click", () => {
      if (this.busy) return;
      plain = !plain;
      show();
      set(plain);
      this.repaintPreviews();
    });
    return button;
  }

  /**
   * The cover tapes switch, beside the actions: the tape icon, lit while the
   * tapes export as they are and off to leave them out. The previews follow
   * at once. `null` when the notebook has no tape.
   */
  private tapesSwitch(parent: HTMLElement): HTMLButtonElement | null {
    const set = this.host.setWithoutTapes;
    if (!set) return null;
    let without = this.host.withoutTapes === true;
    const button = parent.createEl("button", {
      cls: "clickable-icon goodobsidian-export-tapes",
      attr: { "aria-label": t("notebooks.export.tapes") },
    });
    setIcon(button, "bandage");
    holdForHint(button, () =>
      without ? t("notebooks.export.tapesOffHint") : t("notebooks.export.tapesHint"),
    );
    const show = (): void => {
      button.toggleClass("is-active", !without);
      button.setAttribute("aria-pressed", String(!without));
    };
    show();
    button.addEventListener("click", () => {
      if (this.busy) return;
      without = !without;
      show();
      set(without);
      this.repaintPreviews();
    });
    return button;
  }

  /**
   * The margins button, beside the actions, only in a notebook with margins:
   * each press steps on, all margins, only those with ink, none, and round
   * again; its icon and tooltip say which, lit while any margin exports.
   */
  private marginsSwitch(parent: HTMLElement): HTMLButtonElement | null {
    const set = this.host.setMargins;
    if (!set) return null;
    let margins = this.host.margins ?? "all";
    const button = parent.createEl("button", { cls: "clickable-icon goodobsidian-export-margins" });
    holdForHint(button, () => MARGIN_LOOKS[margins].hint);
    const show = (): void => {
      const look = MARGIN_LOOKS[margins];
      setIcon(button, look.icon);
      button.setAttribute("aria-label", look.label);
      button.toggleClass("is-active", margins !== "none");
    };
    show();
    button.addEventListener("click", () => {
      if (this.busy) return;
      margins = EXPORT_MARGINS[(EXPORT_MARGINS.indexOf(margins) + 1) % EXPORT_MARGINS.length];
      show();
      set(margins);
      this.repaintPreviews();
    });
    return button;
  }

  /** Paint every preview again, as the pages now export. */
  private repaintPreviews(): void {
    this.grid?.repaint();
    if (this.single) {
      const index = this.host.currentPage;
      void this.host.paintPreview(this.single, index, SINGLE_WIDTH).catch(() => undefined);
    }
  }

  /** The page being read, large. Painted once. */
  private showSingle(stage: HTMLElement): void {
    if (this.single) {
      this.single.parentElement?.removeClass("is-hidden");
      return;
    }
    const index = this.host.currentPage;
    const wrap = stage.createDiv({ cls: "goodobsidian-export-single" });
    const frame = wrap.createDiv({ cls: "goodobsidian-thumb-frame" });
    frame.setCssStyles({ aspectRatio: aspectOf(this.host.pageSize(index)) });
    const canvas = frame.createEl("canvas", { cls: "goodobsidian-thumb-canvas" });
    wrap.createDiv({
      cls: "goodobsidian-thumb-number",
      text: t("notebooks.export.page", { page: index + 1 }),
    });
    this.single = canvas;
    void this.host.paintPreview(canvas, index, SINGLE_WIDTH).catch(() => undefined);
  }

  private disposePreviews(): void {
    this.grid?.destroy();
    this.grid = null;
    if (this.single) releaseCanvas(this.single);
    this.single = null;
  }

  // --- Saved -----------------------------------------------------------------

  private renderDone(saved: ExportedFiles): void {
    this.busy = false;
    this.keyboard.end();
    this.disposePreviews();
    const { contentEl } = this;
    contentEl.empty();
    contentEl.removeClass("is-busy");
    contentEl.createDiv({
      cls: "goodobsidian-export-done",
      text: savedText(saved.paths, saved.where),
    });
    const status = contentEl.createDiv({ cls: "goodobsidian-ask-status" });
    const actions = contentEl.createDiv({ cls: "goodobsidian-ask-actions" });

    // Keep updated: this PDF becomes the notebook's companion. An icon, its
    // words in the label, so a long language does not push the row; done, it
    // keeps its place as a check mark.
    const keepUpdated = saved.keepUpdated;
    if (keepUpdated) {
      const keep = actions.createEl("button", {
        cls: "clickable-icon goodobsidian-export-keep",
        attr: { type: "button", "aria-label": t("notebooks.companion.keepUpdated") },
      });
      setIcon(keep, "link");
      keep.addEventListener("click", () => {
        keep.disabled = true;
        status.removeClass("is-error");
        status.setText("");
        void keepUpdated()
          .then(() => {
            if (this.closed) return;
            setIcon(keep, "check");
            keep.addClass("is-active");
            keep.setAttribute("aria-label", t("notebooks.companion.keptUpdated"));
          })
          .catch((error: unknown) => {
            if (this.closed) return;
            keep.disabled = false;
            status.addClass("is-error");
            status.setText(errorMessage(error));
          });
      });
    }

    if (canShareFiles(saved.files)) {
      // A fresh tap: the share sheet needs a user gesture, which the export's
      // own tap has long since spent.
      const share = actions.createEl("button", { text: t("notebooks.export.share") });
      share.addEventListener("click", () => {
        const one = saved.files.length === 1 ? { title: saved.files[0].name } : {};
        navigator.share({ files: saved.files, ...one }).catch((error: unknown) => {
          // Dismissing the sheet rejects with AbortError; that is not a failure.
          if (error instanceof DOMException && error.name === "AbortError") return;
          status.addClass("is-error");
          status.setText(errorMessage(error));
        });
      });
    }
    // A folder of pictures has no one file to open.
    if (saved.paths.length === 1) {
      const open = actions.createEl("button", { text: t("notebooks.export.open") });
      open.addEventListener("click", () => {
        this.close();
        this.host.open(saved.paths[0]);
      });
    }
    const done = actions.createEl("button", { cls: "mod-cta", text: t("common.done") });
    done.addEventListener("click", () => this.close());
  }
}

// --- The page grid -------------------------------------------------------------

interface Tile {
  /** The page it shows, 0-based. */
  page: number;
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  /** Near the visible part of the grid: keep it painted. */
  near: boolean;
  painted: boolean;
}

/**
 * Every page as a tile, like the page sidebar's thumbnails, in a grid that
 * scrolls; or, without `onTap`, only `only`'s pages in their order, to be
 * looked at, not ticked. Tiles are painted one at a time while near the visible part and
 * freed when scrolled well away; their frames keep the page's shape either
 * way, so freeing one never moves the grid.
 */
class PageGrid {
  private readonly el: HTMLElement;
  private readonly tiles: Tile[] = [];
  private readonly observer: IntersectionObserver;
  private painting = false;
  private destroyed = false;

  constructor(
    parent: HTMLElement,
    private readonly host: ExportPdfHost,
    onTap: ((index: number, extend: boolean) => void) | null,
    only?: readonly number[],
  ) {
    this.el = parent.createDiv({ cls: "goodobsidian-export-grid" });
    this.el.toggleClass("is-unordered", host.ordered === false);
    this.el.setAttribute("aria-label", t("notebooks.export.pages"));
    if (onTap) {
      this.el.setAttribute("role", "listbox");
      this.el.setAttribute("aria-multiselectable", "true");
    } else {
      this.el.setAttribute("role", "list");
      this.el.addClass("is-shown");
    }
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const tile = this.tiles.find((t) => t.root === entry.target);
          if (!tile) continue;
          tile.near = entry.isIntersecting;
          if (!tile.near && tile.painted) {
            releaseCanvas(tile.canvas);
            tile.painted = false;
          }
        }
        void this.paintNear();
      },
      { root: this.el, rootMargin: "300px 0px" },
    );

    for (const index of only ?? allPages(host.pageCount)) {
      const root = this.el.createDiv({ cls: "goodobsidian-thumb goodobsidian-export-tile" });
      const label = t("notebooks.export.page", { page: index + 1 });
      let frame: HTMLElement;
      if (onTap) {
        if (index === host.currentPage) root.addClass("is-current");
        // `clickable-icon`: Obsidian restyles every other button (and pads it
        // 20 px on iPad).
        frame = root.createEl("button", {
          cls: "goodobsidian-thumb-frame clickable-icon",
          attr: { role: "option", "aria-label": label },
        });
        frame.addEventListener("click", (event) => onTap(index, event.shiftKey));
      } else {
        root.setAttribute("role", "listitem");
        frame = root.createDiv({ cls: "goodobsidian-thumb-frame", attr: { "aria-label": label } });
      }
      frame.setCssStyles({ aspectRatio: aspectOf(host.pageSize(index)) });
      const canvas = frame.createEl("canvas", { cls: "goodobsidian-thumb-canvas" });
      if (onTap) {
        const check = frame.createSpan({ cls: "goodobsidian-export-check" });
        setIcon(check.createSpan({ cls: "goodobsidian-export-check-icon" }), "check");
        check.createSpan({ cls: "goodobsidian-export-order" });
      }
      root.createDiv({ cls: "goodobsidian-thumb-number", text: String(index + 1) });
      this.tiles.push({ page: index, root, canvas, near: false, painted: false });
      this.observer.observe(root);
    }
  }

  setHidden(hidden: boolean): void {
    this.el.toggleClass("is-hidden", hidden);
  }

  /**
   * Tick the pages in `order`. While `choosing`, each shows its place in
   * the PDF (1, 2, 3…) and the others an empty circle; otherwise a tick.
   */
  setSelection(order: readonly number[], choosing: boolean): void {
    this.el.toggleClass("is-choosing", choosing);
    // Pages that export in their own order are ticked, not numbered.
    const numbered = choosing && this.host.ordered !== false;
    const place = new Map(order.map((page, i) => [page, i + 1]));
    this.tiles.forEach((tile) => {
      const index = tile.page;
      const at = place.get(index);
      tile.root.toggleClass("is-selected", at !== undefined);
      const frame = tile.root.querySelector("button");
      frame?.setAttribute("aria-selected", String(at !== undefined));
      frame?.setAttribute(
        "aria-label",
        at !== undefined && numbered
          ? t("notebooks.export.pageAs", { page: index + 1, at })
          : t("notebooks.export.page", { page: index + 1 }),
      );
      const label = tile.root.querySelector(".goodobsidian-export-order");
      if (label) label.textContent = at !== undefined && numbered ? String(at) : "";
    });
  }

  /** Scroll the grid (only the grid) so page `index` is in view. */
  reveal(index: number): void {
    const tile = this.tiles.find((t) => t.page === index);
    if (!tile) return;
    const box = this.el.getBoundingClientRect();
    const at = tile.root.getBoundingClientRect();
    if (at.top < box.top || at.bottom > box.bottom) {
      this.el.scrollTop += at.top - box.top - (box.height - at.height) / 2;
    }
  }

  /** Paint the tiles near the view again (the export's look changed); the rest when they near it. */
  repaint(): void {
    // A tile being painted now is found unpainted again when its paint ends.
    for (const tile of this.tiles) {
      tile.painted = false;
      // A page can change shape (its margins left out).
      tile.canvas.parentElement?.setCssStyles({
        aspectRatio: aspectOf(this.host.pageSize(tile.page)),
      });
    }
    void this.paintNear();
  }

  destroy(): void {
    this.destroyed = true;
    this.observer.disconnect();
    for (const tile of this.tiles) releaseCanvas(tile.canvas);
  }

  /** Paint the tiles near the view, nearest the top first, one at a time. */
  private async paintNear(): Promise<void> {
    if (this.painting) return;
    this.painting = true;
    try {
      for (;;) {
        if (this.destroyed) return;
        const tile = this.tiles.find((t) => t.near && !t.painted);
        if (!tile) return;
        tile.painted = true;
        try {
          await this.host.paintPreview(tile.canvas, tile.page, TILE_WIDTH);
        } catch {
          // A page that cannot be previewed stays blank; the export says why.
        }
        // Scrolled away (or closed) while painting: give the memory back.
        if (!tile.near || this.destroyed) {
          releaseCanvas(tile.canvas);
          tile.painted = false;
        }
      }
    } finally {
      this.painting = false;
    }
  }
}

function aspectOf(size: { width: number; height: number }): string {
  return size.width > 0 && size.height > 0 ? `${size.width} / ${size.height}` : "1 / 1.414";
}

/** Whether the platform's share sheet takes these files; there may be none. */
function canShareFiles(files: File[]): boolean {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
    return false;
  }
  try {
    return files.length > 0 && navigator.canShare({ files });
  } catch {
    return false;
  }
}
