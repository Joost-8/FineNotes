/**
 * A board's layers in the view (FineNotes#440): adding a layer makes it
 * active and puts the Layers button on the bar, this device's view is kept
 * per notebook in local storage, and a sixth layer is refused.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { BoardLayersHost, LAYER_VIEWS_KEY } = await import("../../src/view/board-layers-host");
const { BoardLayers } = await import("../../src/model/board-layers");
const { blankPage, emptyDocument } = await import("../../src/model/document");
const { MAX_LAYERS, layersOf } = await import("../../src/model/layers");
const { notices } = await import("./fake-obsidian");

import type { InkDocument } from "../../src/model/document";
import type { Command } from "../../src/model/commands";
import type { InkSurface } from "../../src/view/ink-surface";
import type { LayersMark } from "../../src/view/layer-actions";

function board(): InkDocument {
  const doc = emptyDocument(1024);
  doc.pages = [{ ...blankPage("b"), board: true }];
  return doc;
}

function rig(path: string, storage = new Map<string, string>()) {
  const doc = board();
  const boardLayers = new BoardLayers();
  const surface = {
    document: doc,
    currentPage: 0,
    boardLayers,
    applyCommand: (command: Command) => {
      command.apply(doc);
      boardLayers.sync(doc);
    },
    setLayerViews: (views: Map<string, unknown>) => {
      boardLayers.setViews(views as never);
      boardLayers.sync(doc);
    },
    layersChanged: () => boardLayers.sync(doc),
  };
  const marks: Array<LayersMark | null> = [];
  const host = new BoardLayersHost({
    surface: () => surface as unknown as InkSurface,
    path: () => path,
    load: (key) => storage.get(key) ?? null,
    save: (key, value) => storage.set(key, value),
    setMark: (mark) => marks.push(mark),
    signal: () => {},
  });
  // `add` is the panel's; reach it as the panel would.
  const add = (): void => (host as unknown as { add(): void }).add();
  return { doc, surface, host, marks, storage, add };
}

describe("BoardLayersHost", () => {
  it("shows no Layers button on a board with one layer", () => {
    const { host, marks } = rig("a.notebook.md");
    host.sync();
    expect(marks.at(-1)).toBeNull();
  });

  it("adds a layer above the active one, makes it active and marks the button", () => {
    const { doc, host, marks, add } = rig("a.notebook.md");
    host.sync();
    add();
    const layers = layersOf(doc.pages[0]);
    expect(layers).toHaveLength(2);
    expect(marks.at(-1)).toMatchObject({ number: 2, locked: false });
  });

  it("keeps this device's view per notebook in local storage", () => {
    const storage = new Map<string, string>();
    const first = rig("a.notebook.md", storage);
    first.host.sync();
    first.add();
    const active = first.surface.boardLayers.activeOf(first.doc.pages[0]);
    const stored = JSON.parse(storage.get(LAYER_VIEWS_KEY) ?? "{}") as Record<string, unknown>;
    expect(stored["a.notebook.md#b"]).toEqual({ active });
  });

  it("refuses a layer past the most a board has", () => {
    const { doc, host, add } = rig("a.notebook.md");
    host.sync();
    for (let i = 0; i < MAX_LAYERS + 1; i++) add();
    expect(layersOf(doc.pages[0])).toHaveLength(MAX_LAYERS);
    expect(notices.at(-1)?.message).toBe(`A board has at most ${MAX_LAYERS} layers`);
  });
});
