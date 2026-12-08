/**
 * What a board's layers show as words and choices (FineNotes#440): a
 * layer's name as the user reads it, the Layers button's mark, and the
 * lasso menu's "Move to layer ›" rows.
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
