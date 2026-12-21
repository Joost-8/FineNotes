/**
 * Copying a link to a spot on a page, and saying so when a followed one leads
 * nowhere any more (discussion #571). What the link says, and where it leads,
 * is `model/spot-link.ts`; the surface shows the spot (`showSpot`).
 */

import { type App, Notice, Platform, type TFile } from "obsidian";
import { t } from "../i18n/translate";
import type { InkDocument, Page } from "../model/document";
import { type FoundSpot, anchorOf, spotSubpath, spotWords } from "../model/spot-link";
import type { SpotSource } from "./copy-link-action";
import type { InkSurface } from "./ink-surface";
import { pageLinkLabel } from "./page-embed-model";
import { writeSystemTextLater } from "./system-clipboard";

/** How long the words of the ink may take before the link is copied without them. */
const READ_MS = 3000;

type ReadInk = (page: Page, strokeIds: string[]) => Promise<{ text: string }>;

/** What the selection says: its typed or PDF text, else its handwriting as `read` reads it. */
async function wordsOf(page: Page, spot: SpotSource, read: ReadInk): Promise<string> {
  const boxes = spot.elements?.textBoxes ?? [];
  const typed = spotWords(spot.text ?? boxes.map((box) => box.text).join(" "));
  const ink = (spot.elements?.strokes ?? []).filter((s) => !s.shape && s.tool !== "highlighter");
  if (typed || ink.length === 0) return typed;
  const ids = ink.map((stroke) => stroke.id);
  const late = new Promise<string>((done) => window.setTimeout(() => done(""), READ_MS));
  const said = read(page, ids).then(
    (found) => found.text,
    () => "",
  );
  return spotWords(await Promise.race([said, late]));
}

/** Copy a link to `spot` of `file`, in the vault's own link style. The notebook is only read. */
export function copySpotLink(
  app: App,
  file: TFile | null,
  doc: InkDocument | undefined,
  spot: SpotSource,
  read: ReadInk,
): void {
  const page = doc?.pages[spot.index];
  if (!file || !page) return;
  const number = spot.index + 1;
  const id = spot.elements ? anchorOf(page, spot.elements, spot.bounds) : null;
  const subpath = spotSubpath(number, spot.bounds, id);
  const link = wordsOf(page, spot, read).then((words) => {
    const label = words || pageLinkLabel(file.basename, number);
    return app.fileManager.generateMarkdownLink(file, "", subpath, label);
  });
  void writeSystemTextLater(link, Platform.isIosApp).then(
    () => new Notice(t("view.link.copied")),
    () => new Notice(t("view.clipboardUnavailable")),
  );
}

/**
 * Show where a followed link leads, or say in a line that it is gone: then
 * the notebook opens on page `otherwise`, where it was left.
 */
export function showFoundSpot(
  surface: InkSurface,
  spot: FoundSpot,
  otherwise: number | null = null,
): void {
  if (spot.index === null) {
    new Notice(t("view.link.spotGone"));
    if (otherwise !== null) surface.goToPage(otherwise);
  } else if (spot.rect) surface.showSpot(spot.index, spot.rect);
  else surface.goToPage(spot.index);
}
