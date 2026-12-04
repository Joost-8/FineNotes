/**
 * The arrange editor: a page (its PDF or its paper, with its ink) on a sheet
 * of paper. Drag it with a finger anywhere, pull a corner or pinch to size it;
 * the room round it becomes the page's margins, on the margin paper chosen,
 * its lines continuing the page's (`snapArrangement` pulls the page onto them
 * as a turn pulls to its angles). Nothing is made into a picture: the page
 * stays its PDF or paper in its frame.
 *
 * The interaction (a drag with red guides, keys, double tap, a dialog that
 * fits a phone) is adapted from PR #410 by koltensaccount, built there for
 * JPEG slides; the geometry is `model/arrange-preview.ts`.
 *
 * It only reports what was chosen; the caller makes the margins.
 */

import { type App, Modal, setIcon } from "obsidian";
import { pageLinesOf } from "../canvas/arrange-lines";
import { type BackdropPainter, renderPageThumbnail } from "../canvas/renderer";
import { t } from "../i18n/translate";
import {
  SNAP_CSS,
  MIN_HIT_CSS,
  arrangeView,
  cssToPage,
  guideSegments,
  handleAt,
  moveArrangement,
  nudgeArrangement,
  onPage,
  previewSize,
  resetPosition,
  resizeArrangement,
  scaleArrangement,
  spread,
  type ArrangeView,
  type GuideSegment,
  type Handle,
  HANDLES,
  corner,
} from "../model/arrange-preview";
import type { Backdrop, Page } from "../model/document";
import {
  type PageArrangement,
  arrangedMargin,
  clampArrangement,
  snapArrangement,
} from "../model/page-arrange";
import {
  MARGIN_PAPERS,
  type MarginPaperChoice,
  type MarginScope,
  marginRuling,
} from "../model/page-margin";
import { PAGE_SIZES } from "../model/templates";
import type { PageDrawer } from "./arrange-draw";
import { winOf } from "./host-window";
import { releaseCanvas } from "./image-import";

export interface ArrangeResult {
  arrangement: PageArrangement;
  paper: MarginPaperChoice;
  /** Which pages get it, where the caller offered a choice. */
  scope?: MarginScope;
}

export interface ArrangeOptions {
  /** The heading. */
  title: string;
  /** The page's own size, page px: the frame it keeps. */
  frame: { width: number; height: number };
  /** The page's own paper or PDF, without margins: the room's lines continue its. */
  backdrop: Backdrop;
  /** Paints the margin paper (and the swatches). */
  painter: BackdropPainter;
  /** Draws the page, ink included, into a `w` x `h` box: for a paper page without its paper, which the editor draws. */
  drawPage: PageDrawer;
  initial: PageArrangement;
  paper: MarginPaperChoice;
  scopes?: readonly MarginScope[];
  scope?: MarginScope;
  onDone: (result: ArrangeResult) => void;
  /** However the editor closed, after `onDone` where it was Done. */
  onClosed?: () => void;
}

/** The longest edge of the page's bitmap, px. */
const BITMAP_EDGE = 1000;
/** The preview is at most this wide, CSS px. */
const PREVIEW_MAX_WIDTH = 440;
/** A corner dot's drawn radius, CSS px. */
const DOT_RADIUS = 7;

const SCOPE_NAMES: Record<MarginScope, () => string> = {
  page: () => t("surface.margin.scope.page"),
  pdf: () => t("surface.margin.scope.pdf"),
  all: () => t("surface.margin.scope.all"),
};

const PAPER_NAMES: Record<MarginPaperChoice, () => string> = {
  plain: () => t("surface.margin.paper.plain"),
  lined: () => t("surface.margin.paper.lined"),
  grid: () => t("surface.margin.paper.grid"),
  dotted: () => t("surface.margin.paper.dotted"),
};

type Mode =
  | {
      kind: "move";
      id: number;
      start: PageArrangement;
      from: { x: number; y: number };
      moved: boolean;
    }
  | { kind: "resize"; id: number; handle: Handle; start: PageArrangement }
  | {
      kind: "pinch";
      start: PageArrangement;
      distance: number;
      centre: { x: number; y: number };
    };

export class ArrangeModal extends Modal {
  private arrangement: PageArrangement;
  private paper: MarginPaperChoice;
  private chosenScope: MarginScope;
  private guides: GuideSegment[] = [];
  private canvas: HTMLCanvasElement | null = null;
  private bitmap: HTMLCanvasElement | null = null;
  private cssWidth = 0;
  private frameHandle = 0;
  private mode: Mode | null = null;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private lastTap: { t: number; x: number; y: number } | null = null;
  private guideColour = "#e03131";
  private probe: HTMLElement | null = null;
  private closeWatch: MutationObserver | null = null;
  private done = false;
  private disposed = false;
  private readonly sizeSelect: HTMLSelectElement[] = [];
  private portrait: HTMLButtonElement | null = null;
  private landscape: HTMLButtonElement | null = null;
  private readonly paperButtons = new Map<MarginPaperChoice, HTMLButtonElement>();
  private readonly scopeButtons = new Map<MarginScope, HTMLButtonElement>();
  private onResize: (() => void) | null = null;

  constructor(
    app: App,
    private readonly options: ArrangeOptions,
  ) {
    super(app);
    this.arrangement = clampArrangement(options.initial);
    this.paper = options.paper;
    this.chosenScope =
      options.scope && options.scopes?.includes(options.scope) ? options.scope : "page";
  }

  override onOpen(): void {
    this.modalEl.addClass("goodobsidian-newnb-modal", "goodobsidian-dialog");
    this.modalEl.addClass("goodobsidian-arrange-modal");
    // The dialog has its own ✕ (obsidian-host.md: remove Obsidian's, both names).
    this.removeCloseButton();
    this.closeWatch = new MutationObserver(() => this.removeCloseButton());
    this.closeWatch.observe(this.modalEl, { childList: true });

    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("goodobsidian-newnb", "goodobsidian-arrange");
    this.buildHeader(contentEl.createDiv({ cls: "goodobsidian-newnb-header" }));
    const body = contentEl.createDiv({ cls: "goodobsidian-newnb-body" });
    this.buildPreview(body);
    this.buildControls(body);
    this.measure();
    this.syncControls();
    this.schedule();
    void this.loadBitmap();

    const win = winOf(this.modalEl);
    this.onResize = () => {
      this.measure();
      this.schedule();
    };
    win.addEventListener("resize", this.onResize);
  }

  override onClose(): void {
    this.disposed = true;
    if (this.frameHandle) winOf(this.modalEl).cancelAnimationFrame(this.frameHandle);
    this.frameHandle = 0;
    if (this.onResize) winOf(this.modalEl).removeEventListener("resize", this.onResize);
    this.onResize = null;
    this.closeWatch?.disconnect();
    this.closeWatch = null;
    if (this.bitmap) releaseCanvas(this.bitmap);
    this.bitmap = null;
    this.canvas = null;
    this.contentEl.empty();
    this.options.onClosed?.();
  }

  private removeCloseButton(): void {
    const selector = ":scope > .modal-close-button, :scope > .modal-header-button";
    for (const el of Array.from(this.modalEl.querySelectorAll(selector))) el.remove();
  }

  private buildHeader(header: HTMLElement): void {
    const done = header.createEl("button", {
      cls: "mod-cta clickable-icon",
      text: t("common.done"),
      attr: { type: "button" },
    });
    done.addEventListener("click", () => this.finish());
    header.createDiv({ cls: "goodobsidian-newnb-heading", text: this.options.title });
    const close = header.createEl("button", {
      cls: "goodobsidian-newnb-close clickable-icon",
      attr: { type: "button", "aria-label": t("common.close") },
    });
    setIcon(close, "x");
    close.addEventListener("click", () => this.close());
  }

  private buildPreview(body: HTMLElement): void {
    const wrap = body.createDiv({ cls: "goodobsidian-arrange-preview" });
    // The guides' colour is read from a probe, as the canvas cannot resolve a variable.
    this.probe = wrap.createSpan({
      cls: "goodobsidian-arrange-guide-colour",
      attr: { "aria-hidden": "true" },
    });
    const canvas = wrap.createEl("canvas", { cls: "goodobsidian-arrange-canvas" });
    canvas.setAttribute("tabindex", "0");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", t("notebooks.arrange.page"));
    this.canvas = canvas;
    this.bindPointer(canvas);
    this.bindKeys(canvas);
  }

  private buildControls(body: HTMLElement): void {
    const row = body.createDiv({ cls: "goodobsidian-arrange-paper" });
    const size = row.createEl("select", { cls: "dropdown" });
    size.setAttribute("aria-label", t("notebooks.designer.pageSize"));
    for (const s of PAGE_SIZES) size.createEl("option", { text: s.label, value: s.id });
    size.addEventListener("change", () => this.change({ size: size.value }));
    this.sizeSelect.push(size);
    const orient = row.createDiv({ cls: "goodobsidian-segmented is-icons" });
    this.portrait = orient.createEl("button", { cls: "clickable-icon" });
    setIcon(this.portrait, "rectangle-vertical");
    this.portrait.setAttribute("aria-label", t("notebooks.designer.portrait"));
    this.landscape = orient.createEl("button", { cls: "clickable-icon" });
    setIcon(this.landscape, "rectangle-horizontal");
    this.landscape.setAttribute("aria-label", t("notebooks.designer.landscape"));
    this.portrait.addEventListener("click", () => this.change({ landscape: false }));
    this.landscape.addEventListener("click", () => this.change({ landscape: true }));

    // The margin paper: the Margin popover's own swatches.
    const papers = body.createDiv({ cls: "goodobsidian-margin-papers" });
    papers.setAttribute("role", "radiogroup");
    papers.setAttribute("aria-label", t("surface.margin.paperGroup"));
    for (const paper of MARGIN_PAPERS) {
      const button = papers.createEl("button", { cls: "goodobsidian-margin-paper clickable-icon" });
      button.setAttribute("role", "radio");
      button.setAttribute("aria-label", PAPER_NAMES[paper]());
      this.paintSwatch(button.createEl("canvas"), paper);
      button.addEventListener("click", () => {
        this.paper = paper;
        this.syncControls();
        this.schedule();
      });
      this.paperButtons.set(paper, button);
    }

    const scopes = this.options.scopes ?? [];
    if (scopes.length > 1) {
      const seg = body.createDiv({ cls: "goodobsidian-segmented goodobsidian-margin-scope" });
      seg.setAttribute("role", "radiogroup");
      seg.setAttribute("aria-label", t("surface.margin.whichPages"));
      for (const scope of scopes) {
        const button = seg.createEl("button", {
          cls: "clickable-icon",
          text: SCOPE_NAMES[scope](),
        });
        button.setAttribute("role", "radio");
        button.addEventListener("click", () => {
          this.chosenScope = scope;
          this.syncControls();
        });
        this.scopeButtons.set(scope, button);
      }
    }
  }

  private paintSwatch(canvas: HTMLCanvasElement, paper: MarginPaperChoice): void {
    const page: Page = {
      id: "swatch",
      kind: "ink",
      geometry: { width: 150, height: 90 },
      backdrop: { kind: marginRuling(paper) ?? "blank" },
      strokes: [],
      images: [],
      textBoxes: [],
    };
    renderPageThumbnail(
      canvas,
      page,
      this.options.painter,
      56,
      winOf(canvas).devicePixelRatio || 1,
      {
        usePressure: false,
      },
    );
  }

  private syncControls(): void {
    const a = this.arrangement;
    for (const select of this.sizeSelect) select.value = a.size;
    const mark = (button: HTMLButtonElement | null | undefined, on: boolean): void => {
      if (!button) return;
      button.toggleClass("is-active", on);
      button.setAttribute("aria-checked", String(on));
    };
    mark(this.portrait, !a.landscape);
    mark(this.landscape, a.landscape);
    for (const [paper, button] of this.paperButtons) mark(button, paper === this.paper);
    for (const [scope, button] of this.scopeButtons) mark(button, scope === this.chosenScope);
  }

  private change(part: Partial<PageArrangement>): void {
    this.arrangement = clampArrangement({ ...this.arrangement, ...part });
    this.guides = [];
    this.syncControls();
    this.measure();
    this.schedule();
  }

  private finish(): void {
    if (this.done) return;
    this.done = true;
    const result: ArrangeResult = {
      arrangement: this.arrangement,
      paper: this.paper,
      ...(this.scopeButtons.size > 0 ? { scope: this.chosenScope } : {}),
    };
    this.options.onDone(result);
    this.close();
  }

  // --- Drawing --------------------------------------------------------------

  private async loadBitmap(): Promise<void> {
    const { frame, drawPage } = this.options;
    const k = BITMAP_EDGE / Math.max(frame.width, frame.height);
    const bitmap = createEl("canvas");
    bitmap.width = Math.max(1, Math.round(frame.width * k));
    bitmap.height = Math.max(1, Math.round(frame.height * k));
    const ctx = bitmap.getContext("2d");
    if (!ctx) return;
    // A PDF page is drawn on white; a paper page lies on the sheet's own paper, drawn under it.
    if (this.options.backdrop.kind === "pdf") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, bitmap.width, bitmap.height);
    }
    try {
      await drawPage(ctx, bitmap.width, bitmap.height);
    } catch (error) {
      console.warn("FineNotes: the arrange editor could not draw the page", error);
    }
    if (this.disposed) {
      releaseCanvas(bitmap);
      return;
    }
    this.bitmap = bitmap;
    this.schedule();
  }

  /** The preview's CSS size: the sheet, as wide as the dialog allows and no taller than the window. */
  private measure(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    const win = winOf(canvas);
    const view = arrangeView(this.options.frame, this.arrangement);
    const room = (canvas.parentElement?.clientWidth ?? 0) || PREVIEW_MAX_WIDTH;
    const size = previewSize(
      view.paper,
      Math.max(120, Math.min(PREVIEW_MAX_WIDTH, room - 8)),
      Math.max(160, Math.min(520, win.innerHeight * 0.48)),
    );
    this.cssWidth = size.width;
    const dpr = win.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    canvas.setCssStyles({ width: `${size.width}px`, height: `${size.height}px` });
  }

  private schedule(): void {
    if (this.frameHandle || this.disposed || !this.canvas) return;
    this.frameHandle = winOf(this.canvas).requestAnimationFrame(() => {
      this.frameHandle = 0;
      this.paint();
    });
  }

  private roomPage(a: PageArrangement): Page {
    const { frame, backdrop } = this.options;
    const m = arrangedMargin(frame, a);
    const { frame: _frame, marginPaper: _paper, ...rest } = backdrop;
    return {
      id: "arrange",
      kind: "ink",
      geometry: { width: m.left + frame.width + m.right, height: m.top + frame.height + m.bottom },
      backdrop: {
        ...rest,
        frame: { x: m.left, y: m.top, width: frame.width, height: frame.height },
        ...(this.paper !== "plain" ? { marginPaper: this.paper } : {}),
      },
      strokes: [],
      images: [],
      textBoxes: [],
    };
  }

  private paint(): void {
    const canvas = this.canvas;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const win = winOf(canvas);
    const dpr = win.devicePixelRatio || 1;
    const view = arrangeView(this.options.frame, this.arrangement);
    const k = canvas.width / view.paper.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const colour =
      this.options.backdrop.kind !== "pdf" ? this.options.backdrop.paperColor : undefined;
    ctx.fillStyle = colour ?? "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // The sheet's paper, drawn as the page draws it: the room's, and for a paper
    // page its own ruling in its frame, so one pass puts every rule on one grid.
    // It is drawn at page scale, where a rule is the one crisp pixel the notebook
    // draws, then shrunk; rules heavy enough to stay a device pixel after that
    // look alike wherever they fall, which a rule drawn small would not.
    const ownPaper = this.options.backdrop.kind !== "pdf";
    if (ownPaper || this.paper !== "plain") {
      const room = createEl("canvas");
      const sheet = this.roomPage(this.arrangement);
      renderPageThumbnail(room, sheet, this.options.painter, sheet.geometry.width, 1, {
        usePressure: false,
        ...(ownPaper ? {} : { transparent: true }),
        ruleWeight: Math.max(1, sheet.geometry.width / canvas.width),
      });
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(room, 0, 0, canvas.width, canvas.height);
      releaseCanvas(room);
    }

    const r = view.rect;
    if (this.bitmap) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(this.bitmap, r.x * k, r.y * k, r.width * k, r.height * k);
    } else {
      ctx.fillStyle = "rgba(128, 128, 128, 0.14)";
      ctx.fillRect(r.x * k, r.y * k, r.width * k, r.height * k);
    }
    // A hairline round the page keeps it legible on matching paper.
    ctx.strokeStyle = "rgba(0, 0, 0, 0.22)";
    ctx.lineWidth = dpr;
    ctx.strokeRect(r.x * k, r.y * k, r.width * k, r.height * k);

    if (this.guides.length > 0) {
      ctx.strokeStyle = this.guideColour;
      ctx.lineWidth = dpr;
      for (const g of this.guides) {
        ctx.beginPath();
        ctx.setLineDash(g.dashed ? [4 * dpr, 3 * dpr] : []);
        ctx.moveTo(g.x1 * k, g.y1 * k);
        ctx.lineTo(g.x2 * k, g.y2 * k);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // The corners: round dots to pull.
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = this.accent();
    ctx.lineWidth = 2 * dpr;
    for (const handle of HANDLES) {
      const c = corner(r, handle);
      ctx.beginPath();
      ctx.arc(c.x * k, c.y * k, DOT_RADIUS * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private accent(): string {
    const canvas = this.canvas;
    if (!canvas) return "#7c5cff";
    return (
      winOf(canvas).getComputedStyle(canvas).getPropertyValue("--interactive-accent").trim() ||
      "#7c5cff"
    );
  }

  // --- Pointer and keys --------------------------------------------------------

  private toPaper(event: PointerEvent, canvas: HTMLCanvasElement): { x: number; y: number } {
    const box = canvas.getBoundingClientRect();
    const view = arrangeView(this.options.frame, this.arrangement);
    return {
      x: ((event.clientX - box.left) / Math.max(1, box.width)) * view.paper.width,
      y: ((event.clientY - box.top) / Math.max(1, box.height)) * view.paper.height,
    };
  }

  /** Paper px that `css` CSS px come to. */
  private cssToPaper(css: number, view: ArrangeView): number {
    return (css / Math.max(1, this.cssWidth)) * view.paper.width;
  }

  private applySnap(next: PageArrangement, view: ArrangeView): void {
    const lines = pageLinesOf(this.options.backdrop, this.options.frame, this.paper);
    const snapped = snapArrangement(
      this.options.frame,
      next,
      lines,
      cssToPage(SNAP_CSS, this.cssWidth, view),
    );
    this.arrangement = snapped.arrangement;
    this.guides = guideSegments(arrangeView(this.options.frame, this.arrangement), snapped.guides);
  }

  private bindPointer(canvas: HTMLCanvasElement): void {
    const frame = this.options.frame;
    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      const view = arrangeView(frame, this.arrangement);
      const at = this.toPaper(event, canvas);
      this.pointers.set(event.pointerId, at);
      this.guideColour = this.readGuideColour();
      if (this.pointers.size === 2 && this.mode?.kind === "move") {
        const [a, b] = [...this.pointers.values()];
        this.mode = {
          kind: "pinch",
          start: this.arrangement,
          distance: Math.max(1, spread(a, b)),
          centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        };
        return;
      }
      if (this.pointers.size > 1) return;
      const handle = handleAt(view.rect, at, this.cssToPaper(MIN_HIT_CSS / 2, view));
      if (handle) {
        this.mode = { kind: "resize", id: event.pointerId, handle, start: this.arrangement };
      } else if (onPage(view.rect, at, this.cssToPaper(MIN_HIT_CSS, view))) {
        this.mode = {
          kind: "move",
          id: event.pointerId,
          start: this.arrangement,
          from: at,
          moved: false,
        };
      } else {
        return;
      }
      event.preventDefault();
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or detached pointer events may not support capture.
      }
    });

    canvas.addEventListener("pointermove", (event) => {
      if (!this.pointers.has(event.pointerId)) return;
      const at = this.toPaper(event, canvas);
      this.pointers.set(event.pointerId, at);
      const mode = this.mode;
      if (!mode) return;
      const view = arrangeView(frame, this.arrangement);
      if (mode.kind === "move" && mode.id === event.pointerId) {
        const dx = at.x - mode.from.x;
        const dy = at.y - mode.from.y;
        if (Math.hypot(dx, dy) > this.cssToPaper(6, view)) mode.moved = true;
        this.applySnap(moveArrangement(frame, mode.start, dx, dy), view);
      } else if (mode.kind === "resize" && mode.id === event.pointerId) {
        this.arrangement = resizeArrangement(frame, mode.start, mode.handle, at);
        this.guides = [];
        this.measure();
      } else if (mode.kind === "pinch" && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        this.arrangement = scaleArrangement(
          frame,
          mode.start,
          spread(a, b) / mode.distance,
          mode.centre,
        );
        this.guides = [];
        this.measure();
      } else {
        return;
      }
      this.syncControls();
      this.schedule();
    });

    const end = (event: PointerEvent): void => {
      if (!this.pointers.delete(event.pointerId)) return;
      const mode = this.mode;
      if (canvas.hasPointerCapture?.(event.pointerId))
        canvas.releasePointerCapture(event.pointerId);
      if (mode?.kind === "move" && mode.id === event.pointerId && !mode.moved)
        this.tapped(event, canvas);
      if (!mode || mode.kind === "pinch" || mode.id === event.pointerId) this.mode = null;
      this.guides = [];
      this.schedule();
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("lostpointercapture", end);
  }

  /** A second tap soon after the first, on the page: back to the default place. */
  private tapped(event: PointerEvent, canvas: HTMLCanvasElement): void {
    const at = this.toPaper(event, canvas);
    const view = arrangeView(this.options.frame, this.arrangement);
    const now = event.timeStamp || Date.now();
    const last = this.lastTap;
    if (
      last &&
      now - last.t < 350 &&
      Math.hypot(last.x - at.x, last.y - at.y) < this.cssToPaper(30, view)
    ) {
      this.lastTap = null;
      this.arrangement = resetPosition(this.arrangement);
      return;
    }
    this.lastTap = { t: now, x: at.x, y: at.y };
  }

  private bindKeys(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("keydown", (event) => {
      let dx = 0;
      let dy = 0;
      if (event.key === "ArrowLeft") dx = -1;
      else if (event.key === "ArrowRight") dx = 1;
      else if (event.key === "ArrowUp") dy = -1;
      else if (event.key === "ArrowDown") dy = 1;
      else if (event.key === "Home" || event.key === "0") {
        event.preventDefault();
        this.arrangement = resetPosition(this.arrangement);
        this.guides = [];
        this.schedule();
        return;
      } else return;
      event.preventDefault();
      this.arrangement = nudgeArrangement(this.options.frame, this.arrangement, dx, dy);
      this.guides = [];
      this.schedule();
    });
  }

  private readGuideColour(): string {
    const probe = this.probe;
    if (!probe) return this.guideColour;
    return winOf(probe).getComputedStyle(probe).color?.trim() || this.guideColour;
  }
}
