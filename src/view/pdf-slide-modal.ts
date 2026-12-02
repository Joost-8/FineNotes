/**
 * "Import PDF slides" dialog: turns a PDF's pages into slide images placed on
 * FineNotes paper with live sizing and direct drag-to-align positioning using
 * FineNotes' own alignment snap guides (`src/canvas/align-snap.ts`).
 *
 * Reuses the New notebook dialog's sticky header, section framing, PaperControls,
 * TemplateGrid, and DialogKeyboard so it looks and behaves like a native FineNotes
 * sheet on macOS, Windows, and iPadOS.
 */

import {
  type App,
  Modal,
  Notice,
  Platform,
  Setting,
  type TFile,
  normalizePath,
  setIcon,
} from "obsidian";
import {
  ALIGN_GUIDE_OVERSHOOT_PX,
  ALIGN_SNAP_PX,
  type AlignBox,
  type AlignResult,
  alignMove,
} from "../canvas/align-snap";
import { allPages, parsePageRange } from "../export/page-range";
import { t, tn } from "../i18n/translate";
import { resolveAttachmentFolder } from "../model/attachment-folders";
import {
  type AttachmentFolders,
  type InkDocument,
  type Ruling,
  isCoverRuling,
} from "../model/document";
import {
  type NotebookChoices,
  joinVaultPath,
  notebookBaseName,
  sanitizeFileName,
} from "../model/new-notebook";
import {
  DEFAULT_SLIDE_LAYOUT,
  SLIDE_MAX_PAGES,
  SLIDE_WIDTH_MAX,
  SLIDE_WIDTH_MIN,
  type SlideLayout,
  type SlidePlacement,
  buildSlideNotebook,
  slideAlignFromPosition,
  slidePlacement,
} from "../model/slide-layout";
import { sizeGeometry, templateBackdrop } from "../model/templates";
import { errorMessage } from "../util/errors";
import { DialogKeyboard } from "./dialog-keyboard";
import { onEnterKey } from "./enter-key";
import { winOf } from "./host-window";
import { releaseCanvas } from "./image-import";
import { measurePdfPages } from "./pdf-pages";
import {
  PdfSlidePreviewer,
  SlideImportCancelled,
  renderAndSavePdfSlides,
  trashCreatedFiles,
} from "./pdf-slides";
import { dragRange } from "./range-drag";
import { syncRangeFill } from "./range-fill";
import { PaperControls, TemplateGrid, paintTemplatePreview } from "./template-picker";

/** Preview width of template cards in the grid, CSS px (matches NewNotebookModal). */
const TEMPLATE_PREVIEW_WIDTH = 72;
/** Maximum width of the interactive slide-page preview, CSS px. */
const LIVE_PREVIEW_MAX_WIDTH = 260;
/** Maximum height of the interactive slide-page preview, CSS px. */
const LIVE_PREVIEW_MAX_HEIGHT = 260;
/** Minimum touch hit box for dragging a slide on narrow previews, CSS px. */
const MIN_DRAG_HIT_CSS_PX = 44;
/** Extra hit margin outside the rendered slide rectangle, CSS px. */
const DRAG_HIT_PAD_CSS_PX = 18;

export interface PdfSlideImportResult {
  choices: NotebookChoices;
  layout: SlideLayout;
  /** 0-based PDF page indices to import, in order. */
  pages: number[];
}

export interface PdfSlideImportOptions {
  /** Base title of the PDF being imported (shown in the preview caption). */
  title: string;
  /** Raw PDF bytes used to render the first selected slide in the preview. */
  bytes: ArrayBuffer;
  /** Measured PDF page sizes in points, one per page. */
  sizes: ReadonlyArray<{ width: number; height: number }>;
  /** Initial paper/size/orientation choices (from the user's last notebook). */
  choices: NotebookChoices;
  onImport: (result: PdfSlideImportResult, disposed?: Promise<void>) => void;
}

interface DragState {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startBox: AlignBox;
  placement: SlidePlacement;
}

export class PdfSlideImportModal extends Modal {
  private readonly choices: NotebookChoices;
  private readonly layout: SlideLayout = { ...DEFAULT_SLIDE_LAYOUT };
  private pageScope: "all" | "selected" = "all";
  private rangeText = "";
  private submitted = false;

  private importButton: HTMLButtonElement | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private paperCacheCanvas: HTMLCanvasElement | null = null;
  private paperCacheKey = "";
  private previewMeta: HTMLElement | null = null;
  private previewHint: HTMLElement | null = null;
  private resetButton: HTMLButtonElement | null = null;
  private sizeReadout: HTMLElement | null = null;
  private rangeRow: HTMLElement | null = null;
  private rangeInput: HTMLInputElement | null = null;
  private rangeError: HTMLElement | null = null;
  private guideProbe: HTMLElement | null = null;
  private grid: TemplateGrid | null = null;

  private previewer: PdfSlidePreviewer | null = null;
  private previewDispose: Promise<void> = Promise.resolve();
  private previewUrl: string | null = null;
  private previewImage: HTMLImageElement | null = null;
  private previewPageIndex = -1;
  private previewToken = 0;
  private previewTimer = 0;
  private paintFrame = 0;
  private revealTimer = 0;
  private guideColor: string | null = null;

  private drag: DragState | null = null;
  private activeGuides: AlignResult | null = null;

  private keyboard: DialogKeyboard | null = null;
  private closeWatch: MutationObserver | null = null;

  constructor(
    app: App,
    private readonly options: PdfSlideImportOptions,
  ) {
    super(app);
    this.pageScope = options.sizes.length > SLIDE_MAX_PAGES ? "selected" : "all";
    this.choices = {
      ...options.choices,
      type: "notebook",
      cover: "none",
      ruling: isCoverRuling(options.choices.ruling) ? "ruled-wide" : options.choices.ruling,
    };
  }

  override onOpen(): void {
    this.modalEl.addClass(
      "goodobsidian-newnb-modal",
      "goodobsidian-slide-import-modal",
      "goodobsidian-dialog",
    );
    this.removeCloseButton();
    this.closeWatch?.disconnect();
    this.closeWatch = new MutationObserver(() => this.removeCloseButton());
    this.closeWatch.observe(this.modalEl, { childList: true });

    this.keyboard = new DialogKeyboard(this.modalEl);
    this.previewer = new PdfSlidePreviewer(this.options.bytes);
    this.previewDispose = Promise.resolve();
    this.guideColor = null;

    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("goodobsidian-newnb", "goodobsidian-slide-import");

    this.buildHeader(contentEl.createDiv({ cls: "goodobsidian-newnb-header" }));
    const body = contentEl.createDiv({ cls: "goodobsidian-newnb-body" });
    this.buildTop(body);
    this.buildPaper(body);

    this.repaintTemplates();
    this.syncSelection(true);
    this.repaintPreview();
  }

  override onClose(): void {
    this.previewToken++;
    window.clearTimeout(this.previewTimer);
    this.previewTimer = 0;
    this.clearRevealTimer();
    if (this.paintFrame) {
      winOf(this.modalEl).cancelAnimationFrame(this.paintFrame);
      this.paintFrame = 0;
    }
    this.drag = null;
    this.activeGuides = null;
    this.closeWatch?.disconnect();
    this.closeWatch = null;
    this.rangeInput?.blur?.();
    this.keyboard?.end();
    this.keyboard = null;
    this.previewDispose = this.previewer?.dispose() ?? Promise.resolve();
    this.previewer = null;
    this.guideColor = null;
    this.guideProbe = null;
    this.revokePreview();
    if (this.previewCanvas) {
      releaseCanvas(this.previewCanvas);
      this.previewCanvas = null;
    }
    if (this.paperCacheCanvas) {
      releaseCanvas(this.paperCacheCanvas);
      this.paperCacheCanvas = null;
    }
    this.paperCacheKey = "";
    this.importButton = null;
    this.previewMeta = null;
    this.previewHint = null;
    this.resetButton = null;
    this.sizeReadout = null;
    this.rangeRow = null;
    this.rangeInput = null;
    this.rangeError = null;
    this.grid = null;
    this.contentEl.empty();
  }

  private removeCloseButton(): void {
    const selector = ":scope > .modal-close-button, :scope > .modal-header-button";
    for (const el of Array.from(this.modalEl.querySelectorAll(selector))) el.remove();
  }

  private buildHeader(header: HTMLElement): void {
    const submit = header.createEl("button", {
      cls: "mod-cta clickable-icon",
      text: t("notebooks.slideImport.import"),
      attr: { type: "button" },
    });
    submit.addEventListener("click", () => this.submit());
    this.importButton = submit;

    header.createDiv({
      cls: "goodobsidian-newnb-heading",
      text: t("notebooks.slideImport.heading"),
    });

    const close = header.createEl("button", {
      cls: "goodobsidian-newnb-close clickable-icon",
      attr: { type: "button", "aria-label": t("common.close") },
    });
    setIcon(close, "x");
    close.addEventListener("click", () => {
      this.rangeInput?.blur?.();
      this.keyboard?.end();
      this.close();
    });
  }

  private buildTop(body: HTMLElement): void {
    const top = body.createDiv({ cls: "goodobsidian-slide-import-top" });

    const previewWrap = top.createDiv({ cls: "goodobsidian-slide-import-preview" });
    this.guideProbe = previewWrap.createSpan({
      cls: "goodobsidian-slide-import-guide-color",
      attr: { "aria-hidden": "true" },
    });
    const canvas = previewWrap.createEl("canvas", {
      cls: "goodobsidian-slide-import-canvas",
    });
    this.previewCanvas = canvas;
    this.bindPreviewDrag(canvas);
    this.previewMeta = previewWrap.createDiv({ cls: "goodobsidian-slide-import-meta" });

    const actions = previewWrap.createDiv({ cls: "goodobsidian-slide-import-actions" });
    this.previewHint = actions.createSpan({ cls: "goodobsidian-slide-import-hint" });
    const reset = actions.createEl("button", {
      cls: "goodobsidian-slide-import-reset clickable-icon",
      text: t("notebooks.slideImport.reset"),
      attr: { type: "button" },
    });
    reset.addEventListener("click", () => this.resetAlignment());
    this.resetButton = reset;

    const controls = top.createDiv({ cls: "goodobsidian-slide-import-controls" });
    this.buildControls(controls);
  }

  private buildControls(container: HTMLElement): void {
    const pageCount = this.options.sizes.length;

    if (pageCount > 1) {
      // Omit "All pages" above SLIDE_MAX_PAGES so users are never offered a disallowed option.
      if (pageCount <= SLIDE_MAX_PAGES) {
        new Setting(container).setName(t("notebooks.slideImport.pages")).addDropdown((dropdown) =>
          dropdown
            .addOption("all", t("notebooks.slideImport.allPages"))
            .addOption("selected", t("notebooks.slideImport.selectedPages"))
            .setValue(this.pageScope)
            .onChange((value) => {
              this.pageScope = value === "selected" ? "selected" : "all";
              this.syncSelection();
              if (this.pageScope === "selected" && !Platform.isMobile) {
                this.rangeInput?.focus?.({ preventScroll: true });
              }
            }),
        );
      }

      const rangeSetting = new Setting(container).setName(t("notebooks.slideImport.pageRange"));
      if (pageCount > SLIDE_MAX_PAGES) {
        rangeSetting.setDesc(
          t("notebooks.slideImport.rangeLimit", { max: SLIDE_MAX_PAGES, total: pageCount }),
        );
      }
      this.rangeRow = rangeSetting.settingEl;
      this.rangeRow.addClass("goodobsidian-slide-import-range");
      rangeSetting.addText((text) => {
        text
          .setPlaceholder(t("notebooks.slideImport.pageRangePlaceholder"))
          .setValue(this.rangeText)
          .onChange((value) => {
            this.rangeText = value;
            this.syncSelection();
          });
        text.inputEl.setAttribute("inputmode", "text");
        text.inputEl.setAttribute("autocapitalize", "off");
        text.inputEl.setAttribute("autocomplete", "off");
        text.inputEl.setAttribute("spellcheck", "false");
        text.inputEl.setAttribute("enterkeyhint", "done");
        this.rangeInput = text.inputEl;
        text.inputEl.addEventListener("focus", () => this.scheduleRevealRangeRow());
        text.inputEl.addEventListener("blur", () => this.clearRevealTimer());
        onEnterKey(text.inputEl, () => text.inputEl.blur());
      });

      this.rangeError = rangeSetting.descEl.createDiv({
        cls: "goodobsidian-field-error is-hidden",
        attr: { role: "alert" },
      });
      if (this.rangeInput) {
        this.keyboard?.watch(this.rangeInput, rangeSetting.settingEl, this.rangeError);
      }
    }

    const sizeSetting = new Setting(container).setName(t("notebooks.slideImport.slideWidth"));
    sizeSetting.settingEl.addClass("goodobsidian-slide-import-size");
    const track = sizeSetting.controlEl.createDiv({ cls: "goodobsidian-width-slider" });
    const slider = track.createEl("input", {
      cls: "goodobsidian-width-range",
      type: "range",
      attr: {
        min: String(SLIDE_WIDTH_MIN),
        max: String(SLIDE_WIDTH_MAX),
        step: "1",
        value: String(this.layout.widthPercent),
      },
    });
    slider.value = String(this.layout.widthPercent);
    slider.setAttribute("aria-label", t("notebooks.slideImport.slideWidth"));
    dragRange(slider);
    syncRangeFill(slider);
    slider.addEventListener("input", () => {
      const parsed = Number(slider.value);
      if (!Number.isFinite(parsed)) return;
      syncRangeFill(slider);
      const next = Math.min(SLIDE_WIDTH_MAX, Math.max(SLIDE_WIDTH_MIN, Math.round(parsed)));
      if (this.layout.widthPercent === next) return;
      this.layout.widthPercent = next;
      this.sizeReadout?.setText(`${next} %`);
      this.scheduleRepaint();
    });
    this.sizeReadout = sizeSetting.controlEl.createSpan({
      cls: "goodobsidian-slide-import-size-value",
      text: `${this.layout.widthPercent} %`,
    });
  }

  private buildPaper(body: HTMLElement): void {
    const section = body.createDiv({ cls: "goodobsidian-newnb-section" });
    section.createDiv({
      cls: "goodobsidian-newnb-section-title",
      text: t("notebooks.newNotebook.paper"),
    });
    const controls = section.createDiv({ cls: "goodobsidian-templates-controls" });
    new PaperControls(controls, {
      keepSize: false,
      sizeId: this.choices.size,
      color: this.choices.paper,
      landscape: this.choices.landscape,
      onChange: (state) => {
        this.choices.size = state.sizeId;
        this.choices.paper = state.color;
        this.choices.landscape = state.landscape;
        this.paperCacheKey = "";
        this.repaintTemplates();
        this.repaintPreview();
      },
    });
    this.grid = new TemplateGrid(section, {
      selected: this.choices.ruling,
      previewWidth: TEMPLATE_PREVIEW_WIDTH,
      onSelect: (ruling: Ruling) => {
        this.choices.ruling = ruling;
        this.paperCacheKey = "";
        this.repaintPreview();
      },
    });
    this.grid.el.addClass("is-inline");
  }

  private bindPreviewDrag(canvas: HTMLCanvasElement): void {
    const endDrag = (event: PointerEvent): void => {
      if (!this.drag || event.pointerId !== this.drag.pointerId) return;
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      this.drag = null;
      this.activeGuides = null;
      canvas.removeClass("is-dragging");
      this.scheduleRepaint();
    };

    canvas.addEventListener("pointerdown", (event) => {
      if (this.drag) return;
      if (event.button !== 0 && event.pointerType === "mouse") return;
      const { placement } = this.currentPreviewMetrics();
      const { geometry, image: img, margin } = placement;
      const slackX = Math.max(0, geometry.width - margin * 2 - img.w);
      const slackY = Math.max(0, geometry.height - margin * 2 - img.h);
      if (slackX === 0 && slackY === 0) return;
      const rect = canvas.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) return;

      const pageX = ((event.clientX - rect.left) / rect.width) * geometry.width;
      const pageY = ((event.clientY - rect.top) / rect.height) * geometry.height;
      // Compute grab padding in screen CSS px so small thumbnails stay >= 44 px tall/wide on touch.
      const cssPerPageX = rect.width / geometry.width;
      const cssPerPageY = rect.height / geometry.height;
      const padX =
        Math.max(DRAG_HIT_PAD_CSS_PX, (MIN_DRAG_HIT_CSS_PX - img.w * cssPerPageX) / 2) /
        cssPerPageX;
      const padY =
        Math.max(DRAG_HIT_PAD_CSS_PX, (MIN_DRAG_HIT_CSS_PX - img.h * cssPerPageY) / 2) /
        cssPerPageY;
      if (
        pageX < img.x - padX ||
        pageX > img.x + img.w + padX ||
        pageY < img.y - padY ||
        pageY > img.y + img.h + padY
      ) {
        return;
      }

      event.preventDefault();
      this.guideColor = this.resolveGuideColor(canvas);
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or detached pointer events may not support capture.
      }
      canvas.addClass("is-dragging");
      this.drag = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startBox: {
          minX: img.x,
          minY: img.y,
          maxX: img.x + img.w,
          maxY: img.y + img.h,
        },
        placement,
      };
    });

    canvas.addEventListener("pointermove", (event) => {
      const drag = this.drag;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const rect = canvas.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) return;

      const { geometry, margin } = drag.placement;
      const pagePerScreenX = geometry.width / rect.width;
      const pagePerScreenY = geometry.height / rect.height;
      const rawDx = (event.clientX - drag.startClientX) * pagePerScreenX;
      const rawDy = (event.clientY - drag.startClientY) * pagePerScreenY;

      // Clamp raw delta so the slide stays inside the page's margin box.
      const slackX = Math.max(
        0,
        geometry.width - margin * 2 - (drag.startBox.maxX - drag.startBox.minX),
      );
      const slackY = Math.max(
        0,
        geometry.height - margin * 2 - (drag.startBox.maxY - drag.startBox.minY),
      );
      const minDx = margin - drag.startBox.minX;
      const maxDx = geometry.width - margin - drag.startBox.maxX;
      const minDy = margin - drag.startBox.minY;
      const maxDy = geometry.height - margin - drag.startBox.maxY;
      const clampedDx = slackX > 0 ? Math.min(maxDx, Math.max(minDx, rawDx)) : 0;
      const clampedDy = slackY > 0 ? Math.min(maxDy, Math.max(minDy, rawDy)) : 0;

      const marginBox: AlignBox = {
        minX: margin,
        minY: margin,
        maxX: geometry.width - margin,
        maxY: geometry.height - margin,
      };
      const snapped = alignMove(
        drag.startBox,
        clampedDx,
        clampedDy,
        [marginBox],
        ALIGN_SNAP_PX * pagePerScreenX,
        ALIGN_GUIDE_OVERSHOOT_PX * pagePerScreenX,
      );

      const finalX = drag.startBox.minX + (slackX > 0 ? snapped.dx : 0);
      const finalY = drag.startBox.minY + (slackY > 0 ? snapped.dy : 0);
      const nextAlign = slideAlignFromPosition(finalX, finalY, drag.placement, {
        alignX: this.layout.alignX,
        alignY: this.layout.alignY,
      });
      this.layout.alignX = nextAlign.alignX;
      this.layout.alignY = nextAlign.alignY;
      const guides = snapped.guides.filter((g) => (g.axis === "x" ? slackX > 0 : slackY > 0));
      const dot = guides.some((g) => g.centre) ? snapped.dot : null;
      this.activeGuides = guides.length > 0 ? { ...snapped, guides, dot } : null;
      this.scheduleRepaint();
    });

    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("lostpointercapture", endDrag);

    // Double-click resets alignment cleanly back to top-centre.
    canvas.addEventListener("dblclick", () => this.resetAlignment());

    // Keyboard nudging and reset when focused on desktop/external keyboards.
    canvas.addEventListener("keydown", (event) => {
      const step = 0.1;
      let dx = 0;
      let dy = 0;
      if (event.key === "ArrowLeft") dx = -step;
      else if (event.key === "ArrowRight") dx = step;
      else if (event.key === "ArrowUp") dy = -step;
      else if (event.key === "ArrowDown") dy = step;
      else if (event.key === "Home" || event.key === "0") {
        event.preventDefault();
        this.resetAlignment();
        return;
      } else {
        return;
      }
      event.preventDefault();
      const { placement } = this.currentPreviewMetrics();
      const { geometry, image: img, margin } = placement;
      const slackX = Math.max(0, geometry.width - margin * 2 - img.w);
      const slackY = Math.max(0, geometry.height - margin * 2 - img.h);
      if (slackX === 0 && slackY === 0) return;
      if (dx !== 0 && slackX > 0) {
        this.layout.alignX = Math.min(
          1,
          Math.max(0, Math.round((this.layout.alignX + dx) * 10) / 10),
        );
      }
      if (dy !== 0 && slackY > 0) {
        this.layout.alignY = Math.min(
          1,
          Math.max(0, Math.round((this.layout.alignY + dy) * 10) / 10),
        );
      }
      this.activeGuides = null;
      this.scheduleRepaint();
    });
  }

  private resetAlignment(): void {
    this.layout.alignX = DEFAULT_SLIDE_LAYOUT.alignX;
    this.layout.alignY = DEFAULT_SLIDE_LAYOUT.alignY;
    this.activeGuides = null;
    this.scheduleRepaint();
  }

  private resolvedPages(): { pages: number[]; error: string | null } {
    const count = this.options.sizes.length;
    if ((this.pageScope === "all" && count <= SLIDE_MAX_PAGES) || count <= 1) {
      return { pages: allPages(count), error: null };
    }
    const parsed = parsePageRange(this.rangeText, count, "import");
    if (!parsed.ok) return { pages: [], error: parsed.error };
    if (parsed.pages.length > SLIDE_MAX_PAGES) {
      return {
        pages: [],
        error: t("notebooks.slideImport.tooManyPages", {
          max: SLIDE_MAX_PAGES,
          count: parsed.pages.length,
        }),
      };
    }
    return { pages: parsed.pages, error: null };
  }

  private syncSelection(immediatePreview = false): void {
    const count = this.options.sizes.length;
    const showRange = count > SLIDE_MAX_PAGES || (this.pageScope === "selected" && count > 1);
    this.rangeRow?.toggleClass("is-hidden", !showRange);

    const { pages, error } = this.resolvedPages();
    const showError = error !== null && (!showRange || this.rangeText.trim() !== "");
    this.rangeInput?.toggleClass("is-invalid", showError);
    if (this.rangeError) {
      this.rangeError.setText(showError ? error : "");
      this.rangeError.toggleClass("is-hidden", !showError);
      this.keyboard?.update();
      if (showError) this.revealRangeRow();
    }

    const valid = pages.length > 0 && error === null;
    if (this.importButton) {
      this.importButton.disabled = !valid;
    }

    if (this.previewMeta) {
      const total = this.options.sizes.length;
      const countText =
        valid && pages.length !== total
          ? t("notebooks.slideImport.selectedCount", { selected: pages.length, total })
          : tn("notebooks.home.pageCount", total);
      this.previewMeta.setText(`${this.options.title} · ${countText}`);
    }

    const nextPreviewIndex = valid ? pages[0] : 0;
    if (nextPreviewIndex !== this.previewPageIndex) {
      this.schedulePreviewSlide(nextPreviewIndex, immediatePreview);
    } else {
      this.scheduleRepaint();
    }
  }

  private schedulePreviewSlide(pageIndex: number, immediate: boolean): void {
    this.previewPageIndex = pageIndex;
    this.previewToken++;
    this.previewer?.cancelActive();
    // Drop the previous page's bitmap immediately so mixed-aspect PDFs never stretch it.
    this.revokePreview();
    this.scheduleRepaint();
    window.clearTimeout(this.previewTimer);
    this.previewTimer = 0;
    if (immediate) {
      this.loadPreviewSlide(pageIndex);
      return;
    }
    this.previewTimer = window.setTimeout(() => {
      this.previewTimer = 0;
      this.loadPreviewSlide(pageIndex);
    }, 150);
  }

  private scheduleRevealRangeRow(): void {
    this.clearRevealTimer();
    this.revealRangeRow();
    const until = Date.now() + 900;
    this.revealTimer = window.setInterval(() => {
      this.revealRangeRow();
      if (Date.now() >= until) this.clearRevealTimer();
    }, 50);
  }

  private clearRevealTimer(): void {
    if (!this.revealTimer) return;
    window.clearInterval(this.revealTimer);
    this.revealTimer = 0;
  }

  private revealRangeRow(): void {
    const row = this.rangeRow;
    if (!row || row.hasClass("is-hidden")) return;
    if (!this.modalEl.getBoundingClientRect || !row.getBoundingClientRect) return;
    const modalBox = this.modalEl.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    const modalHeight = modalBox.bottom - modalBox.top;
    if (!(modalHeight > 0)) return;
    if (rowBox.bottom > modalBox.bottom - 12) {
      this.modalEl.scrollTop += rowBox.bottom - modalBox.bottom + 12;
    } else if (rowBox.top < modalBox.top + 56) {
      this.modalEl.scrollTop -= modalBox.top + 56 - rowBox.top;
    }
  }

  private resolveGuideColor(canvas: HTMLCanvasElement): string {
    if (this.guideProbe) {
      const color = winOf(this.guideProbe).getComputedStyle(this.guideProbe).color?.trim();
      if (color) return color;
    }
    return (
      winOf(canvas).getComputedStyle(canvas).getPropertyValue("--color-red").trim() || "#e03131"
    );
  }

  private loadPreviewSlide(pageIndex: number): void {
    const previewer = this.previewer;
    if (!previewer) return;
    const token = ++this.previewToken;
    void previewer
      .renderPage(pageIndex)
      .then((rendered) => {
        if (!rendered) return;
        const { url } = rendered;
        if (token !== this.previewToken) {
          URL.revokeObjectURL(url);
          return;
        }
        const img = createEl("img");
        img.onload = () => {
          if (token !== this.previewToken) {
            URL.revokeObjectURL(url);
            return;
          }
          this.revokePreview();
          this.previewUrl = url;
          this.previewImage = img;
          this.scheduleRepaint();
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
        };
        img.src = url;
      })
      .catch(() => undefined);
  }

  private revokePreview(): void {
    if (this.previewImage) {
      this.previewImage.onload = null;
      this.previewImage.onerror = null;
      this.previewImage.removeAttribute("src");
      this.previewImage = null;
    }
    if (this.previewUrl) {
      URL.revokeObjectURL(this.previewUrl);
      this.previewUrl = null;
    }
  }

  private repaintTemplates(): void {
    const geometry = sizeGeometry(this.choices.size, this.choices.landscape);
    this.grid?.repaint(this.choices.paper, geometry);
  }

  private scheduleRepaint(): void {
    if (this.paintFrame) return;
    let ran = false;
    const frame = winOf(this.modalEl).requestAnimationFrame(() => {
      ran = true;
      this.paintFrame = 0;
      this.repaintPreview();
    });
    if (!ran) this.paintFrame = frame;
  }

  private currentPreviewMetrics(): { placement: SlidePlacement; cssWidth: number } {
    const pageIndex = Math.max(0, Math.min(this.previewPageIndex, this.options.sizes.length - 1));
    const source = this.options.sizes[pageIndex] ?? { width: 16, height: 9 };
    const base = sizeGeometry(this.choices.size, this.choices.landscape);
    const placement = slidePlacement(source, base, this.layout);
    const aspect = placement.geometry.height / Math.max(1, placement.geometry.width);
    const cssWidth = Math.min(
      LIVE_PREVIEW_MAX_WIDTH,
      Math.max(110, Math.round(LIVE_PREVIEW_MAX_HEIGHT / Math.max(0.4, aspect))),
    );
    return { placement, cssWidth };
  }

  private ensurePaperCache(
    placement: SlidePlacement,
    cssWidth: number,
    dpr: number,
  ): HTMLCanvasElement {
    const ruling = isCoverRuling(this.choices.ruling) ? "blank" : this.choices.ruling;
    const key = `${ruling}|${this.choices.paper}|${placement.geometry.width}x${placement.geometry.height}|${cssWidth}|${dpr}`;
    if (!this.paperCacheCanvas) {
      this.paperCacheCanvas = createEl("canvas");
    }
    if (this.paperCacheKey !== key) {
      const backdrop = templateBackdrop(ruling, this.choices.paper);
      paintTemplatePreview(this.paperCacheCanvas, backdrop, placement.geometry, cssWidth);
      this.paperCacheKey = key;
    }
    return this.paperCacheCanvas;
  }

  private repaintPreview(): void {
    const canvas = this.previewCanvas;
    if (!canvas) return;

    const { placement, cssWidth } = this.currentPreviewMetrics();
    const dpr = Math.max(1, winOf(canvas).devicePixelRatio || 1);
    const paper = this.ensurePaperCache(placement, cssWidth, dpr);

    const slackX = Math.max(0, placement.geometry.width - placement.margin * 2 - placement.image.w);
    const slackY = Math.max(
      0,
      placement.geometry.height - placement.margin * 2 - placement.image.h,
    );
    const draggable = slackX > 0 || slackY > 0;
    canvas.toggleClass("is-draggable", draggable);
    if (draggable) {
      canvas.setAttribute("tabindex", "0");
      canvas.setAttribute("aria-label", t("notebooks.slideImport.dragHint"));
    } else {
      canvas.removeAttribute("tabindex");
      canvas.removeAttribute("aria-label");
    }
    this.previewHint?.setText(
      draggable ? t("notebooks.slideImport.dragHint") : t("notebooks.slideImport.fillsPage"),
    );
    if (this.resetButton) {
      const moved =
        Math.abs(this.layout.alignX - DEFAULT_SLIDE_LAYOUT.alignX) > 1e-4 ||
        Math.abs(this.layout.alignY - DEFAULT_SLIDE_LAYOUT.alignY) > 1e-4;
      this.resetButton.disabled = !draggable || !moved;
    }

    if (canvas.width !== paper.width || canvas.height !== paper.height) {
      canvas.width = paper.width;
      canvas.height = paper.height;
    }
    canvas.setCssStyles({
      maxWidth: `min(100%, ${cssWidth}px)`,
      aspectRatio: `${placement.geometry.width} / ${placement.geometry.height}`,
    });

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(paper, 0, 0);

    const scaleX = canvas.width / placement.geometry.width;
    const scaleY = canvas.height / placement.geometry.height;
    const x = placement.image.x * scaleX;
    const y = placement.image.y * scaleY;
    const w = placement.image.w * scaleX;
    const h = placement.image.h * scaleY;

    if (this.previewImage && this.previewImage.naturalWidth > 0) {
      ctx.drawImage(this.previewImage, x, y, w, h);
    } else {
      ctx.fillStyle = "rgba(128, 128, 128, 0.14)";
      ctx.fillRect(x, y, w, h);
    }

    // Subtle hairline so a slide stays legible on matching light or dark paper.
    ctx.strokeStyle =
      this.choices.paper === "dark" ? "rgba(255, 255, 255, 0.2)" : "rgba(0, 0, 0, 0.16)";
    ctx.lineWidth = dpr;
    ctx.strokeRect(x, y, w, h);

    // FineNotes red alignment snap guides while dragging (mirrors .goodobsidian-align-guides).
    const guides = this.activeGuides;
    if (guides && guides.guides.length > 0) {
      this.guideColor ??= this.resolveGuideColor(canvas);
      ctx.strokeStyle = this.guideColor;
      ctx.fillStyle = this.guideColor;
      ctx.lineWidth = dpr;
      for (const guide of guides.guides) {
        ctx.beginPath();
        ctx.setLineDash(guide.centre ? [4 * dpr, 3 * dpr] : []);
        if (guide.axis === "x") {
          const gx = guide.at * scaleX;
          ctx.moveTo(gx, guide.from * scaleY);
          ctx.lineTo(gx, guide.to * scaleY);
        } else {
          const gy = guide.at * scaleY;
          ctx.moveTo(guide.from * scaleX, gy);
          ctx.lineTo(guide.to * scaleX, gy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      if (guides.dot) {
        ctx.beginPath();
        ctx.arc(guides.dot.x * scaleX, guides.dot.y * scaleY, 2.5 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private submit(): void {
    if (this.submitted) return;
    const { pages, error } = this.resolvedPages();
    if (error !== null || pages.length === 0) {
      this.rangeInput?.toggleClass("is-invalid", true);
      if (this.rangeError && error) {
        this.rangeError.setText(error);
        this.rangeError.removeClass("is-hidden");
        this.keyboard?.update();
      }
      return;
    }
    this.submitted = true;
    const result: PdfSlideImportResult = {
      choices: { ...this.choices },
      layout: { ...this.layout },
      pages,
    };
    this.rangeInput?.blur?.();
    this.keyboard?.end();
    this.close();
    this.options.onImport(result, this.previewDispose);
  }
}

export interface PdfSlideImportHost {
  app: App;
  choices: () => NotebookChoices;
  rememberChoices: (choices: NotebookChoices) => void;
  /** Default images folder from plugin settings (used when `notebookOwnFolder` is off). */
  imagesFolder?: () => string;
  /** True once the plugin has unloaded so in-flight imports stop cleanly. */
  isUnloaded?: () => boolean;
  createNotebook: (
    title: string,
    choices: NotebookChoices,
    folder: string,
    build: (
      heading: string,
      attachments: AttachmentFolders | undefined,
      home: string,
      notePath?: string,
    ) => Promise<InkDocument>,
    onRollback?: () => Promise<void> | void,
  ) => Promise<unknown>;
}

/**
 * End-to-end slide-notes PDF import: read and measure the PDF, open the import
 * dialog, stream selected slides as JPEGs directly into the vault one page at a
 * time, and create the notebook.
 */
export async function startPdfSlideImport(
  host: PdfSlideImportHost,
  title: string,
  folder: string,
  read: () => Promise<ArrayBuffer>,
): Promise<void> {
  const progress = new Notice(t("notebooks.notice.readingPdf"), 0);
  let bytes: ArrayBuffer;
  let sizes: Array<{ width: number; height: number }>;
  try {
    bytes = await read();
    sizes = await measurePdfPages(bytes);
  } catch (error) {
    new Notice(t("notebooks.notice.pdfUnreadable", { reason: errorMessage(error) }), 8000);
    return;
  } finally {
    progress.hide();
  }
  if (host.isUnloaded?.()) return;
  if (sizes.length === 0) {
    new Notice(t("notebooks.notice.pdfEmpty"));
    return;
  }
  new PdfSlideImportModal(host.app, {
    title,
    bytes,
    sizes,
    choices: host.choices(),
    onImport: (result, disposed) => {
      host.rememberChoices(result.choices);
      void (async () => {
        let cancelled = false;
        let cancelActive: (() => void) | null = null;
        const fragment = createFragment();
        const wrap = fragment.createDiv({ cls: "goodobsidian-slide-import-notice" });
        const label = wrap.createSpan({
          text: t("notebooks.slideImport.rendering", { done: 0, total: result.pages.length }),
        });
        const cancelBtn = wrap.createEl("button", {
          cls: "goodobsidian-slide-import-cancel clickable-icon",
          text: t("common.cancel"),
          attr: { type: "button" },
        });
        cancelBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          cancelled = true;
          cancelBtn.disabled = true;
          cancelActive?.();
        });
        const notice = new Notice(fragment, 0);
        const created: TFile[] = [];
        const rollback = async (): Promise<void> => {
          if (created.length === 0) return;
          const files = created.splice(0);
          await trashCreatedFiles(host.app, files);
        };
        try {
          await disposed;
          if (cancelled || host.isUnloaded?.()) return;
          const stem = sanitizeFileName(title) || t("notebooks.home.pictureName");
          const made = await host.createNotebook(
            title,
            result.choices,
            folder,
            async (heading, attachments, home, notePath) => {
              const targetNotePath =
                notePath ??
                normalizePath(
                  joinVaultPath(home, `${notebookBaseName(heading, "notebook")}.notebook.md`),
                );
              const targetFolder =
                attachments?.images ??
                resolveAttachmentFolder(null, "images", { images: host.imagesFolder?.() });
              const streamed = await renderAndSavePdfSlides(host.app, bytes, result.pages, {
                notePath: targetNotePath,
                folder: targetFolder,
                stem,
                onProgress: (done, total) =>
                  label.setText(t("notebooks.slideImport.rendering", { done, total })),
                isCancelled: () => cancelled || (host.isUnloaded?.() ?? false),
                registerCancel: (cancel) => {
                  cancelActive = cancel;
                },
              });
              created.push(...streamed.created);
              if (streamed.slides.length === 0) throw new SlideImportCancelled();
              return buildSlideNotebook(
                result.choices,
                heading,
                attachments,
                streamed.slides,
                result.layout,
              );
            },
            rollback,
          );
          if (!made) await rollback();
        } catch (error) {
          await rollback();
          if (!(error instanceof Error && error.name === "AbortError")) {
            new Notice(t("notebooks.pdfImport.failed", { reason: errorMessage(error) }), 8000);
          }
        } finally {
          notice.hide();
        }
      })();
    },
  }).open();
}
