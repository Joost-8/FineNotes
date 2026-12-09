/**
 * What a board's layers show as words and choices (FineNotes#440): a
 * layer's name as the user reads it, the Layers button's mark, the lasso
 * menu's "Move to layer ›" rows, and what a press on a panel row ends in.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Page } from "../model/document";
import { type BoardLayer, hasLayers, isLocked, layerNumber, layersOf } from "../model/layers";
import { t } from "../i18n/translate";
import type { SelectionAction } from "./selection-bar-model";

/** A layer's name, or "Layer 2" by its place in the stack until it is named. */
export function layerLabel(page: Pick<Page, "layers">, layer: BoardLayer): string {
  return layer.name || t("toolbar.layers.layerN", { n: layerNumber(page, layer.id) });
}

/** What the Layers button shows: the active layer's number, and whether it is locked. */
export interface LayersMark {
  number: number;
  locked: boolean;
  /** The active layer's name, for the button's label. */
  name: string;
}

/** The mark for `page` with `active` the layer written on; null where the page has no layers. */
export function layersMark(page: Pick<Page, "layers">, active: string): LayersMark | null {
  if (!hasLayers(page)) return null;
  const layer = layersOf(page).find((each) => each.id === active) ?? layersOf(page)[0];
  return {
    number: layerNumber(page, layer.id),
    locked: isLocked(page, layer.id),
    name: layerLabel(page, layer),
  };
}

/**
 * The lasso menu's "Move to layer ›": one row per other layer, top first,
 * a locked one greyed. None on a page without layers.
 */
export function moveToLayerActions(
  page: Pick<Page, "layers">,
  active: string,
  move: (target: string) => void,
): SelectionAction[] {
  if (!hasLayers(page)) return [];
  const submenu = { label: t("surface.selectionBar.moveToLayer"), icon: "layers" };
  return [...layersOf(page)]
    .reverse()
    .filter((layer) => layer.id !== active)
    .map((layer) => ({
      id: `layer:${layer.id}`,
      icon: "layers",
      label: layerLabel(page, layer),
      group: "layers",
      enabled: layer.locked !== true,
      submenu,
      run: () => move(layer.id),
    }));
}

/**
 * What a press on a row of the Layers panel ends in:
 *
 * - a tap: the active row's menu, another row made active, or, on the row
 *   showing its Delete block, the block put away;
 * - a hold let go where it was: the row's Delete block (`reveal`), unless the
 *   board has one layer, which cannot go;
 * - a hold dragged: the row moved in the stack, or dropped back unmoved.
 */
export type RowPressEnd = "menu" | "activate" | "dismiss" | "reveal" | "move" | "drop";

export interface RowPress {
  /** Held long enough to lift. */
  lifted: boolean;
  /** Moved after it lifted: a drag, not a hold. */
  dragged: boolean;
  /** Its place in the stack changed. */
  moved: boolean;
  active: boolean;
  /** The row shows its Delete block now. */
  revealed: boolean;
  /** The board has more than one layer. */
  deletable: boolean;
}

export function rowPressEnd(press: RowPress): RowPressEnd {
  if (press.lifted && press.dragged) return press.moved ? "move" : "drop";
  if (press.lifted) return press.deletable ? "reveal" : "drop";
  if (press.revealed) return "dismiss";
  return press.active ? "menu" : "activate";
}
