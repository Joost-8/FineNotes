/**
 * This device's view of a board's layers (FineNotes#440): which layer the
 * tools write on and which are hidden. As in Goodnotes, it is the device's,
 * not the notebook's: hiding answers on the iPad leaves the laptop showing
 * them, and two devices can write on two layers at once. The view keeps it
 * in Obsidian's vault-scoped local storage, as it keeps where each notebook
 * was left (`model/last-page`); nothing is written into the note.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Page } from "./document";
import { findLayer, hasLayers, layersOf } from "./layers";

/** One board's view on this device. */
export interface BoardLayerView {
  /** The layer the tools write on; absent: the topmost unlocked one. */
  active?: string;
  /** Hidden layers, by id. */
  hidden?: string[];
}

/** Every board's view, by {@link layerViewKey}. */
export type LayerViews = Record<string, BoardLayerView>;

/** At most this many boards are remembered; the oldest go first. */
export const MAX_LAYER_VIEWS = 200;

/** The key of a board's view: its notebook's path and its page id. */
export function layerViewKey(path: string, pageId: string): string {
  return `${path}#${pageId}`;
}

/**
 * The layer the tools write on: the view's, while the board lists it,
 * else the topmost unlocked layer (the topmost when all are locked).
 */
export function activeLayer(page: Pick<Page, "layers">, view: BoardLayerView | undefined): string {
  const layers = layersOf(page);
  if (view?.active !== undefined && layers.some((layer) => layer.id === view.active))
    return view.active;
  const open = layers.filter((layer) => layer.locked !== true);
  return (open[open.length - 1] ?? layers[layers.length - 1]).id;
}

/** The hidden layers the board still lists. None on a board without layers. */
export function hiddenLayers(
  page: Pick<Page, "layers">,
  view: BoardLayerView | undefined,
): Set<string> {
  if (!hasLayers(page) || !view?.hidden) return new Set();
  return new Set(view.hidden.filter((id) => findLayer(page, id) !== null));
}

/** The view with `id` made active. */
export function withActive(view: BoardLayerView | undefined, id: string): BoardLayerView {
  return { ...view, active: id };
}

/** The view with layer `id` hidden or shown. */
export function withHidden(
  view: BoardLayerView | undefined,
  id: string,
  hidden: boolean,
): BoardLayerView {
  const rest = (view?.hidden ?? []).filter((each) => each !== id);
  const out: BoardLayerView = { ...view };
  const next = hidden ? [...rest, id] : rest;
  if (next.length > 0) out.hidden = next;
  else delete out.hidden;
  return out;
}

/** The store with `key` set to `view`, newest last, at most {@link MAX_LAYER_VIEWS}. */
export function storeLayerView(views: LayerViews, key: string, view: BoardLayerView): LayerViews {
  const entries = Object.entries(views).filter(([each]) => each !== key);
  const empty = view.active === undefined && (view.hidden?.length ?? 0) === 0;
  if (!empty) entries.push([key, view]);
  return Object.fromEntries(entries.slice(-MAX_LAYER_VIEWS));
}

/** The store as read back from local storage, anything malformed left out. */
export function readLayerViews(raw: unknown): LayerViews {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const out: LayerViews = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== "object" || value === null) continue;
    const { active, hidden } = value as { active?: unknown; hidden?: unknown };
    const view: BoardLayerView = {};
    if (typeof active === "string" && active.length > 0) view.active = active;
    if (Array.isArray(hidden)) {
      const ids = hidden.filter((id): id is string => typeof id === "string" && id.length > 0);
      if (ids.length > 0) view.hidden = ids;
    }
    if (view.active !== undefined || view.hidden !== undefined) out[key] = view;
  }
  return out;
}
