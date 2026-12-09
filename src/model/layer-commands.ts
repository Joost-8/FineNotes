/**
 * The edits of a board's layers (FineNotes#440, `model/layers`): add,
 * delete, rename, lock, move in the stack, and move elements to another
 * layer. Every one is an undo step. Hiding a layer and choosing the active
 * one are not: they are this device's view (`model/layer-view`).
 *
 * A board goes back to having no layers in the file the moment it has one
 * left: the list goes and every tag with it, in the same step.
 *
 * Pure: no DOM, no Obsidian.
 */

import { type Command } from "./commands";
import { type InkDocument, type Page, pageById } from "./document";
import {
  type BoardLayer,
  type Layered,
  FIRST_LAYER,
  LAYERED_LISTS,
  findLayer,
  hasLayers,
  layerOf,
} from "./layers";
import { t } from "../i18n/translate";

/** An element's tag as it was, to put back on undo. */
interface TagChange {
  element: Layered;
  before: string | undefined;
}

function setTag(element: Layered, layer: string | undefined): void {
  if (layer === undefined || layer === FIRST_LAYER) delete element.layer;
  else element.layer = layer;
}

function restoreTags(changes: readonly TagChange[]): void {
  for (const { element, before } of changes) {
    if (before === undefined) delete element.layer;
    else element.layer = before;
  }
}

/** Strip every tag on the page (it is back to one layer), noting what each was. */
function stripTags(page: Page): TagChange[] {
  const changes: TagChange[] = [];
  for (const list of LAYERED_LISTS) {
    for (const element of (page[list] ?? []) as Layered[]) {
      if (element.layer === undefined) continue;
      changes.push({ element, before: element.layer });
      delete element.layer;
    }
  }
  return changes;
}

/** The tag a new element gets on layer `active` of the page: none on the first layer or a page without layers. */
export function tagFor(page: Pick<Page, "layers">, active: string): string | undefined {
  if (!hasLayers(page) || active === FIRST_LAYER) return undefined;
  return findLayer(page, active) ? active : undefined;
}

/** Put a new element on layer `active` of the page. Returns the element. */
export function stampLayer<T extends Layered>(
  page: Pick<Page, "layers">,
  element: T,
  active: string,
): T {
  setTag(element, tagFor(page, active));
  return element;
}

/**
 * Add a layer. On a board with no layers yet, `first` becomes its first
 * layer (the one everything already drawn is on) and `layer` its second.
 */
export class AddLayer implements Command {
  readonly label = t("surface.command.addLayer");
  private before: BoardLayer[] | undefined;

  constructor(
    readonly pageId: string,
    private readonly layer: BoardLayer,
    private readonly first: BoardLayer,
  ) {}

  apply(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    if (!page) return;
    this.before = page.layers;
    page.layers = hasLayers(page) ? [...(page.layers ?? []), this.layer] : [this.first, this.layer];
  }

  invert(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    if (!page) return;
    if (this.before === undefined) delete page.layers;
    else page.layers = this.before;
  }
}

/**
 * Delete a layer and everything on it. One layer left: the board drops its
 * list and every tag. Undo brings the layer back with its elements, each in
 * its old place in its list.
 */
export class DeleteLayer implements Command {
  readonly label = t("surface.command.deleteLayer");
  private layers: BoardLayer[] | undefined;
  private lists: Array<{ items: Layered[]; before: Layered[] }> = [];
  private tags: TagChange[] = [];

  constructor(
    readonly pageId: string,
    private readonly layerId: string,
  ) {}

  apply(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    if (!page || !hasLayers(page) || !findLayer(page, this.layerId)) return;
    this.layers = page.layers;
    this.lists = [];
    for (const list of LAYERED_LISTS) {
      const items = page[list] as Layered[] | undefined;
      if (!items) continue;
      const before = items.slice();
      const kept = items.filter((element) => layerOf(page, element) !== this.layerId);
      if (kept.length === items.length) continue;
      // In place: the surface holds these arrays.
      items.length = 0;
      items.push(...kept);
      this.lists.push({ items, before });
    }
    const left = (page.layers ?? []).filter((layer) => layer.id !== this.layerId);
    if (left.length > 1) {
      page.layers = left;
      this.tags = [];
    } else {
      delete page.layers;
      this.tags = stripTags(page);
    }
  }

  invert(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    if (!page || this.layers === undefined) return;
    restoreTags(this.tags);
    for (const { items, before } of this.lists) {
      items.length = 0;
      items.push(...before);
    }
    page.layers = this.layers;
  }
}

/** Change one field of a layer, keeping the old value for undo. */
abstract class SetLayerField<K extends "name" | "locked" | "at"> implements Command {
  abstract readonly label: string;
  private before: BoardLayer[K] | undefined;
  private had = false;

  constructor(
    readonly pageId: string,
    private readonly layerId: string,
    private readonly field: K,
    private readonly value: BoardLayer[K] | undefined,
  ) {}

  apply(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    const layer = page ? findLayer(page, this.layerId) : null;
    if (!page || !layer) return;
    this.had = this.field in layer;
    this.before = layer[this.field];
    // A new array, so whoever compares the list by identity sees the change.
    page.layers = (page.layers ?? []).map((each) =>
      each === layer ? this.with(each, this.value) : each,
    );
  }

  invert(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    const layer = page ? findLayer(page, this.layerId) : null;
    if (!page || !layer) return;
    page.layers = (page.layers ?? []).map((each) =>
      each === layer ? this.with(each, this.had ? this.before : undefined) : each,
    );
  }

  private with(layer: BoardLayer, value: BoardLayer[K] | undefined): BoardLayer {
    const out = { ...layer };
    if (value === undefined) delete out[this.field];
    else out[this.field] = value;
    return out;
  }
}

/** Rename a layer. */
export class RenameLayer extends SetLayerField<"name"> {
  readonly label = t("surface.command.renameLayer");
  constructor(pageId: string, layerId: string, name: string) {
    super(pageId, layerId, "name", name);
  }
}

/** Lock or unlock a layer. */
export class LockLayer extends SetLayerField<"locked"> {
  readonly label: string;
  constructor(pageId: string, layerId: string, locked: boolean) {
    super(pageId, layerId, "locked", locked ? true : undefined);
    this.label = locked ? t("surface.command.lockLayer") : t("surface.command.unlockLayer");
  }
}

/** Move a layer in the stack: give it the order key `at` (`keyForMove`). */
export class MoveLayer extends SetLayerField<"at"> {
  readonly label = t("surface.command.moveLayer");
  constructor(pageId: string, layerId: string, at: string) {
    super(pageId, layerId, "at", at);
  }
}

/**
 * Move elements to layer `target`, with what follows them: ink and text on
 * a sticky note moved, text in a shape moved, and an arrow whose two shapes
 * both moved.
 */
export class MoveToLayer implements Command {
  readonly label = t("surface.command.moveToLayer");
  private tags: TagChange[] = [];

  constructor(
    readonly pageId: string,
    private readonly ids: readonly string[],
    private readonly target: string,
  ) {}

  apply(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    if (!page || !hasLayers(page) || !findLayer(page, this.target)) return;
    const moved = new Set(this.ids);
    for (const stroke of page.strokes) {
      if (stroke.onSticky !== undefined && moved.has(stroke.onSticky)) moved.add(stroke.id);
    }
    for (const box of page.textBoxes) {
      if (
        (box.onSticky !== undefined && moved.has(box.onSticky)) ||
        (box.onShape !== undefined && moved.has(box.onShape))
      ) {
        moved.add(box.id);
      }
    }
    for (const connector of page.connectors ?? []) {
      if (moved.has(connector.from.stroke) && moved.has(connector.to.stroke))
        moved.add(connector.id);
    }
    this.tags = [];
    for (const list of LAYERED_LISTS) {
      for (const element of (page[list] ?? []) as Array<Layered & { id: string }>) {
        if (!moved.has(element.id)) continue;
        this.tags.push({ element, before: element.layer });
        setTag(element, this.target);
      }
    }
  }

  invert(): void {
    restoreTags(this.tags);
  }
}
