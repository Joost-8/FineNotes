/**
 * The arrange editor: "the sheet is the page; the PDF is live on it" (Joost,
 * 2026-12-04). The sheet is the page's own size; its PDF page or paper page,
 * ink and all, lies on it in a frame.
 *
 * - A pill on each sheet edge (a dot on each sheet corner moves two) drags
 *   that edge: the margins are the sheet's size. An edge stops at the frame
 *   and at what is written in the margin.
 * - The frame is dragged to move it on the sheet; a PDF page's corner dots
 *   resize it (aspect kept). Nothing is made into a picture: the PDF stays
 *   drawn by pdf.js at any size.
 * - Edges, the frame and its size are pulled onto guides when near them, as a
 *   turn snaps to its angles (`model/arrange-snap.ts`): equal margins and the
 *   middle, then the A4 and Letter shapes, then the room's lines.
 *
 * The interaction (red guides, keys, double tap, a dialog that fits a phone)
 * is adapted from PR #410 by koltensaccount, built there for JPEG slides; the
 * geometry is `model/arrange-layout.ts`. It only reports what was chosen; the
 * caller makes it so (`model/arrange-command.ts`).
 */

import { type App, Modal, setIcon } from "obsidian";
import { placeMarginInk } from "../model/arrange-command";
import { cancelsStylusTouch } from "../input/stylus-touch";
import { pageLinesOf } from "../canvas/arrange-lines";
import { type BackdropPainter, renderPageThumbnail } from "../canvas/renderer";
import { t } from "../i18n/translate";
import {
  type ArrangeLimits,
  type GuideSegment,
  type Hit,
  type Layout,
  type PreviewView,
  PILL_LENGTH_CSS,
  PILL_THICKNESS_CSS,
  SNAP_CSS,
  centreFrame,
  passScale,
  dragSheet,
  edgeGuideSegments,
  fitView,
  frameCorners,
  hitTest,
  layoutOf,
  moveFrame,
  moveGuideSegments,
  nudgeFrame,
  resizeFrame,
  resizeGuideSegments,
  sheetPoints,
  stageSize,
  toCss,
  toPage,
} from "../model/arrange-layout";
import type { Backdrop, Page } from "../model/document";
import {
  ARRANGE_SHARE_MIN,
  type PageArrangement,
  type ScaleRange,
  type Size,
  arrangementFrom,
} from "../model/page-arrange";
import {
  MARGIN_PAPERS,
  type MarginPaperChoice,
  type MarginScope,
  type PageMargin,
  marginRuling,
} from "../model/page-margin";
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
  /** The first page's own PDF or paper as it is now (its frame), page px. */
  content: Size;
  /** Whether the frame may be resized: a PDF page's. */
  resizable: boolean;
  /** The narrowest margins: what is written in them. */
  floor?: PageMargin;
  /** The smallest sheet: what lies across the frame is kept whole on it. */
  minSheet?: Size;
  /** What is written in the margins ({@link marginInkOf}): drawn where Done puts it. */
  marginInk?: Page | null;
  /** How far the frame may be scaled from `content`, for the text on it. */
  range?: ScaleRange | null;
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
/** The preview's stage is at most this wide, CSS px. */
const STAGE_MAX_WIDTH = 440;
/** Room left round the sheet, CSS px: the pills sit half outside it. */
const FIT_PAD = 34;
/** While dragging, a paper or ink pass is rebuilt at most this often, ms. */
const LAYER_REBUILD_MS = 90;
/** A frame corner dot's drawn radius, CSS px. */
const DOT_RADIUS = 7;
/** A sheet corner dot's drawn radius, CSS px. */
const CORNER_RADIUS = 5;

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

/** What a finger is doing: the layout and view as they were when it came down. */
type Mode = { id: number; start: Layout; view: PreviewView; hit: Hit; moved: boolean };

export class ArrangeModal extends Modal {
  private layout: Layout;
  private view: PreviewView = { k: 1, ox: 0, oy: 0 };
  private stage: Size = { width: 0, height: 0 };
  private paper: MarginPaperChoice;
  private chosenScope: MarginScope;
  private guides: GuideSegment[] = [];
  private canvas: HTMLCanvasElement | null = null;
  private bitmap: HTMLCanvasElement | null = null;
  private frameHandle = 0;
  private mode: Mode | null = null;
  private lastTap: { t: number; x: number; y: number } | null = null;
  private guideColour = "#e03131";
  private probe: HTMLElement | null = null;
  private closeWatch: MutationObserver | null = null;
  private done = false;
  private disposed = false;
  private readonly paperButtons = new Map<MarginPaperChoice, HTMLButtonElement>();
  private readonly scopeButtons = new Map<MarginScope, HTMLButtonElement>();
  private onResize: (() => void) | null = null;
  /** The sheet's paper and the margin ink, drawn at page scale and kept until what they show changes. */
  private readonly layers = new Map<
    string,
    { key: string; canvas: HTMLCanvasElement; at: number }
  >();

  constructor(
    app: App,
    private readonly options: ArrangeOptions,
  ) {
    super(app);
    this.layout = layoutOf(options.content, options.initial, {
      resizable: options.resizable,
      ...(options.floor ? { floor: options.floor } : {}),
      ...(options.minSheet ? { minSheet: options.minSheet } : {}),
      range: options.range ?? null,
    });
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
    for (const layer of this.layers.values()) releaseCanvas(layer.canvas);
    this.layers.clear();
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
    const mark = (button: HTMLButtonElement | null | undefined, on: boolean): void => {
      if (!button) return;
      button.toggleClass("is-active", on);
      button.setAttribute("aria-checked", String(on));
    };
    for (const [paper, button] of this.paperButtons) mark(button, paper === this.paper);
    for (const [scope, button] of this.scopeButtons) mark(button, scope === this.chosenScope);
  }

  private finish(): void {
    if (this.done) return;
    this.done = true;
    const result: ArrangeResult = {
      arrangement: arrangementFrom(this.layout.sheet, this.layout.frame),
      paper: this.paper,
      ...(this.scopeButtons.size > 0 ? { scope: this.chosenScope } : {}),
    };
    this.options.onDone(result);
    this.close();
  }

  // --- Drawing --------------------------------------------------------------

  private async loadBitmap(): Promise<void> {
    const { content, drawPage } = this.options;
    const k = BITMAP_EDGE / Math.max(content.width, content.height);
    const bitmap = createEl("canvas");
    bitmap.width = Math.max(1, Math.round(content.width * k));
    bitmap.height = Math.max(1, Math.round(content.height * k));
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

  /** The stage: as wide as the dialog allows and no taller than half the window; the sheet is fitted in it. */
  private measure(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    const win = winOf(canvas);
    const room = (canvas.parentElement?.clientWidth ?? 0) || STAGE_MAX_WIDTH;
    this.stage = stageSize(
      Math.min(STAGE_MAX_WIDTH, room - 24),
      Math.min(560, win.innerHeight * 0.5),
    );
    const dpr = win.devicePixelRatio || 1;
    canvas.width = Math.round(this.stage.width * dpr);
    canvas.height = Math.round(this.stage.height * dpr);
    canvas.setCssStyles({ width: `${this.stage.width}px`, height: `${this.stage.height}px` });
    this.refit();
  }

  /** The sheet fitted in the stage again: after a drag ends, so the edge dragged is on view. */
  private refit(): void {
    this.view = fitView(this.layout.sheet, this.stage, FIT_PAD);
  }

  private schedule(): void {
    if (this.frameHandle || this.disposed || !this.canvas) return;
    this.frameHandle = winOf(this.canvas).requestAnimationFrame(() => {
      this.frameHandle = 0;
      this.paint();
    });
  }

  private roomPage(layout: Layout): Page {
    const { backdrop } = this.options;
    const { frame: _frame, marginPaper: _paper, ...rest } = backdrop;
    return {
      id: "arrange",
      kind: "ink",
      geometry: { width: layout.sheet.width, height: layout.sheet.height },
      backdrop: {
        ...rest,
        frame: { ...layout.frame },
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
    const dpr = winOf(canvas).devicePixelRatio || 1;
    const { layout, view } = this;
    const k = view.k * dpr;
    const css = (x: number, y: number): { x: number; y: number } => toCss(view, { x, y });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const sheetBox = {
      x: view.ox * dpr,
      y: view.oy * dpr,
      w: layout.sheet.width * k,
      h: layout.sheet.height * k,
    };
    const colour =
      this.options.backdrop.kind !== "pdf" ? this.options.backdrop.paperColor : undefined;
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
    ctx.shadowBlur = 8 * dpr;
    ctx.shadowOffsetY = 2 * dpr;
    ctx.fillStyle = colour ?? "#ffffff";
    ctx.fillRect(sheetBox.x, sheetBox.y, sheetBox.w, sheetBox.h);
    ctx.restore();

    // The sheet's paper, drawn as the page draws it: the room's, and for a paper
    // page its own ruling in its frame, so one pass puts every rule on one grid.
    // It is drawn at page scale, where a rule is the one crisp pixel the notebook
    // draws, then shrunk; rules heavy enough to stay a device pixel after that
    // look alike wherever they fall, which a rule drawn small would not.
    const ownPaper = this.options.backdrop.kind !== "pdf";
    if (ownPaper || this.paper !== "plain") {
      // The pass is capped (PASS_PIXELS) and kept while the sheet, the frame and
      // the paper stay as they are; while a finger drags, a new one is made at
      // most every LAYER_REBUILD_MS and the last stands in between.
      const scale = passScale(layout.sheet);
      const room = this.layer(
        "paper",
        `${this.paper}|${JSON.stringify(layout)}|${Math.round(k * 100)}`,
        () => {
          const canvas = createEl("canvas");
          const sheet = this.roomPage(layout);
          renderPageThumbnail(
            canvas,
            sheet,
            this.options.painter,
            Math.round(sheet.geometry.width * scale),
            1,
            {
              usePressure: false,
              ...(ownPaper ? {} : { transparent: true }),
              ruleWeight: Math.max(1, scale / k),
            },
          );
          return canvas;
        },
      );
      if (room) {
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(room, sheetBox.x, sheetBox.y, sheetBox.w, sheetBox.h);
      }
    }

    const f = layout.frame;
    const fx = sheetBox.x + f.x * k;
    const fy = sheetBox.y + f.y * k;
    if (this.bitmap) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(this.bitmap, fx, fy, f.width * k, f.height * k);
    } else {
      ctx.fillStyle = "rgba(128, 128, 128, 0.14)";
      ctx.fillRect(fx, fy, f.width * k, f.height * k);
    }
    // A hairline round the frame keeps it legible on matching paper.
    ctx.strokeStyle = "rgba(0, 0, 0, 0.22)";
    ctx.lineWidth = dpr;
    ctx.strokeRect(fx, fy, f.width * k, f.height * k);

    // What is written in the margins, where Done will put it.
    const marginInk = this.options.marginInk;
    if (marginInk) {
      const ink = this.layer("ink", JSON.stringify(layout), () => {
        const placed = placeMarginInk(marginInk, arrangementFrom(layout.sheet, layout.frame));
        const canvas = createEl("canvas");
        const scale = passScale(placed.geometry);
        renderPageThumbnail(
          canvas,
          placed,
          this.options.painter,
          Math.round(placed.geometry.width * scale),
          1,
          { usePressure: false, transparent: true },
        );
        return canvas;
      });
      if (ink) ctx.drawImage(ink, sheetBox.x, sheetBox.y, sheetBox.w, sheetBox.h);
    }

    const accent = this.accent();
    if (this.guides.length > 0) {
      ctx.strokeStyle = this.guideColour;
      ctx.fillStyle = this.guideColour;
      ctx.lineWidth = dpr;
      ctx.font = `${Math.round(11 * dpr)}px sans-serif`;
      for (const g of this.guides) {
        ctx.beginPath();
        ctx.setLineDash(g.dashed ? [4 * dpr, 3 * dpr] : []);
        const a = css(g.x1, g.y1);
        const b = css(g.x2, g.y2);
        ctx.moveTo(a.x * dpr, a.y * dpr);
        ctx.lineTo(b.x * dpr, b.y * dpr);
        ctx.stroke();
        if (g.label) {
          ctx.setLineDash([]);
          ctx.textBaseline = "top";
          const vertical = g.x1 === g.x2;
          ctx.textAlign = vertical ? (g.x1 === 0 ? "left" : "right") : "center";
          const at = vertical
            ? { x: (g.x1 === 0 ? 4 : -4) + a.x, y: a.y + 6 }
            : { x: (a.x + b.x) / 2, y: a.y + (g.y1 === 0 ? 4 : -16) };
          ctx.fillText(g.label, at.x * dpr, at.y * dpr);
        }
      }
      ctx.setLineDash([]);
    }

    // The sheet's edges: a pill on each, and a dot on each corner.
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2 * dpr;
    const points = sheetPoints(layout, view);
    for (const mid of points.mids) {
      const along = mid.edge === "left" || mid.edge === "right";
      const w = (along ? PILL_THICKNESS_CSS : PILL_LENGTH_CSS) * dpr;
      const h = (along ? PILL_LENGTH_CSS : PILL_THICKNESS_CSS) * dpr;
      ctx.beginPath();
      ctx.roundRect(mid.x * dpr - w / 2, mid.y * dpr - h / 2, w, h, Math.min(w, h) / 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = accent;
    for (const corner of points.corners) {
      ctx.beginPath();
      ctx.arc(corner.x * dpr, corner.y * dpr, CORNER_RADIUS * dpr, 0, Math.PI * 2);
      ctx.fill();
    }
    // The frame's corners: round dots to pull, on a PDF page only.
    if (this.options.resizable) {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = accent;
      for (const corner of frameCorners(layout, view)) {
        ctx.beginPath();
        ctx.arc(corner.x * dpr, corner.y * dpr, DOT_RADIUS * dpr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  /**
   * The layer `slot` for `key`, built by `build` when the key changed. While a
   * finger is down a changed key rebuilds at most every LAYER_REBUILD_MS: the
   * one before stands in, so a drag costs a pass a few times a second.
   */
  private layer(slot: string, key: string, build: () => HTMLCanvasElement): HTMLCanvasElement {
    const held = this.layers.get(slot);
    if (held && held.key === key) return held.canvas;
    const now = performance.now();
    if (held && this.mode && now - held.at < LAYER_REBUILD_MS) {
      this.schedule();
      return held.canvas;
    }
    if (held) releaseCanvas(held.canvas);
    const canvas = build();
    this.layers.set(slot, { key, canvas, at: now });
    return canvas;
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

  private cssPoint(event: PointerEvent, canvas: HTMLCanvasElement): { x: number; y: number } {
    const box = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / Math.max(1, box.width)) * this.stage.width,
      y: ((event.clientY - box.top) / Math.max(1, box.height)) * this.stage.height,
    };
  }

  /** What the pull leaves the frame to do, for the first page. */
  private limits(start: Layout): ArrangeLimits {
    const { content, range } = this.options;
    const floor = this.options.floor ?? { left: 0, right: 0, top: 0, bottom: 0 };
    return {
      floor,
      ...(this.options.minSheet ? { minSheet: this.options.minSheet } : {}),
      resizable: this.options.resizable,
      aspect: start.frame.width / Math.max(1, start.frame.height),
      minShare: ARRANGE_SHARE_MIN,
      // The range is of the page's own size: as a share of the frame it has now.
      scale: range
        ? {
            min: (range.min * content.width) / start.frame.width,
            max: (range.max * content.width) / start.frame.width,
          }
        : null,
      lines: pageLinesOf(this.options.backdrop, content, this.paper),
    };
  }

  private bindPointer(canvas: HTMLCanvasElement): void {
    // The Pencil stays its own on iPadOS: a held Pencil would end in pointercancel
    // and Scribble would claim the stroke, as on the page (`input/stylus-touch`).
    const stylus = (event: TouchEvent): void => {
      if (cancelsStylusTouch(event.type, event.changedTouches)) event.preventDefault();
    };
    for (const type of ["touchstart", "touchmove"] as const) {
      canvas.addEventListener(type, stylus, { passive: false });
    }
    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      if (this.mode) return;
      const at = this.cssPoint(event, canvas);
      const hit = hitTest(this.layout, this.view, at, this.options.resizable);
      if (!hit) return;
      this.guideColour = this.readGuideColour();
      this.mode = {
        id: event.pointerId,
        start: this.layout,
        view: this.view,
        hit,
        moved: false,
      };
      this.from = at;
      event.preventDefault();
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or detached pointer events may not support capture.
      }
    });

    canvas.addEventListener("pointermove", (event) => {
      const mode = this.mode;
      if (!mode || mode.id !== event.pointerId) return;
      const raw = this.cssPoint(event, canvas);
      // The edge stays on view: the stage is the finger's whole world.
      const at = {
        x: Math.min(this.stage.width, Math.max(0, raw.x)),
        y: Math.min(this.stage.height, Math.max(0, raw.y)),
      };
      if (Math.hypot(raw.x - this.from.x, raw.y - this.from.y) > 6) mode.moved = true;
      const limits = this.limits(mode.start);
      const threshold = SNAP_CSS / mode.view.k;
      const page = toPage(mode.view, at);
      const hit = mode.hit;
      if (hit.kind === "corner" || hit.kind === "edge") {
        const result = dragSheet(mode.start, hit.edges, page, limits, threshold);
        this.layout = result.layout;
        this.guides = edgeGuideSegments(result.layout, result.guides);
        // The frame stays under the finger; the sheet's origin moves round it.
        this.view = {
          k: mode.view.k,
          ox: mode.view.ox + (mode.start.frame.x - result.layout.frame.x) * mode.view.k,
          oy: mode.view.oy + (mode.start.frame.y - result.layout.frame.y) * mode.view.k,
        };
      } else if (hit.kind === "handle") {
        const result = resizeFrame(mode.start, hit.handle, page, limits, threshold);
        this.layout = result.layout;
        this.guides = resizeGuideSegments(result.layout, result.guide);
      } else {
        const dx = (at.x - this.from.x) / mode.view.k;
        const dy = (at.y - this.from.y) / mode.view.k;
        const result = moveFrame(mode.start, dx, dy, limits, threshold);
        this.layout = result.layout;
        this.guides = moveGuideSegments(result.layout, result.guides);
      }
      this.schedule();
    });

    const end = (event: PointerEvent): void => {
      const mode = this.mode;
      if (!mode || mode.id !== event.pointerId) return;
      this.mode = null;
      if (canvas.hasPointerCapture?.(event.pointerId))
        canvas.releasePointerCapture(event.pointerId);
      if (mode.hit.kind === "frame" && !mode.moved) this.tapped(event, canvas);
      this.guides = [];
      // Rescale on release, so the dragged edge was under the finger all the while.
      this.refit();
      this.schedule();
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("lostpointercapture", end);
  }

  /** Where the finger came down, CSS px. */
  private from = { x: 0, y: 0 };

  /** A second tap soon after the first, on the frame: back to the middle of the sheet. */
  private tapped(event: PointerEvent, canvas: HTMLCanvasElement): void {
    const at = this.cssPoint(event, canvas);
    const now = event.timeStamp || Date.now();
    const last = this.lastTap;
    if (last && now - last.t < 350 && Math.hypot(last.x - at.x, last.y - at.y) < 30) {
      this.lastTap = null;
      this.layout = centreFrame(this.layout, this.limits(this.layout));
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
        this.layout = centreFrame(this.layout, this.limits(this.layout));
        this.guides = [];
        this.schedule();
        return;
      } else return;
      event.preventDefault();
      this.layout = nudgeFrame(this.layout, dx, dy, this.limits(this.layout));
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
