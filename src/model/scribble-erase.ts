/**
 * Scribble to erase as two undo steps, as in Goodnotes (FineNotes#485).
 * PURE.
 *
 * The scribble is first laid down as ink, then the erase takes it away
 * together with what it covered. So the first Undo brings back the erased
 * ink with the scribble left on the page as an ordinary stroke (shading or
 * hatching mistaken for a scribble is kept), and a second Undo removes the
 * scribble.
 */

import type { Command } from "./commands";
import type { Page, Stroke } from "./document";
import { RemoveStrokesFromPage } from "./page-commands";
import { addStrokesTimed } from "./recording-commands";

/**
 * The two steps, oldest first: add `scribble` to `page`, then remove it and
 * the strokes `erased` names. Nothing is applied: push them in order.
 */
export function scribbleEraseSteps(
  page: Page,
  scribble: Stroke,
  erased: ReadonlySet<string>,
  penDown: number | null | undefined,
  label: string,
): [Command, Command] {
  const add = addStrokesTimed(page, [scribble], penDown);
  const ids = new Set(erased);
  ids.add(scribble.id);
  return [add, new RemoveStrokesFromPage(page.id, ids, label)];
}
