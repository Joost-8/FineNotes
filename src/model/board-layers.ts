/**
 * The layers of the boards open in one surface (FineNotes#440): which layer
 * each board's tools write on and which are hidden on this device, and the
 * rule that puts whatever a step makes on the active layer.
 *
 * Stamping by step, not by tool: every way of making something (the pen, a
 * text box, a paste, a picture, Ask AI's edits, an eraser's pieces) ends in
 * a step pushed onto the history, so after each step whatever has an id the
 * board did not hold before that step goes on the board's active layer. The
 * ids held are noted after every change (a step, an undo, a new file), so
 * an undo that brings an element back never moves it. Only boards with
 * layers are watched; a page without layers costs nothing.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { InkDocument, Page } from "./document";
import {
  LAYERED_LISTS,
  type Layered,
  type LayeredList,
  hasLayers,
  isLocked,
  isOnLayer,
} from "./layers";
import { stampLayer } from "./layer-commands";
import {
  type BoardLayerView,
  activeLayer,
  hiddenLayers,
  withActive,
  withHidden,
} from "./layer-view";

type Ids = Map<LayeredList, Set<string>>;

function idsOf(page: Page): Ids {
  const out: Ids = new Map();
  for (const list of LAYERED_LISTS) {
    const items = (page[list] ?? []) as Array<{ id: string }>;
    out.set(list, new Set(items.map((item) => item.id)));
  }
  return out;
}

export class BoardLayers {
  /** This device's view of each board, by page id. */
  private readonly views = new Map<string, BoardLayerView>();
  /** The boards with layers in the document, by page id. */
  private boards = new Map<string, Page>();
  /** What each board held after the last change. */
  private held = new WeakMap<Page, Ids>();

  /** Whether the last step made something on a board whose active layer is locked. */
  madeOnLocked = false;

  /** Told whenever a board's view changes here, to keep it (`model/layer-view`). */
  onViewChange: ((pageId: string, view: BoardLayerView) => void) | null = null;

  /** Take the views kept on this device, by page id. */
  setViews(views: ReadonlyMap<string, BoardLayerView>): void {
    this.views.clear();
    for (const [id, view] of views) this.views.set(id, view);
  }

  /** The view of board `pageId` on this device. */
  viewOf(pageId: string): BoardLayerView | undefined {
    return this.views.get(pageId);
  }

  /** Note the document as it is now: after every step, undo, redo or new file. */
  sync(doc: InkDocument): void {
    this.boards = new Map();
    for (const page of doc.pages) {
      if (!hasLayers(page)) continue;
      this.boards.set(page.id, page);
      this.held.set(page, idsOf(page));
    }
  }

  /** The board with layers that page `pageId` is, or null. */
  boardOf(pageId: string): Page | null {
    return this.boards.get(pageId) ?? null;
  }

  /** The layer the tools write on, on `page`. */
  activeOf(page: Pick<Page, "id" | "layers">): string {
    return activeLayer(page, this.views.get(page.id));
  }

  /** The layers hidden on this device, on `page`. */
  hiddenOf(page: Pick<Page, "id" | "layers">): Set<string> {
    return hiddenLayers(page, this.views.get(page.id));
  }

  /**
   * Whether the tools may touch `element` of page `pageId`: it is on the
   * active layer, and that layer is neither locked nor hidden here. A locked
   * layer is kept as it is; a hidden one is not changed unseen.
   */
  editable(pageId: string, element: Layered): boolean {
    const board = this.boards.get(pageId);
    if (!board) return true;
    const active = this.activeOf(board);
    return (
      isOnLayer(board, element, active) &&
      !isLocked(board, active) &&
      !this.hiddenOf(board).has(active)
    );
  }

  /** Whether nothing can be made on page `pageId` now: its active layer is locked. */
  locked(pageId: string): boolean {
    const board = this.boards.get(pageId);
    return board !== undefined && isLocked(board, this.activeOf(board));
  }

  /** Make layer `id` the one the tools write on, on `page`. */
  setActive(page: Pick<Page, "id">, id: string): void {
    this.update(page.id, withActive(this.views.get(page.id), id));
  }

  /** Hide or show layer `id` of `page` on this device. */
  setHidden(page: Pick<Page, "id">, id: string, hidden: boolean): void {
    this.update(page.id, withHidden(this.views.get(page.id), id, hidden));
  }

  /**
   * After a step: put what it made on each board's active layer. Returns
   * the boards whose active layer got something while it was hidden on this
   * device; the caller shows that layer again, as Goodnotes does.
   */
  afterStep(doc: InkDocument): Page[] {
    const unhide: Page[] = [];
    this.madeOnLocked = false;
    for (const page of doc.pages) {
      if (!hasLayers(page)) continue;
      const before = this.held.get(page);
      // A board not seen since its last change (a file read from disk): nothing to compare.
      if (!before) continue;
      const active = this.activeOf(page);
      let made = false;
      for (const list of LAYERED_LISTS) {
        const had = before.get(list);
        for (const item of (page[list] ?? []) as Array<Layered & { id: string }>) {
          if (had?.has(item.id)) continue;
          stampLayer(page, item, active);
          made = true;
        }
      }
      if (made && isLocked(page, active)) this.madeOnLocked = true;
      if (made && this.hiddenOf(page).has(active)) unhide.push(page);
    }
    return unhide;
  }

  private update(pageId: string, view: BoardLayerView): void {
    this.views.set(pageId, view);
    this.onViewChange?.(pageId, view);
  }
}
