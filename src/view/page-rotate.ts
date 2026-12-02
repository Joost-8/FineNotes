/**
 * Rotate page in a page's menu (FineNotes#387): the view's side of
 * `model/page-turn.ts`. Kept out of `ink-view.ts`, which only routes the
 * menu's choice here.
 */

import { Notice } from "obsidian";
import { TurnPage, pageTurnRefusal } from "../model/page-turn";
import type { InkSurface } from "./ink-surface";

/**
 * Turn page `index` a quarter turn clockwise, as one undo step, and keep it
 * in view. A page that cannot turn says why. False when nothing turned.
 */
export function rotatePage(surface: InkSurface, index: number): boolean {
  const doc = surface.document;
  const page = doc.pages[index];
  if (!page) return false;
  const refusal = pageTurnRefusal(doc, page);
  if (refusal) {
    new Notice(refusal);
    return false;
  }
  // Text boxes and tables keep their middle at the height they are drawn.
  const { textBoxes, tables } = page;
  const heights = surface.measuredHeights({ pageId: page.id, textBoxes, tables });
  surface.applyCommand(new TurnPage(page.id, heights));
  surface.goToPage(index, true);
  return true;
}
