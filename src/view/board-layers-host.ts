/**
 * A board's layers in the view (FineNotes#440): the Layers button's mark,
 * the layers panel and its actions, and this device's view of each board
 * (which layer is active, which are hidden) kept in local storage.
 *
 * The view (`ink-view.ts`, capped) only wires this in: it calls `sync` when
 * the document or the page changes, and `toggle` from the button and ⋯.
 */

import { Notice } from "obsidian";
import type { Page } from "../model/document";
import { isBoardPage } from "../model/board";
import {
  type BoardLayer,
  MAX_LAYERS,
  hasLayers,
  keyAbove,
  keyForMove,
  layersOf,
  newLayerId,
} from "../model/layers";
import {
  type BoardLayerView,
  type LayerViews,
  layerViewKey,
  readLayerViews,
  storeLayerView,
} from "../model/layer-view";
import { AddLayer, DeleteLayer, LockLayer, MoveLayer, RenameLayer } from "../model/layer-commands";
import type { Command } from "../model/commands";
import { t } from "../i18n/translate";
import type { InkSurface } from "./ink-surface";
import { layersMark, type LayersMark } from "./layer-actions";
import { LayersPanel } from "./layers-panel";

/** Local storage key of every board's view on this device. */
export const LAYER_VIEWS_KEY = "finenotes-layer-views";

export interface BoardLayersHostDeps {
  surface(): InkSurface | null;
  /** The notebook's path in the vault, or null before a file is open. */
  path(): string | null;
  /** Vault-scoped local storage (Obsidian's `App.loadLocalStorage` and `saveLocalStorage`). */
  load(key: string): unknown;
  save(key: string, value: string): void;
  /** The bar's Layers button. */
  setMark(mark: LayersMark | null): void;
  signal(kind: "refused" | "shown"): void;
  /** The layers or their view changed (the page thumbnails follow). */
  changed?(): void;
}

export class BoardLayersHost {
  private views: LayerViews | null = null;
  /** The notebook whose views the surface holds. */
  private syncedPath: string | null = null;
  private panel: LayersPanel | null = null;

  constructor(private readonly deps: BoardLayersHostDeps) {}

  /** The board in view, or null when the page in view is not a board. */
  board(): Page | null {
    const surface = this.deps.surface();
    if (!surface) return null;
    const doc = surface.document;
    const page = doc.pages[surface.currentPage];
    return page && isBoardPage(doc, page) ? page : null;
  }

  /** The document, the page or the views changed: the surface, the button and the panel follow. */
  sync(): void {
    const surface = this.deps.surface();
    if (!surface) return;
    const path = this.deps.path();
    if (path !== this.syncedPath) {
      this.syncedPath = path;
      surface.boardLayers.onViewChange = (pageId, view) => this.remember(pageId, view);
      surface.setLayerViews(this.viewsOf(path));
    }
    const board = this.board();
    this.deps.setMark(
      board && hasLayers(board) ? layersMark(board, surface.boardLayers.activeOf(board)) : null,
    );
    if (!this.panel?.isOpen) return;
    // Gone from the bar too (deleted down to one layer): the panel goes with its button.
    const anchored = this.panel.anchorEl.getClientRects().length > 0;
    if (board && anchored) this.panel.render();
    else this.close();
  }

  /** Open the panel by `anchor`, or close it if it is open there. */
  toggle(anchor: HTMLElement): void {
    const open = this.panel;
    this.panel = null;
    if (open?.isOpen) {
      open.close();
      if (open.anchorEl === anchor) return;
    }
    if (!this.board()) return;
    this.panel = new LayersPanel(anchor, {
      page: () => this.board(),
      active: () => {
        const board = this.board();
        return board ? (this.layers()?.activeOf(board) ?? "") : "";
      },
      hidden: () => {
        const board = this.board();
        return board ? (this.layers()?.hiddenOf(board) ?? new Set()) : new Set();
      },
      setActive: (id) => this.viewChange((board, layers) => layers.setActive(board, id)),
      setHidden: (id, hidden) =>
        this.viewChange((board, layers) => layers.setHidden(board, id, hidden)),
      add: () => this.add(),
      rename: (id, name) => this.command((board) => new RenameLayer(board.id, id, name)),
      lock: (id, locked) => this.command((board) => new LockLayer(board.id, id, locked)),
      remove: (id) => this.command((board) => new DeleteLayer(board.id, id)),
      move: (from, to) =>
        this.command((board) => {
          const at = keyForMove(board, from, to);
          const layer = layersOf(board)[from];
          return at !== null && layer ? new MoveLayer(board.id, layer.id, at) : null;
        }),
    });
  }

  close(): void {
    this.panel?.close();
    this.panel = null;
  }

  /** The pen was refused on a locked layer. */
  refused(): void {
    this.deps.signal("refused");
  }

  /** A hidden layer came back into view because it was drawn on. */
  shown(): void {
    this.deps.signal("shown");
    this.sync();
  }

  private layers(): InkSurface["boardLayers"] | null {
    return this.deps.surface()?.boardLayers ?? null;
  }

  /** A new layer just above the active one, made active. */
  private add(): void {
    const board = this.board();
    const layers = this.layers();
    if (!board || !layers) return;
    if (hasLayers(board) && layersOf(board).length >= MAX_LAYERS) {
      new Notice(t("toolbar.layers.full", { max: MAX_LAYERS }));
      return;
    }
    const layer: BoardLayer = {
      id: newLayerId(board, nonce()),
      name: "",
      at: keyAbove(board, layers.activeOf(board)),
    };
    // Active first: the view names a layer the board lists once the step is applied.
    layers.setActive(board, layer.id);
    this.command(() => new AddLayer(board.id, layer, layersOf(board)[0]));
  }

  /** Apply a layer command to the board as one undo step. */
  private command(make: (board: Page) => Command | null): void {
    const board = this.board();
    const surface = this.deps.surface();
    if (!board || !surface) return;
    const command = make(board);
    if (!command) return;
    surface.applyCommand(command);
    this.changed();
  }

  /** Change this device's view of the board (not the file). */
  private viewChange(change: (board: Page, layers: InkSurface["boardLayers"]) => void): void {
    const board = this.board();
    const layers = this.layers();
    if (!board || !layers) return;
    change(board, layers);
    this.changed();
  }

  private changed(): void {
    this.deps.surface()?.layersChanged();
    this.deps.changed?.();
    this.sync();
  }

  private viewsOf(path: string | null): Map<string, BoardLayerView> {
    const out = new Map<string, BoardLayerView>();
    if (path === null) return out;
    const prefix = layerViewKey(path, "");
    for (const [key, view] of Object.entries(this.stored())) {
      if (key.startsWith(prefix)) out.set(key.slice(prefix.length), view);
    }
    return out;
  }

  private remember(pageId: string, view: BoardLayerView): void {
    const path = this.syncedPath;
    if (path === null) return;
    this.views = storeLayerView(this.stored(), layerViewKey(path, pageId), view);
    this.deps.save(LAYER_VIEWS_KEY, JSON.stringify(this.views));
  }

  private stored(): LayerViews {
    if (this.views) return this.views;
    const raw = this.deps.load(LAYER_VIEWS_KEY);
    let parsed: unknown = null;
    if (typeof raw === "string") {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
    }
    this.views = readLayerViews(parsed);
    return this.views;
  }
}

/** A few random letters, so layers two devices add at once get two ids. */
function nonce(): string {
  return Math.random().toString(36).slice(2, 5);
}
