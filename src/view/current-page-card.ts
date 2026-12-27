/**
 * "Current page" in Change template (FineNotes#606): on a page that shows an
 * import (a PDF page, a scan, a picture), its own card comes first and is the
 * one chosen, so picking a page size changes the size of the import instead
 * of putting blank paper in its place. The card shows the page as it would
 * come out at the size picked.
 */

import { setIcon } from "obsidian";
import { marginSpacing } from "../canvas/margin-paper";
import { type BackdropPainter, renderPageThumbnail } from "../canvas/renderer";
import type { InkDocument, Page, PageGeometry } from "../model/document";
import {
  ResizeImportedPage,
  type TextHeight,
  isImportedPage,
  otherPagesSize,
  resizeStep,
} from "../model/page-resize";
import { t } from "../i18n/translate";

/** What the template picker needs to offer the page as it is. */
export interface CurrentPageHost {
  /** Paint the page as it would be at `size` (null: as it is), `cssWidth` CSS px wide. */
  paint(canvas: HTMLCanvasElement, size: PageGeometry | null, cssWidth: number): void;
  /** The size most of the notebook's other pages have, when this page has another. */
  otherPages: PageGeometry | null;
  /** Apply with the card chosen and a size picked. */
  onResize(size: PageGeometry): void;
}

/** `page` at `size`, as a copy; the page itself where that changes nothing. */
function resizedCopy(page: Page, size: PageGeometry | null, textHeight: TextHeight): Page {
  if (!size || !resizeStep(page, size)) return page;
  const copy = structuredClone(page);
  new ResizeImportedPage(copy, size, marginSpacing(copy), textHeight).apply({
    pages: [copy],
  } as unknown as InkDocument);
  return copy;
}

/** The host for page `page` of `pages`, or undefined where its paper is not an import. */
export function currentPageHost(
  page: Page,
  pages: readonly Page[],
  options: {
    painter: BackdropPainter;
    deviceScale: () => number;
    usePressure: boolean;
    highlighterAlpha: number;
    /** A text box's height as the page paints it (`canvas/renderer`'s `paintedTextHeight`). */
    textHeight: TextHeight;
    apply: (command: ResizeImportedPage) => void;
  },
): CurrentPageHost | undefined {
  if (!isImportedPage(page)) return undefined;
  return {
    otherPages: otherPagesSize(pages, page),
    paint: (canvas, size, cssWidth) => {
      renderPageThumbnail(
        canvas,
        resizedCopy(page, size, options.textHeight),
        options.painter,
        cssWidth,
        options.deviceScale(),
        { usePressure: options.usePressure, highlighterAlpha: options.highlighterAlpha },
      );
    },
    onResize: (size) => {
      if (resizeStep(page, size)) {
        options.apply(new ResizeImportedPage(page, size, marginSpacing(page), options.textHeight));
      }
    },
  };
}

/** The section itself: a heading as the other sections have, and the one card. */
export class CurrentPageSection {
  readonly el: HTMLElement;
  private readonly card: HTMLElement;
  private readonly canvas: HTMLCanvasElement;

  constructor(
    private readonly host: CurrentPageHost,
    private readonly width: number,
    on: { choose: () => void; activate: () => void },
  ) {
    const details = createEl("details", { cls: "goodobsidian-templates-section" });
    details.open = true;
    this.el = details;
    const summary = details.createEl("summary");
    setIcon(summary.createSpan({ cls: "goodobsidian-templates-chevron" }), "chevron-down");
    const name = t("notebooks.picker.currentPage");
    summary.createSpan({ text: name });
    const row = details.createDiv({ cls: "goodobsidian-templates-row" });
    this.card = row.createEl("button", {
      cls: "goodobsidian-template-card is-large clickable-icon",
      attr: { "aria-label": name },
    });
    this.canvas = this.card.createEl("canvas", { cls: "goodobsidian-template-preview" });
    this.card.addEventListener("click", on.choose);
    this.card.addEventListener("dblclick", on.activate);
  }

  select(chosen: boolean): void {
    this.card.toggleClass("is-selected", chosen);
    this.card.setAttribute("aria-pressed", String(chosen));
  }

  paint(size: PageGeometry | null): void {
    this.host.paint(this.canvas, size, this.width);
  }
}
