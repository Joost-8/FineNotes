/** A document's pages as a grid of tiles to tick: Export's, and Import PDF's (#495). */

import { setIcon } from "obsidian";
import { allPages } from "../export/page-range";
import { t } from "../i18n/translate";
import { releaseCanvas } from "./image-import";

/** Width of a page tile in the grid, CSS px; the grid fits as many per row as it can. */
const TILE_WIDTH = 112;

export interface PageGridHost {
  pageCount: number;
  /** 0-based page being read, where one is. */
  currentPage?: number;
  /** A page's size, for its preview's shape. */
  pageSize: (index: number) => { width: number; height: number };
  /** Paint page `index`'s preview into `canvas`, `cssWidth` CSS px wide. */
  paintPreview: (canvas: HTMLCanvasElement, index: number, cssWidth: number) => Promise<void>;
  /** False: the pages keep their own order, so a chosen one is ticked, not numbered. */
  ordered?: boolean;
}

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
export class PageGrid {
  private readonly el: HTMLElement;
  private readonly tiles: Tile[] = [];
  private readonly observer: IntersectionObserver;
  private painting = false;
  private destroyed = false;

  constructor(
    parent: HTMLElement,
    private readonly host: PageGridHost,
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

/** A page's shape, as CSS takes it. */
export function aspectOf(size: { width: number; height: number }): string {
  return size.width > 0 && size.height > 0 ? `${size.width} / ${size.height}` : "1 / 1.414";
}
