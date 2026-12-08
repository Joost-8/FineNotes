/**
 * A board's bookmarked spots in the page sidebar (FineNotes#440), under the
 * board's own thumbnail: a small picture of each spot, as the view showed it
 * when it was bookmarked, with the sidebar's red ribbon at its corner. A tap
 * on the picture goes back there; a tap on the ribbon takes the bookmark off,
 * as the ribbon does for a page. No names: the picture is what tells two
 * spots apart.
 *
 *   .goodobsidian-thumb-spots           (hidden when the board has none)
 *     button.goodobsidian-thumb-spot × N
 *       canvas.goodobsidian-thumb-spot-canvas
 *       span.goodobsidian-thumb-ribbon    (filled: these are all bookmarked)
 */

import { setIcon } from "obsidian";
import { t } from "../i18n/translate";
import { renderPageThumbnail } from "../canvas/renderer";
import type { BoardSpotMark, Page } from "../model/document";
import { spotBox } from "../model/board-spots";
import { pageSignature } from "../model/page-signature";
import type { PageSidebarRenderOptions } from "./page-sidebar";
import { releaseCanvas } from "./image-import";
import { isElement } from "./host-window";

/** A spot's picture is this wide, CSS px: two fit under a thumbnail. */
export const SPOT_THUMB_WIDTH = 56;

/** What a tap on a spot does, by the board's page index. */
export interface SpotStripActions {
  goTo: (index: number, spot: BoardSpotMark) => void;
  remove: (index: number, spot: BoardSpotMark) => void;
}

interface SpotView {
  button: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  spot: BoardSpotMark;
  painted: string;
}

export class SpotStrip {
  readonly el: HTMLElement;
  private views: SpotView[] = [];
  private page: Page | null = null;
  private index = -1;

  constructor(private readonly actions: SpotStripActions) {
    this.el = createDiv({ cls: "goodobsidian-thumb-spots is-hidden" });
    this.el.addEventListener("click", (event) => {
      const target = isElement(event.target) ? event.target : null;
      const button = target?.closest<HTMLElement>(".goodobsidian-thumb-spot");
      const view = this.views.find((v) => v.button === button);
      if (!view || !this.page) return;
      event.stopPropagation();
      if (target?.closest(".goodobsidian-thumb-ribbon")) this.actions.remove(this.index, view.spot);
      else this.actions.goTo(this.index, view.spot);
    });
  }

  /** Show `page`'s spots (page `index`), painting those that changed. */
  sync(page: Page, index: number, render: PageSidebarRenderOptions, dpr: number): void {
    this.page = page;
    this.index = index;
    const spots = page.spots ?? [];
    this.el.toggleClass("is-hidden", spots.length === 0);
    while (this.views.length > spots.length) {
      const view = this.views.pop();
      if (view) {
        releaseCanvas(view.canvas);
        view.button.remove();
      }
    }
    while (this.views.length < spots.length)
      this.views.push(this.makeView(spots[this.views.length]));
    const content = pageSignature(page);
    spots.forEach((spot, i) => {
      const view = this.views[i];
      view.spot = spot;
      const key = `${content}|${spot.x}|${spot.y}|${spot.zoom}|${render.paper.night === true}`;
      if (key === view.painted) return;
      view.painted = key;
      renderPageThumbnail(view.canvas, page, render.painter, SPOT_THUMB_WIDTH, dpr, {
        usePressure: render.usePressure,
        highlighterAlpha: render.highlighterAlpha,
        paper: render.paper,
        images: render.images,
        crop: spotBox(spot, page.geometry),
      });
    });
  }

  /** Paint every picture again at the next sync (a picture or a PDF page arrived). */
  invalidate(): void {
    for (const view of this.views) view.painted = "";
  }

  /** Give the pictures' memory back. */
  release(): void {
    for (const view of this.views) {
      releaseCanvas(view.canvas);
      view.painted = "";
    }
  }

  private makeView(spot: BoardSpotMark): SpotView {
    const button = this.el.createEl("button", { cls: "goodobsidian-thumb-spot clickable-icon" });
    button.setAttribute("aria-label", t("view.sidebar.goToSpot"));
    const canvas = button.createEl("canvas", { cls: "goodobsidian-thumb-spot-canvas" });
    const ribbon = button.createSpan({ cls: "goodobsidian-thumb-ribbon" });
    ribbon.setAttribute("aria-label", t("view.sidebar.removeBookmark"));
    setIcon(ribbon, "bookmark");
    return { button, canvas, spot, painted: "" };
  }
}
