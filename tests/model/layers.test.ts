/**
 * `src/model/layers.ts`, `layer-commands.ts` and `layer-view.ts`: layers on
 * boards (FineNotes#440). A board with one layer has nothing of them in the
 * file; every command undoes to a `JSON.stringify`-identical document.
 */

import { describe, expect, it } from "vitest";
import {
  type InkDocument,
  type Page,
  type Stroke,
  type TextBoxElement,
  blankPage,
  emptyDocument,
} from "../../src/model/document";
import {
  type BoardLayer,
  FIRST_LAYER,
  MAX_LAYERS,
  countOnLayer,
  flattenLayers,
  hasLayers,
  hiddenSignature,
  isLocked,
  isOnLayer,
  keyAbove,
  keyForMove,
  layerNumber,
  layerOf,
  layersOf,
  newLayerId,
  onLayer,
  onShownLayers,
  paintLayers,
  resolveLayer,
  shownLayers,
  withShownLayers,
} from "../../src/model/layers";
import {
  AddLayer,
  DeleteLayer,
  LockLayer,
  MoveLayer,
  MoveToLayer,
  RenameLayer,
  stampLayer,
  tagFor,
} from "../../src/model/layer-commands";
import {
  MAX_LAYER_VIEWS,
  activeLayer,
  hiddenLayers,
  layerViewKey,
  readLayerViews,
  storeLayerView,
  withActive,
  withHidden,
} from "../../src/model/layer-view";

function stroke(id: string, layer?: string, extra: Partial<Stroke> = {}): Stroke {
  const s: Stroke = {
    id,
    color: "#000000",
    size: 2,
    tool: "pen",
    pts: [0, 0, 0.5, 10, 10, 0.5],
    ...extra,
  };
  if (layer !== undefined) s.layer = layer;
  return s;
}

function box(id: string, layer?: string, extra: Partial<TextBoxElement> = {}): TextBoxElement {
  const b: TextBoxElement = {
    id,
    x: 0,
    y: 0,
    w: 100,
    text: id,
    color: "#000000",
    fontSize: 16,
    ...extra,
  };
  if (layer !== undefined) b.layer = layer;
  return b;
}

const L1: BoardLayer = { id: FIRST_LAYER, name: "Cell", at: "i" };
const L2: BoardLayer = { id: "l2", name: "Labels", at: "r" };
const L3: BoardLayer = { id: "l3", name: "Answers", at: "v" };

function board(layers?: BoardLayer[]): Page {
  const page: Page = { ...blankPage("b1"), board: true };
  page.strokes = [stroke("s1"), stroke("s2", "l2"), stroke("s3", "l3"), stroke("s4", "gone")];
  page.textBoxes = [box("t1", "l2")];
  if (layers) page.layers = layers;
  return page;
}

function docOf(page: Page): InkDocument {
  const doc = emptyDocument();
  doc.pages = [page];
  return doc;
}

describe("layers of a page", () => {
  it("a page without a list has one layer, the first, and every element is on it", () => {
    const page = board();
    expect(hasLayers(page)).toBe(false);
    expect(layersOf(page, "Layer 1")).toEqual([{ id: FIRST_LAYER, name: "Layer 1", at: "i" }]);
    expect(layerOf(page, page.strokes[2])).toBe(FIRST_LAYER);
    expect(isOnLayer(page, page.strokes[2], "anything")).toBe(true);
    expect(onLayer(page, page.strokes, "l3")).toBe(page.strokes);
  });

  it("a list of one is no layers", () => {
    expect(hasLayers({ layers: [L1] })).toBe(false);
  });

  it("orders layers by key, then id, bottom first", () => {
    const page = board([L3, L1, L2, { id: "l0", name: "x", at: "r" }]);
    expect(layersOf(page).map((layer) => layer.id)).toEqual(["l1", "l0", "l2", "l3"]);
  });

  it("an untagged element is on the first layer; an unknown tag falls to the lowest", () => {
    const page = board([L2, L1, L3]);
    expect(layerOf(page, page.strokes[0])).toBe(FIRST_LAYER);
    expect(layerOf(page, page.strokes[1])).toBe("l2");
    expect(layerOf(page, page.strokes[3])).toBe(FIRST_LAYER);
    // With the first layer deleted, untagged and unknown go to the lowest left.
    const without = board([L2, L3]);
    expect(layerOf(without, without.strokes[0])).toBe("l2");
    expect(resolveLayer(without, "gone")).toBe("l2");
  });

  it("filters by layer, keeping page order", () => {
    const page = board([L1, L2, L3]);
    expect(onLayer(page, page.strokes, FIRST_LAYER).map((s) => s.id)).toEqual(["s1", "s4"]);
    expect(onLayer(page, page.strokes, "l3").map((s) => s.id)).toEqual(["s3"]);
    expect(countOnLayer(page, "l2")).toBe(2);
  });

  it("numbers layers from the bottom and knows which are locked", () => {
    const page = board([L1, { ...L2, locked: true }, L3]);
    expect(layerNumber(page, "l3")).toBe(3);
    expect(layerNumber(page, "gone")).toBe(1);
    expect(isLocked(page, "l2")).toBe(true);
    expect(isLocked(page, "l3")).toBe(false);
    expect(isLocked(board(), FIRST_LAYER)).toBe(false);
  });

  it("makes ids the page does not use", () => {
    expect(newLayerId(board())).toBe("l2");
    expect(newLayerId(board([L1, L2, L3]))).toBe("l4");
  });

  it("puts a new layer just above another, and at the bottom", () => {
    const page = board([L1, L2, L3]);
    const above1 = keyAbove(page, FIRST_LAYER);
    expect(above1 > L1.at && above1 < L2.at).toBe(true);
    expect(keyAbove(page, "l3") > L3.at).toBe(true);
    expect(keyAbove(page, null) < L1.at).toBe(true);
    // Two layers sharing a key: the new one still goes above the lower.
    const shared = board([L1, { ...L2, at: "i" }]);
    expect(keyAbove(shared, FIRST_LAYER) > "i").toBe(true);
  });

  it("moves a layer between its new neighbours", () => {
    const page = board([L1, L2, L3]);
    const top = keyForMove(page, 0, 2);
    expect(top !== null && top > L3.at).toBe(true);
    const bottom = keyForMove(page, 2, 0);
    expect(bottom !== null && bottom < L1.at).toBe(true);
    const middle = keyForMove(page, 0, 1);
    expect(middle !== null && middle > L2.at && middle < L3.at).toBe(true);
    expect(keyForMove(page, 1, 1)).toBeNull();
    expect(keyForMove(page, 0, 3)).toBeNull();
  });

  it("paints shown layers bottom first, and keys tiles only on what is hidden", () => {
    const page = board([L1, L2, L3]);
    const hidden = new Set(["l3"]);
    expect(shownLayers(page, hidden)).toEqual(["l1", "l2"]);
    expect(paintLayers(page, hidden).map((p) => p.strokes.map((s) => s.id))).toEqual([
      ["s1", "s4"],
      ["s2"],
    ]);
    expect(paintLayers(page, hidden)[1].textBoxes.map((b) => b.id)).toEqual(["t1"]);
    expect(hiddenSignature(page, hidden)).toBe("l3");
    expect(hiddenSignature(page, new Set())).toBe("");
    expect(hiddenSignature(board(), hidden)).toBe("");
    expect(paintLayers(board(), hidden)).toEqual([board()]);
  });

  it("takes only shown layers out of the board, and the page itself when none is hidden", () => {
    const page = board([L1, L2, L3]);
    expect(withShownLayers(page, new Set())).toBe(page);
    const shown = withShownLayers(page, new Set(["l2"]));
    expect(shown.strokes.map((s) => s.id)).toEqual(["s1", "s3", "s4"]);
    expect(shown.textBoxes).toEqual([]);
    expect(page.strokes).toHaveLength(4);
    expect(onShownLayers(page, page.strokes, new Set())).toBe(page.strokes);
  });

  it("allows five layers, as Goodnotes", () => {
    expect(MAX_LAYERS).toBe(5);
  });
});

describe("tagging new elements", () => {
  it("leaves elements on the first layer, or on a page without layers, untagged", () => {
    expect(tagFor(board(), "l2")).toBeUndefined();
    expect(tagFor(board([L1, L2]), FIRST_LAYER)).toBeUndefined();
    expect(tagFor(board([L1, L2]), "l2")).toBe("l2");
    expect(tagFor(board([L1, L2]), "gone")).toBeUndefined();
  });

  it("stamps a new element with the active layer", () => {
    const page = board([L1, L2]);
    expect(stampLayer(page, stroke("n"), "l2").layer).toBe("l2");
    expect("layer" in stampLayer(page, stroke("m", "l2"), FIRST_LAYER)).toBe(false);
  });
});

function roundTrip(doc: InkDocument, apply: () => void, undo: () => void): void {
  const before = JSON.stringify(doc);
  apply();
  expect(JSON.stringify(doc)).not.toBe(before);
  undo();
  expect(JSON.stringify(doc)).toBe(before);
}

describe("layer commands", () => {
  it("adding the second layer makes the list; undo takes it away", () => {
    const doc = docOf(board());
    const add = new AddLayer(
      "b1",
      { id: "l2", name: "Layer 2", at: "r" },
      { id: FIRST_LAYER, name: "Layer 1", at: "i" },
    );
    roundTrip(
      doc,
      () => add.apply(doc),
      () => add.invert(doc),
    );
    add.apply(doc);
    expect(doc.pages[0].layers?.map((layer) => layer.id)).toEqual(["l1", "l2"]);
    add.invert(doc);
    expect("layers" in doc.pages[0]).toBe(false);
  });

  it("adding a third keeps the list", () => {
    const doc = docOf(board([L1, L2]));
    const add = new AddLayer("b1", L3, L1);
    add.apply(doc);
    expect(doc.pages[0].layers).toEqual([L1, L2, L3]);
    add.invert(doc);
    expect(doc.pages[0].layers).toEqual([L1, L2]);
  });

  it("deleting a layer removes what is on it and undoes in place", () => {
    const doc = docOf(board([L1, L2, L3]));
    const del = new DeleteLayer("b1", "l2");
    roundTrip(
      doc,
      () => del.apply(doc),
      () => del.invert(doc),
    );
    del.apply(doc);
    expect(doc.pages[0].strokes.map((s) => s.id)).toEqual(["s1", "s3", "s4"]);
    expect(doc.pages[0].textBoxes).toEqual([]);
    expect(doc.pages[0].layers?.map((layer) => layer.id)).toEqual(["l1", "l3"]);
  });

  it("deleting the first layer takes untagged and unknown elements with it", () => {
    const doc = docOf(board([L1, L2, L3]));
    new DeleteLayer("b1", FIRST_LAYER).apply(doc);
    expect(doc.pages[0].strokes.map((s) => s.id)).toEqual(["s2", "s3"]);
  });

  it("deleting down to one layer drops the list and every tag", () => {
    const doc = docOf(board([L1, L2]));
    const before = JSON.stringify(doc);
    const del = new DeleteLayer("b1", FIRST_LAYER);
    del.apply(doc);
    const page = doc.pages[0];
    expect("layers" in page).toBe(false);
    // s3 and s4 name layers the board does not list, so they were on the lowest, the first.
    expect(page.strokes.map((s) => [s.id, s.layer])).toEqual([["s2", undefined]]);
    expect(page.textBoxes.map((b) => b.layer)).toEqual([undefined]);
    del.invert(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("keeps the surface's arrays: deleting edits them in place", () => {
    const doc = docOf(board([L1, L2, L3]));
    const strokes = doc.pages[0].strokes;
    const del = new DeleteLayer("b1", "l3");
    del.apply(doc);
    expect(doc.pages[0].strokes).toBe(strokes);
    del.invert(doc);
    expect(doc.pages[0].strokes).toBe(strokes);
  });

  it("does nothing for a layer the page does not list", () => {
    const doc = docOf(board([L1, L2]));
    const before = JSON.stringify(doc);
    const del = new DeleteLayer("b1", "nope");
    del.apply(doc);
    del.invert(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("renames, locks, unlocks and moves, each undone exactly", () => {
    for (const make of [
      () => new RenameLayer("b1", "l2", "Notes"),
      () => new LockLayer("b1", "l2", true),
      () => new MoveLayer("b1", "l2", "z"),
    ]) {
      const doc = docOf(board([L1, L2, L3]));
      const command = make();
      roundTrip(
        doc,
        () => command.apply(doc),
        () => command.invert(doc),
      );
    }
    const doc = docOf(board([L1, { ...L2, locked: true }]));
    const unlock = new LockLayer("b1", "l2", false);
    unlock.apply(doc);
    expect("locked" in (doc.pages[0].layers?.[1] ?? {})).toBe(false);
    expect(unlock.label).toBe("Unlock layer");
    unlock.invert(doc);
    expect(doc.pages[0].layers?.[1].locked).toBe(true);
  });

  it("moves elements to another layer, with what follows them", () => {
    const page = board([L1, L2, L3]);
    page.images = [{ id: "n1", path: "", x: 0, y: 0, w: 50, h: 50, sticky: { color: "#ffd43b" } }];
    page.strokes.push(
      stroke("on-note", undefined, { onSticky: "n1" }),
      stroke("shape", undefined, { shape: "rect" }),
    );
    page.textBoxes.push(box("in-shape", undefined, { onShape: "shape" }));
    page.connectors = [
      {
        id: "c1",
        from: { stroke: "shape", side: "top" },
        to: { stroke: "s1", side: "left" },
        color: "#000000",
        size: 2,
      },
      {
        id: "c2",
        from: { stroke: "shape", side: "top" },
        to: { stroke: "s4", side: "left" },
        color: "#000000",
        size: 2,
      },
    ];
    const doc = docOf(page);
    const move = new MoveToLayer("b1", ["n1", "shape", "s1"], "l3");
    roundTrip(
      doc,
      () => move.apply(doc),
      () => move.invert(),
    );
    move.apply(doc);
    const on3 = (list: Array<{ id: string; layer?: string }>) =>
      list.filter((e) => e.layer === "l3").map((e) => e.id);
    expect(on3(doc.pages[0].strokes)).toEqual(["s1", "s3", "on-note", "shape"]);
    expect(on3(doc.pages[0].textBoxes)).toEqual(["in-shape"]);
    expect(on3(doc.pages[0].images)).toEqual(["n1"]);
    expect(on3(doc.pages[0].connectors ?? [])).toEqual(["c1"]);
  });

  it("moving to the first layer leaves elements untagged", () => {
    const doc = docOf(board([L1, L2]));
    new MoveToLayer("b1", ["s2"], FIRST_LAYER).apply(doc);
    expect("layer" in doc.pages[0].strokes[1]).toBe(false);
  });
});

describe("this device's view", () => {
  it("writes on the chosen layer while the board lists it, else the topmost unlocked", () => {
    const page = board([L1, L2, { ...L3, locked: true }]);
    expect(activeLayer(page, { active: FIRST_LAYER })).toBe(FIRST_LAYER);
    expect(activeLayer(page, { active: "gone" })).toBe("l2");
    expect(activeLayer(page, undefined)).toBe("l2");
    expect(
      activeLayer(
        board([
          { ...L1, locked: true },
          { ...L2, locked: true },
        ]),
        undefined,
      ),
    ).toBe("l2");
    expect(activeLayer(board(), undefined)).toBe(FIRST_LAYER);
  });

  it("hides only layers the board lists", () => {
    const page = board([L1, L2]);
    expect([...hiddenLayers(page, { hidden: ["l2", "gone"] })]).toEqual(["l2"]);
    expect(hiddenLayers(board(), { hidden: ["l1"] }).size).toBe(0);
  });

  it("sets the active layer and hides and shows", () => {
    let view = withActive(undefined, "l2");
    view = withHidden(view, "l3", true);
    view = withHidden(view, "l1", true);
    expect(view).toEqual({ active: "l2", hidden: ["l3", "l1"] });
    view = withHidden(withHidden(view, "l3", false), "l1", false);
    expect(view).toEqual({ active: "l2" });
  });

  it("keeps at most the newest views, and drops empty ones", () => {
    let views = {};
    for (let i = 0; i < MAX_LAYER_VIEWS + 5; i++)
      views = storeLayerView(views, layerViewKey("a.md", `b${i}`), { active: "l2" });
    expect(Object.keys(views)).toHaveLength(MAX_LAYER_VIEWS);
    expect(Object.keys(views)[0]).toBe("a.md#b5");
    views = storeLayerView(views, "a.md#b5", {});
    expect("a.md#b5" in views).toBe(false);
  });

  it("reads back only well-formed views", () => {
    expect(readLayerViews(null)).toEqual({});
    expect(readLayerViews([1])).toEqual({});
    expect(
      readLayerViews({
        a: { active: "l2", hidden: ["l3", 4, ""] },
        b: 3,
        c: { active: "" },
        d: { hidden: "x" },
      }),
    ).toEqual({ a: { active: "l2", hidden: ["l3"] } });
  });
});

describe("flattenLayers (an export draws a board in one pass)", () => {
  it("is the page itself without layers", () => {
    const page = board();
    expect(flattenLayers(page, new Set())).toBe(page);
  });

  it("orders each list by layer, bottom first, and leaves hidden layers out", () => {
    const page = board([L1, L2, L3]);
    // Written top layer first: the export must still draw l1 under l2 under l3.
    page.strokes = [
      stroke("top", "l3"),
      stroke("mid", "l2"),
      stroke("low"),
      stroke("lost", "gone"),
    ];
    expect(flattenLayers(page, new Set()).strokes.map((s) => s.id)).toEqual([
      "low",
      "lost",
      "mid",
      "top",
    ]);
    const shown = flattenLayers(page, new Set(["l2"]));
    expect(shown.strokes.map((s) => s.id)).toEqual(["low", "lost", "top"]);
    expect(shown.textBoxes).toEqual([]);
    expect(page.strokes).toHaveLength(4);
  });
});
