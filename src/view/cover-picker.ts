/**
 * Choosing a notebook cover: a design (or none) and a colour, each design
 * previewed with the real painter in the chosen colour.
 *
 * - {@link CoverPicker} — the design rows (classic, patterns) and the colours, shared by the "New
 *   notebook" dialog and the popover below.
 * - {@link CoverPopover} — a cover page's "Change cover", hung from its
 *   thumbnail's "…" button. Every tap applies at once, so the page itself is
 *   the preview; each is an undoable step.
 *
 * Both only report a choice; the host turns it into a command.
 */

import { setIcon } from "obsidian";
import { applySwatchRim } from "./color-picker";
import {
  type CoverRuling,
  type PageGeometry,
  type SyntheticBackdrop,
  isCoverRuling,
} from "../model/document";
import type { CoverChoice } from "../model/new-notebook";
import { COVER_COLORS, COVER_SECTIONS } from "../model/templates";
import { installPopoverDismiss, paintTemplatePreview, placePopover } from "./template-picker";
import { currentLanguage, t } from "../i18n/translate";
import { fitCardNames } from "./card-name-fit";
import { docOf, shownDoc } from "./host-window";

export interface CoverPickerOptions {
  design: CoverChoice;
  /** The cover colour, hex. One of {@link COVER_COLORS}, or a colour set elsewhere. */
  paperColor: string;
  /** The geometry previews are drawn at: the notebook's page size and orientation. */
  geometry: PageGeometry;
  /** Offer "No cover" before the designs. */
  allowNone: boolean;
  /** Design preview width, CSS px. */
  previewWidth: number;
  /**
   * `pictured`: the cover is a picture (the host holds which one), drawn
   * over `design` in `paperColor`, which show when its file is missing.
   */
  onChange: (design: CoverChoice, paperColor: string, pictured: boolean) => void;
  /** Offer a picture as the cover: one more card, Lucide `image`. Left out, no card. */
  picture?: CoverPictureOption;
}

/** The picker's side of a picture cover; the host picks, keeps and saves the picture. */
export interface CoverPictureOption {
  /** The preview URL of the picture the cover shows now, or `null`: none. */
  shown: string | null;
  /**
   * Let the user choose a picture, from a menu hung on `anchor`; `done` with
   * its preview URL once it is chosen. Called inside the tap (a file picker
   * opens only from one).
   */
  choose: (anchor: HTMLElement, done: (url: string) => void) => ChoosingMenu;
  /** My covers: the pictures used before, offered again in one small row. Left out, no row. */
  mine?: MyCoversOption;
}

/** The picker's side of My covers; the host keeps the list. */
export interface MyCoversOption {
  /** Vault paths, newest first, whose file is still there. */
  paths: () => string[];
  /** A preview URL for the picture at `path`, or `null` when it cannot be shown. */
  urlOf: (path: string) => string | null;
  /** The picture at `path` is chosen as the cover; `done` with its preview URL. */
  use: (path: string, done: (url: string) => void) => void;
  /** The picture at `path` leaves the list (its file stays in the vault). */
  forget: (path: string) => void;
}

/** The menu a picture is chosen from, while it is open. */
export interface ChoosingMenu {
  readonly isOpen: boolean;
  close(): void;
}

/** The design a picture is drawn over when "No cover" was the choice: the dialog's default. */
const DEFAULT_PICTURE_DESIGN: CoverRuling = "cover-gradient";

interface DesignCard {
  root: HTMLButtonElement;
  /** `null` for "No cover", which has nothing to paint. */
  canvas: HTMLCanvasElement | null;
  preview: HTMLElement;
}

export class CoverPicker {
  readonly el: HTMLElement;
  private design: CoverChoice;
  private paperColor: string;
  private geometry: PageGeometry;
  private readonly designs = new Map<CoverChoice, DesignCard>();
  private readonly coverSwatches = new Map<string, HTMLButtonElement>();
  private readonly colorRow: HTMLElement;
  /** The picture card, when the host offers one. */
  private pictureCard: { root: HTMLButtonElement; preview: HTMLElement } | null = null;
  /** The My covers row's group, when the host offers one. */
  private mineGroup: HTMLElement | null = null;
  /** The preview URL of the picture the cover is, or `null` while it is a design. */
  private picture: string | null;
  /** The menu the picture card opened, while a picture is being chosen. */
  private menu: ChoosingMenu | null = null;

  constructor(
    parent: HTMLElement,
    private readonly options: CoverPickerOptions,
  ) {
    this.picture = options.picture?.shown ?? null;
    this.design = options.design;
    this.paperColor = options.paperColor;
    this.geometry = options.geometry;
    this.el = parent.createDiv({ cls: "goodobsidian-coverpicker" });

    const large = options.allowNone ? " is-large" : "";
    COVER_SECTIONS.forEach((section, index) => {
      const group = this.el.createDiv({ cls: "goodobsidian-coverpicker-group" });
      // A lone group needs no heading: the dialog's own "Cover" says it.
      if (COVER_SECTIONS.length > 1) {
        group.createDiv({ cls: "goodobsidian-coverpicker-heading", text: section.title });
      }
      const row = group.createDiv({ cls: "goodobsidian-coverpicker-designs" });
      if (index === 0 && options.allowNone) {
        // Every button here carries `clickable-icon` (CLAUDE.md: Obsidian pads
        // plain buttons 20 px on iPad, and fills them).
        const root = row.createEl("button", {
          cls: `goodobsidian-template-card${large} clickable-icon`,
        });
        const preview = root.createDiv({
          cls: "goodobsidian-template-preview goodobsidian-cover-none",
        });
        setIcon(preview, "ban");
        root.createDiv({
          cls: "goodobsidian-template-name",
          text: t("notebooks.cover.none"),
          attr: { lang: currentLanguage() },
        });
        root.setAttribute("aria-label", t("notebooks.cover.none"));
        root.addEventListener("click", () => this.pick("none", this.paperColor));
        this.designs.set("none", { root, canvas: null, preview });
      }
      if (index === 0 && options.picture) this.addPictureCard(row, large, options.picture);
      for (const template of section.templates) {
        const design = template.ruling as CoverRuling;
        const root = row.createEl("button", {
          cls: `goodobsidian-template-card${large} clickable-icon`,
        });
        const canvas = root.createEl("canvas", { cls: "goodobsidian-template-preview" });
        root.createDiv({
          cls: "goodobsidian-template-name",
          text: template.name.replace(/ cover$/, ""),
          attr: { lang: currentLanguage() },
        });
        root.setAttribute("aria-label", template.name);
        root.addEventListener("click", () => this.pick(design, this.paperColor));
        this.designs.set(design, { root, canvas, preview: canvas });
      }
    });
    fitCardNames(this.el);

    if (options.picture?.mine) {
      this.mineGroup = this.el.createDiv({
        cls: "goodobsidian-coverpicker-group goodobsidian-coverpicker-mine",
      });
      this.renderMine(options.picture.mine);
    }

    this.colorRow = this.el.createDiv({ cls: "goodobsidian-coverpicker-colors" });
    this.colorRow.setAttribute("role", "group");
    this.colorRow.setAttribute("aria-label", t("notebooks.cover.colour"));
    for (const color of COVER_COLORS) {
      const swatch = this.colorRow.createEl("button", {
        cls: "goodobsidian-cover-swatch clickable-icon",
      });
      // The dot *is* the cover colour, so this inline style is the value
      // itself rather than chrome (as the toolbar's ink swatches do).
      swatch.createSpan({ cls: "goodobsidian-cover-swatch-dot" }).setCssStyles({
        background: color.color,
      });
      applySwatchRim(swatch, color.color, this.colorRow);
      swatch.setAttribute("aria-label", color.label);
      swatch.setAttribute("title", color.label);
      swatch.addEventListener("click", () => {
        if (this.design === "none" || this.picture !== null) return;
        this.pick(this.design, color.color);
      });
      this.coverSwatches.set(color.color, swatch);
    }

    this.repaint();
    this.sync();
  }

  /** The notebook's size or orientation changed: redraw the previews to match. */
  setGeometry(geometry: PageGeometry): void {
    this.geometry = geometry;
    this.repaint();
    this.mineGroup
      ?.querySelectorAll<HTMLElement>(".goodobsidian-template-preview")
      .forEach((el) => {
        el.setCssStyles({ aspectRatio: `${geometry.width} / ${geometry.height}` });
      });
  }

  /**
   * My covers: one row of the pictures used before, newest first, only while
   * there are any. Tap to use one; the small ✕ takes it off the list.
   */
  private renderMine(mine: MyCoversOption): void {
    const group = this.mineGroup;
    if (!group) return;
    group.empty();
    const shown = mine
      .paths()
      .map((path) => ({ path, url: mine.urlOf(path) }))
      .filter((item): item is { path: string; url: string } => item.url !== null);
    group.toggleClass("is-empty", shown.length === 0);
    if (shown.length === 0) return;
    group.createDiv({ cls: "goodobsidian-coverpicker-heading", text: t("notebooks.cover.mine") });
    const row = group.createDiv({ cls: "goodobsidian-coverpicker-designs" });
    const large = this.options.allowNone ? " is-large" : "";
    for (const { path, url } of shown) {
      const cell = row.createDiv({ cls: "goodobsidian-coverpicker-mine-cell" });
      const root = cell.createEl("button", {
        cls: `goodobsidian-template-card${large} clickable-icon`,
        attr: { "aria-label": path.split("/").pop() ?? path },
      });
      const preview = root.createDiv({
        cls: "goodobsidian-template-preview goodobsidian-cover-picture has-picture",
      });
      preview.setCssStyles({ aspectRatio: `${this.geometry.width} / ${this.geometry.height}` });
      preview.createEl("img", { attr: { src: url, alt: "", draggable: "false" } });
      root.addEventListener("click", () => {
        mine.use(path, (shownUrl) => {
          this.picture = shownUrl;
          if (this.design === "none") this.design = DEFAULT_PICTURE_DESIGN;
          this.showPicture(shownUrl);
          this.sync();
          this.options.onChange(this.design, this.paperColor, true);
        });
      });
      const forget = cell.createEl("button", {
        cls: "goodobsidian-coverpicker-mine-forget clickable-icon",
        attr: { "aria-label": t("common.remove") },
      });
      setIcon(forget, "x");
      forget.addEventListener("click", () => {
        mine.forget(path);
        this.renderMine(mine);
      });
    }
  }

  /** My covers changed (a picture was just used): show the list as it is now. */
  refreshMine(): void {
    const mine = this.options.picture?.mine;
    if (mine) this.renderMine(mine);
  }

  /**
   * "Picture": the `image` icon until one is chosen, then the picture itself,
   * cropped to the cover's shape as the cover draws it. A tap always lets the
   * user choose (again); the cover becomes the picture once one is chosen.
   */
  private addPictureCard(row: HTMLElement, large: string, picture: CoverPictureOption): void {
    const name = t("notebooks.cover.picture");
    const root = row.createEl("button", {
      cls: `goodobsidian-template-card${large} clickable-icon`,
      attr: { "aria-label": name },
    });
    const preview = root.createDiv({
      cls: "goodobsidian-template-preview goodobsidian-cover-picture",
    });
    root.createDiv({
      cls: "goodobsidian-template-name",
      text: name,
      attr: { lang: currentLanguage() },
    });
    this.pictureCard = { root, preview };
    this.showPicture(this.picture);
    root.addEventListener("click", () => {
      // A second tap on the card closes its menu.
      if (this.choosing) {
        this.menu?.close();
        return;
      }
      this.menu = picture.choose(root, (url) => {
        this.picture = url;
        // A picture is drawn over a design: the one in use, else the first offered.
        if (this.design === "none") this.design = DEFAULT_PICTURE_DESIGN;
        this.showPicture(url);
        this.sync();
        this.options.onChange(this.design, this.paperColor, true);
      });
    });
  }

  /** A picture is being chosen: its menu is open, over or beside the picker. */
  get choosing(): boolean {
    return this.menu?.isOpen ?? false;
  }

  /** The picture card shows `url` (the chosen picture) or, with none, the `image` icon. */
  private showPicture(url: string | null): void {
    const preview = this.pictureCard?.preview;
    if (!preview) return;
    preview.empty();
    preview.toggleClass("has-picture", url !== null);
    if (url === null) {
      setIcon(preview, "image");
      return;
    }
    preview.createEl("img", { attr: { src: url, alt: "", draggable: "false" } });
  }

  private pick(design: CoverChoice, paperColor: string): void {
    const recolour = paperColor !== this.paperColor;
    this.design = design;
    this.paperColor = paperColor;
    // A design or "No cover" takes the place of the picture.
    this.picture = null;
    if (recolour) this.repaint();
    this.sync();
    this.options.onChange(design, paperColor, false);
  }

  private repaint(): void {
    const { width, height } = this.geometry;
    for (const [design, card] of this.designs) {
      if (card.canvas && design !== "none") {
        const backdrop: SyntheticBackdrop = { kind: design, paperColor: this.paperColor };
        paintTemplatePreview(card.canvas, backdrop, this.geometry, this.options.previewWidth);
      } else {
        card.preview.setCssStyles({ aspectRatio: `${width} / ${height}` });
      }
    }
    this.pictureCard?.preview.setCssStyles({ aspectRatio: `${width} / ${height}` });
  }

  private sync(): void {
    const pictured = this.picture !== null;
    for (const [design, card] of this.designs) {
      const active = !pictured && design === this.design;
      card.root.toggleClass("is-selected", active);
      card.root.setAttribute("aria-pressed", String(active));
    }
    if (this.pictureCard) {
      this.pictureCard.root.toggleClass("is-selected", pictured);
      this.pictureCard.root.setAttribute("aria-pressed", String(pictured));
    }
    // A picture fills the cover: its colour only shows where the picture is missing.
    const none = this.design === "none" || pictured;
    this.colorRow.toggleClass("is-disabled", none);
    const current = this.paperColor.toLowerCase();
    for (const [color, swatch] of this.coverSwatches) {
      const active = color === current;
      swatch.disabled = none;
      swatch.toggleClass("is-selected", active);
      swatch.setAttribute("aria-pressed", String(active));
    }
  }
}

// --- Change cover -----------------------------------------------------------

export interface CoverPopoverOptions {
  /** The cover page's backdrop now. */
  backdrop: SyntheticBackdrop;
  geometry: PageGeometry;
  /** A design or colour was tapped; the host applies it as an undoable command. */
  onPick: (backdrop: SyntheticBackdrop) => void;
  /** A picture as the cover; the host applies a chosen one itself. */
  picture?: CoverPictureOption;
}

/** Eight 44 px colour swatches a row, plus the popover's padding. */
const POPOVER_WIDTH = 392;
const PREVIEW_WIDTH = 56;

export class CoverPopover {
  private readonly el: HTMLElement;
  private readonly dispose: Array<() => void> = [];
  private closed = false;

  constructor(anchor: HTMLElement, options: CoverPopoverOptions) {
    this.el = shownDoc().body.createDiv({ cls: "goodobsidian-addpage goodobsidian-coverpopover" });
    this.el.setAttribute("role", "dialog");
    this.el.setAttribute("aria-label", t("notebooks.cover.change"));
    this.el.createDiv({ cls: "goodobsidian-addpage-title", text: t("notebooks.cover.change") });
    const kind = options.backdrop.kind;
    const picker = new CoverPicker(this.el, {
      design: isCoverRuling(kind) ? kind : "cover-plain",
      paperColor: options.backdrop.paperColor ?? COVER_COLORS[0].color,
      geometry: options.geometry,
      allowNone: false,
      previewWidth: PREVIEW_WIDTH,
      // A design or colour leaves the picture behind; a picture the host applied as it came.
      onChange: (design, paperColor, pictured) => {
        if (design !== "none" && !pictured) options.onPick({ kind: design, paperColor });
      },
      ...(options.picture ? { picture: options.picture } : {}),
    });
    placePopover(this.el, anchor, POPOVER_WIDTH);
    this.dispose.push(
      installPopoverDismiss(
        this.el,
        anchor,
        // A tap in the picture menu, or in the vault's picture list it opens, keeps this open.
        () => {
          if (!picker.choosing && !docOf(this.el).querySelector(".modal-container")) this.close();
        },
        () => placePopover(this.el, anchor, POPOVER_WIDTH),
      ),
    );
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const d of this.dispose) d();
    this.el.remove();
  }
}
