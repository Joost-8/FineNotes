/**
 * Layers on boards (FineNotes#440): a board is a stack of transparent
 * sheets, and every tool writes on one of them, the active layer.
 *
 * In the file a board with one layer has nothing of this: no list and no
 * tags, as before layers. From the second layer on, the page keeps its
 * layers ({@link Page.layers}, bottom first by their order key `at`) and
 * each element on any layer but the first names its layer (`layer`). An
 * element without a tag is on the first layer ({@link FIRST_LAYER}); an
 * element naming a layer the board does not list (a layer deleted on
 * another device while this one drew on it) is drawn and edited as part of
 * the lowest layer, so nothing is ever lost.
 *
 * Which layers are hidden and which is active belongs to the device, not
 * the file (`layer-view.ts`): as in Goodnotes, hiding a layer on the iPad
 * leaves it shown on the laptop.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Page } from "./document";
import { keyBetween } from "./order-keys";

/** One sheet of a board. */
export interface BoardLayer {
  /** Unique on the board. The first layer is always {@link FIRST_LAYER}. */
  id: string;
  /** What the user calls it; "Layer 2" until renamed. */
  name: string;
  /**
   * Its place in the stack, bottom first: base-36 order keys
   * (`order-keys.ts`), compared by code unit, then by id. Two devices that
   * move two layers at once each keep theirs.
   */
  at: string;
  /** Nothing can be drawn, erased or moved on it until it is unlocked. */
  locked?: true;
}

/** The id of a board's first layer, the one untagged elements are on. */
export const FIRST_LAYER = "l1";

/** As in Goodnotes: the panel then never scrolls. */
export const MAX_LAYERS = 5;

/** Anything that can sit on a layer. */
export interface Layered {
  layer?: string;
}

/** The element lists of a page whose entries sit on layers. */
export const LAYERED_LISTS = [
  "strokes",
  "images",
  "textBoxes",
  "tables",
  "graphs",
  "equations",
  "connectors",
] as const;

export type LayeredList = (typeof LAYERED_LISTS)[number];

/** A layer's name is cut to this many characters on reading. */
export const MAX_LAYER_NAME = 60;

const ORDER_KEY = /^[0-9a-z]{1,64}$/;

/**
 * A board's layers as read from a file: each with an id, a name and an
 * order key, the first of two with one id kept. Fewer than two left: none,
 * as a board with one layer has no list.
 */
export function readLayers(raw: unknown): BoardLayer[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BoardLayer[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const { id, name, at, locked } = entry as Record<string, unknown>;
    if (typeof id !== "string" || id.length === 0 || id.length > 64 || seen.has(id)) continue;
    if (typeof at !== "string" || !ORDER_KEY.test(at)) continue;
    seen.add(id);
    const layer: BoardLayer = {
      id,
      name:
        typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, MAX_LAYER_NAME) : "",
      at,
    };
    if (locked === true) layer.locked = true;
    out.push(layer);
  }
  return out.length > 1 ? out : [];
}

/** Whether the page has layers: a list of two or more. */
export function hasLayers(page: Pick<Page, "layers">): boolean {
  return (page.layers?.length ?? 0) > 1;
}

function byPlace(a: BoardLayer, b: BoardLayer): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The page's layers, bottom first. A page without layers has one, the
 * first, named `firstName`.
 */
export function layersOf(page: Pick<Page, "layers">, firstName = ""): BoardLayer[] {
  if (!hasLayers(page)) return [{ id: FIRST_LAYER, name: firstName, at: "i" }];
  return [...(page.layers ?? [])].sort(byPlace);
}

/** The id an element is tagged with: its `layer`, or the first layer's. */
export function taggedLayer(element: Layered): string {
  return element.layer ?? FIRST_LAYER;
}

/**
 * The layer `id` stands for on the page: itself when the page lists it,
 * else the lowest layer.
 */
export function resolveLayer(page: Pick<Page, "layers">, id: string): string {
  const layers = layersOf(page);
  return layers.some((layer) => layer.id === id) ? id : layers[0].id;
}

/** The layer an element is on, as the page sees it ({@link resolveLayer}). */
export function layerOf(page: Pick<Page, "layers">, element: Layered): string {
  if (!hasLayers(page)) return FIRST_LAYER;
  return resolveLayer(page, taggedLayer(element));
}

/**
 * Whether `element` is on layer `id` of the page. On a page without layers
 * every element is on every id asked about, so a tool that filters by the
 * active layer filters nothing there.
 */
export function isOnLayer(page: Pick<Page, "layers">, element: Layered, id: string): boolean {
  if (!hasLayers(page)) return true;
  return layerOf(page, element) === resolveLayer(page, id);
}

/** The layer with id `id`, or `null`. */
export function findLayer(page: Pick<Page, "layers">, id: string): BoardLayer | null {
  return (page.layers ?? []).find((layer) => layer.id === id) ?? null;
}

/** Whether layer `id` is locked. */
export function isLocked(page: Pick<Page, "layers">, id: string): boolean {
  if (!hasLayers(page)) return false;
  return findLayer(page, resolveLayer(page, id))?.locked === true;
}

/** Its place in the stack counted from the bottom, from 1: the number the Layers button shows. */
export function layerNumber(page: Pick<Page, "layers">, id: string): number {
  const layers = layersOf(page);
  const index = layers.findIndex((layer) => layer.id === resolveLayer(page, id));
  return index + 1;
}

/**
 * An id for a new layer, not used on the page: `l2`, `l3`, … followed by
 * `nonce` (a few random letters the view makes), so two devices that each
 * add a layer at once make two layers, not one.
 */
export function newLayerId(page: Pick<Page, "layers">, nonce = ""): string {
  const taken = new Set(layersOf(page).map((layer) => layer.id));
  let n = 2;
  while (taken.has(`l${n}${nonce}`)) n++;
  return `l${n}${nonce}`;
}

/** The order key for a layer put just above layer `below` (`null`: at the bottom). */
export function keyAbove(page: Pick<Page, "layers">, below: string | null): string {
  const layers = layersOf(page);
  if (below === null) return keyBetween(null, layers[0]?.at ?? null);
  const index = layers.findIndex((layer) => layer.id === below);
  const low = layers[index]?.at ?? layers[layers.length - 1].at;
  const high = index >= 0 && index + 1 < layers.length ? layers[index + 1].at : null;
  // Two layers can share a key (made on two devices at once); then go just above the lower.
  return high !== null && high > low ? keyBetween(low, high) : keyBetween(low, null);
}

/**
 * The order key that puts the layer at `from` (bottom-first index) at `to`,
 * between its new neighbours.
 */
export function keyForMove(page: Pick<Page, "layers">, from: number, to: number): string | null {
  const layers = layersOf(page);
  if (from < 0 || from >= layers.length || to < 0 || to >= layers.length || from === to)
    return null;
  const others = layers.filter((_, i) => i !== from);
  const low = to > 0 ? others[to - 1].at : null;
  const high = to < others.length ? others[to].at : null;
  if (low !== null && high !== null && !(low < high)) return keyBetween(low, null);
  return keyBetween(low, high);
}

/** The element lists of a page, as arrays that can be walked (absent ones empty). */
export function layeredLists(page: Page): Array<{ list: LayeredList; items: Layered[] }> {
  return LAYERED_LISTS.map((list) => ({ list, items: page[list] ?? [] }));
}

/** How many elements are on layer `id`. */
export function countOnLayer(page: Page, id: string): number {
  let count = 0;
  for (const { items } of layeredLists(page)) {
    for (const item of items) if (layerOf(page, item) === id) count++;
  }
  return count;
}

/**
 * The layers to paint, bottom first, given the ids hidden on this device.
 * A page without layers paints its one layer.
 */
export function shownLayers(page: Pick<Page, "layers">, hidden: ReadonlySet<string>): string[] {
  return layersOf(page)
    .map((layer) => layer.id)
    .filter((id) => !hidden.has(id));
}

/**
 * Whether `element` is on the topmost layer shown, so nothing on the board
 * lies over it: a new stroke there can be drawn straight onto cached
 * tiles. Always true on a page without layers.
 */
export function onTopLayer(
  page: Pick<Page, "layers">,
  element: Layered,
  hidden: ReadonlySet<string>,
): boolean {
  if (!hasLayers(page)) return true;
  const shown = shownLayers(page, hidden);
  return shown.length > 0 && shown[shown.length - 1] === layerOf(page, element);
}

/**
 * What the page's tiles depend on beyond the page itself: the hidden
 * layers, sorted. Empty when nothing is hidden, so a board without hidden
 * layers keeps the tile keys it has always had.
 */
export function hiddenSignature(page: Pick<Page, "layers">, hidden: ReadonlySet<string>): string {
  if (!hasLayers(page) || hidden.size === 0) return "";
  return layersOf(page)
    .map((layer) => layer.id)
    .filter((id) => hidden.has(id))
    .join(",");
}

/**
 * The elements of `items` on the shown layers, or all of them when the page
 * has no layers or none is hidden. Keeps their order.
 */
export function onShownLayers<T extends Layered>(
  page: Pick<Page, "layers">,
  items: readonly T[],
  hidden: ReadonlySet<string>,
): T[] {
  if (!hasLayers(page) || hidden.size === 0) return items as T[];
  return items.filter((item) => !hidden.has(layerOf(page, item)));
}

/**
 * The elements of `items` on layer `id`, in their order; all of them on a
 * page without layers.
 */
export function onLayer<T extends Layered>(
  page: Pick<Page, "layers">,
  items: readonly T[],
  id: string,
): T[] {
  if (!hasLayers(page)) return items as T[];
  const want = resolveLayer(page, id);
  return items.filter((item) => layerOf(page, item) === want);
}

/**
 * A copy of `page` holding only what is on the shown layers, for what
 * leaves the board (export, thumbnails, the AI). The page itself when
 * nothing is hidden.
 */
export function withShownLayers(page: Page, hidden: ReadonlySet<string>): Page {
  if (!hasLayers(page) || hidden.size === 0) return page;
  const out: Page = { ...page };
  for (const list of LAYERED_LISTS) {
    const items = page[list] as Layered[] | undefined;
    if (items)
      (out as unknown as Record<string, unknown>)[list] = onShownLayers(page, items, hidden);
  }
  return out;
}

/**
 * A copy of `page` for what draws a page in one pass (an export): only the
 * shown layers' elements, each list in layer order, bottom first, then in
 * page order. The page itself when it has no layers.
 */
export function flattenLayers(page: Page, hidden: ReadonlySet<string>): Page {
  if (!hasLayers(page)) return page;
  const sheets = paintLayers(page, hidden);
  const out: Page = { ...page };
  for (const list of LAYERED_LISTS) {
    if (!page[list]) continue;
    (out as unknown as Record<string, unknown>)[list] = sheets.flatMap(
      (sheet) => (sheet[list] as Layered[] | undefined) ?? [],
    );
  }
  return out;
}

/** `items` of `page` on its shown layers, bottom layer first, in page order within one. */
export function shownInLayers<T extends Layered>(
  page: Page,
  items: readonly T[],
  hidden: ReadonlySet<string>,
): readonly T[] {
  if (!hasLayers(page)) return items;
  return shownLayers(page, hidden).flatMap((id) => onLayer(page, items, id));
}

/**
 * The element lists of `page`, layer by layer, bottom first, for painting:
 * each entry is one shown layer's elements of every kind, in page order.
 * A page without layers gives one entry holding the page's own lists.
 */
export function paintLayers(page: Page, hidden: ReadonlySet<string>): Page[] {
  if (!hasLayers(page)) return [page];
  return shownLayers(page, hidden).map((id) => {
    const out: Page = { ...page };
    for (const list of LAYERED_LISTS) {
      const items = page[list] as Layered[] | undefined;
      if (items) (out as unknown as Record<string, unknown>)[list] = onLayer(page, items, id);
    }
    return out;
  });
}
