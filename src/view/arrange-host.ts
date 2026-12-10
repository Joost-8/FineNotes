/**
 * Opening the arrange editor (`arrange-modal.ts`) for the places that use it:
 * the pages of a notebook (⋯ › Margin › Arrange…) and a PDF page about to be
 * imported (Import PDF, a new notebook from a PDF). Feeding the editor:
 * a PDF page is drawn once by pdf.js with its ink over it, a paper page is
 * painted whole by the thumbnail painter, each without its margins.
 */

import type { App } from "obsidian";
import type { BackdropPainter } from "../canvas/renderer";
import type { Page, PageGeometry } from "../model/document";
import { ArrangePages, arrangeStep, marginInkOf } from "../model/arrange-command";
import type { Command } from "../model/commands";
import {
  type ArrangedRoom,
  type PageArrangement,
  arrangeBackdrop,
  arrangeFloor,
  arrangeMinSheet,
  openingArrangement,
  defaultArrangement,
  resizableFrame,
  slideScaleRange,
} from "../model/page-arrange";
import { type MarginPaperChoice, type MarginScope, withoutMargins } from "../model/page-margin";
import { turnOf } from "../model/page-turn";
import { pdfPageGeometry } from "../model/scan-commands";
import { t } from "../i18n/translate";
import { VaultBackdropRenderer } from "./backdrop-renderer";
import { ArrangeModal } from "./arrange-modal";
import { type PageDrawer, layered, pageDrawer, pdfPagePicture } from "./arrange-draw";

/**
 * The editor for the pages `reach(scope)` names, the first one shown. Done
 * hands `apply` each page in the chosen scope with the arrangement chosen
 * (each page keeps its own aspect) and the paper.
 */
export async function openArrangeMargins(options: {
  app: App;
  painter: BackdropPainter;
  scopes: readonly MarginScope[];
  scope: MarginScope;
  paper: MarginPaperChoice;
  reach: (scope: MarginScope) => Page[];
  highlighterAlpha?: number;
  apply: (command: Command) => void;
}): Promise<void> {
  // The page it was opened from, where the scope holds it; else the scope's first.
  const inScope = options.reach(options.scope);
  const here = options.reach("page")[0];
  const first = here && inScope.includes(here) ? here : inScope[0];
  if (!first) return;
  const bare = withoutMargins(first);
  const content = { width: bare.geometry.width, height: bare.geometry.height };
  const alpha = options.highlighterAlpha;
  const paintOptions = alpha === undefined ? {} : { highlighterAlpha: alpha };
  // A paper page lies on the sheet's own paper (the preview draws that); a PDF falls back to its placeholder.
  let draw: PageDrawer = pageDrawer(first, options.painter, {
    ...paintOptions,
    transparent: first.backdrop.kind !== "pdf",
  });
  let release = (): void => undefined;
  if (first.backdrop.kind === "pdf") {
    const file = options.app.vault.getFileByPath(first.backdrop.path);
    try {
      if (file) {
        const picture = await pdfPagePicture(
          await options.app.vault.readBinary(file),
          first.backdrop.page,
          first.backdrop.path,
          turnOf(first.backdrop),
        );
        release = () => picture.dispose();
        draw = layered(
          picture.draw,
          pageDrawer(first, options.painter, { ...paintOptions, transparent: true }),
        );
      }
    } catch (error) {
      console.warn("FineNotes: the arrange editor could not read the PDF", error);
    }
  }
  const initial: PageArrangement = openingArrangement(first);
  new ArrangeModal(options.app, {
    title: t("notebooks.arrange.title"),
    content,
    resizable: resizableFrame(first),
    floor: arrangeFloor(first),
    minSheet: arrangeMinSheet(first),
    marginInk: marginInkOf(first),
    range: slideScaleRange(first),
    backdrop: arrangeBackdrop(first),
    painter: options.painter,
    drawPage: draw,
    initial,
    paper: options.paper,
    scopes: options.scopes,
    scope: options.scope,
    onDone: (result) => {
      const pages = options.reach(result.scope ?? options.scope);
      // Nothing to change is no step: it would clear the redo and ask for a save.
      const targets = pages
        .map((page) => ({ page, arrangement: result.arrangement, paper: result.paper }))
        .filter((target) => arrangeStep(target.page, target.arrangement, target.paper) !== null);
      if (targets.length > 0) options.apply(new ArrangePages(targets));
    },
    onClosed: release,
  }).open();
}

/**
 * The editor for one PDF page about to be imported: `bytes` page `pageIndex`,
 * `size` PDF points, on the page size it will have in a notebook whose pages
 * are `shape`. Resolves with the arrangement and paper, or null where the
 * editor was closed without Done.
 */
export async function arrangePdfPage(options: {
  app: App;
  bytes: ArrayBuffer;
  pageIndex: number;
  size: { width: number; height: number };
  shape: PageGeometry;
  initial?: ArrangedRoom | null;
  /** The room's paper where nothing was arranged before; default lined. */
  paper?: MarginPaperChoice;
  /** The PDF's vault path or name, for its password dialog. */
  label?: string;
}): Promise<ArrangedRoom | null> {
  const picture = await pdfPagePicture(options.bytes, options.pageIndex, options.label);
  const content = pdfPageGeometry(options.shape, options.size);
  return new Promise((resolve) => {
    let chosen: ArrangedRoom | null = null;
    new ArrangeModal(options.app, {
      title: t("notebooks.arrange.title"),
      content: { width: content.width, height: content.height },
      resizable: true,
      backdrop: { kind: "pdf", path: "", page: options.pageIndex },
      // No vault to read from: only the room's paper is painted.
      painter: new VaultBackdropRenderer(null),
      drawPage: picture.draw,
      initial: options.initial?.arrangement ?? defaultArrangement(options.shape),
      paper: options.initial?.paper ?? options.paper ?? "lined",
      onDone: (result) => {
        chosen = { arrangement: result.arrangement, paper: result.paper };
      },
      onClosed: () => {
        picture.dispose();
        resolve(chosen);
      },
    }).open();
  });
}
