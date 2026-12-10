/**
 * What a board's layers show as words and choices (FineNotes#440): a
 * layer's name, the Layers button's mark, and the lasso's "Move to layer".
 */

import { describe, expect, it } from "vitest";
import type { Page } from "../../src/model/document";
import { FIRST_LAYER } from "../../src/model/layers";
import {
  layerLabel,
  layersMark,
  moveToLayerActions,
  rowPressEnd,
} from "../../src/view/layer-actions";

const layered: Pick<Page, "layers"> = {
  layers: [
    { id: FIRST_LAYER, name: "", at: "i" },
    { id: "l2", name: "Labels", at: "r" },
    { id: "l3", name: "", at: "t", locked: true },
  ],
};

describe("layerLabel", () => {
  it("is the layer's name, or Layer N by its place counted from the bottom", () => {
    const [first, second, third] = layered.layers ?? [];
    expect(layerLabel(layered, first)).toBe("Layer 1");
    expect(layerLabel(layered, second)).toBe("Labels");
    expect(layerLabel(layered, third)).toBe("Layer 3");
  });
});

describe("layersMark", () => {
  it("is null on a page without layers", () => {
    expect(layersMark({}, FIRST_LAYER)).toBeNull();
  });

  it("carries the active layer's number, name and lock", () => {
    expect(layersMark(layered, "l2")).toEqual({ number: 2, locked: false, name: "Labels" });
    expect(layersMark(layered, "l3")).toEqual({ number: 3, locked: true, name: "Layer 3" });
  });

  it("falls back to the bottom layer for an id the board does not list", () => {
    expect(layersMark(layered, "gone")?.number).toBe(1);
  });
});

describe("moveToLayerActions", () => {
  it("offers nothing on a page without layers", () => {
    expect(moveToLayerActions({}, FIRST_LAYER, () => {})).toEqual([]);
  });

  it("lists the other layers top first, a locked one greyed, in one submenu", () => {
    const moved: string[] = [];
    const actions = moveToLayerActions(layered, "l2", (id) => moved.push(id));
    expect(actions.map((a) => a.label)).toEqual(["Layer 3", "Layer 1"]);
    expect(actions.map((a) => a.enabled)).toEqual([false, true]);
    expect(new Set(actions.map((a) => a.submenu?.label))).toEqual(new Set(["Move to layer"]));
    actions[1].run?.();
    expect(moved).toEqual([FIRST_LAYER]);
  });
});

describe("rowPressEnd", () => {
  const press = {
    lifted: false,
    dragged: false,
    moved: false,
    active: false,
    revealed: false,
    deletable: true,
  };

  it("makes a tapped row active, and opens the active row's menu", () => {
    expect(rowPressEnd(press)).toBe("activate");
    expect(rowPressEnd({ ...press, active: true })).toBe("menu");
  });

  it("shows the Delete block on a hold let go in place, never on a board's only layer", () => {
    expect(rowPressEnd({ ...press, lifted: true })).toBe("reveal");
    expect(rowPressEnd({ ...press, lifted: true, active: true })).toBe("reveal");
    expect(rowPressEnd({ ...press, lifted: true, deletable: false })).toBe("drop");
  });

  it("moves a dragged row, and a drag that ends where it began only drops it", () => {
    expect(rowPressEnd({ ...press, lifted: true, dragged: true, moved: true })).toBe("move");
    expect(rowPressEnd({ ...press, lifted: true, dragged: true })).toBe("drop");
  });

  it("puts the Delete block away with a tap on its row", () => {
    expect(rowPressEnd({ ...press, revealed: true, active: true })).toBe("dismiss");
  });
});
