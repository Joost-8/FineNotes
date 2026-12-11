/**
 * The boards' layers in one surface (FineNotes#440): what a step makes goes
 * on the active layer, an undo that brings something back leaves it where it
 * was, tools touch only the active layer, a locked layer takes nothing, and
 * this device's view is reported to be kept.
 */

import { describe, expect, it } from "vitest";
import {
  type InkDocument,
  type Page,
  type Stroke,
  blankPage,
  emptyDocument,
} from "../../src/model/document";
import { BoardLayers } from "../../src/model/board-layers";
import { FIRST_LAYER } from "../../src/model/layers";
import { History } from "../../src/model/history";
import { AddElements, RemoveElements } from "../../src/model/selection-commands";

function stroke(id: string, layer?: string): Stroke {
  return {
    id,
    tool: "pen",
    color: "#000000",
    size: 2,
    pts: [0, 0, 0.5, 9, 9, 0.5],
    ...(layer ? { layer } : {}),
  };
}

function doc(): InkDocument {
  const d = emptyDocument(1024);
  const board: Page = {
    ...blankPage("b"),
    board: true,
    layers: [
      { id: FIRST_LAYER, name: "", at: "i" },
      { id: "l2", name: "", at: "r" },
      { id: "l3", name: "", at: "t", locked: true },
    ],
    strokes: [stroke("s1"), stroke("s2", "l2")],
  };
  d.pages = [blankPage("p"), board];
  return d;
}

describe("BoardLayers", () => {
  it("puts what a step makes on the active layer, and nothing on a page without layers", () => {
    const d = doc();
    const layers = new BoardLayers();
    const history = new History();
    layers.sync(d);
    history.onPush = () => layers.afterStep(d);
    history.onChange = () => layers.sync(d);
    layers.setActive(d.pages[1], FIRST_LAYER);
    history.push(d, new AddElements("b", { strokes: [stroke("s3")], images: [], textBoxes: [] }));
    expect(d.pages[1].strokes.find((s) => s.id === "s3")?.layer).toBeUndefined();
    layers.setActive(d.pages[1], "l2");
    history.push(
      d,
      new AddElements("b", { strokes: [stroke("s4", FIRST_LAYER)], images: [], textBoxes: [] }),
    );
    expect(d.pages[1].strokes.find((s) => s.id === "s4")?.layer).toBe("l2");
    history.push(d, new AddElements("p", { strokes: [stroke("s5")], images: [], textBoxes: [] }));
    expect("layer" in d.pages[0].strokes[0]).toBe(false);
  });

  it("leaves an element an undo brings back on its own layer", () => {
    const d = doc();
    const layers = new BoardLayers();
    const history = new History();
    layers.sync(d);
    history.onPush = () => layers.afterStep(d);
    history.onChange = () => layers.sync(d);
    const s2 = d.pages[1].strokes[1];
    history.push(
      d,
      new RemoveElements("b", { strokes: [s2], images: [], textBoxes: [] }, "Delete"),
    );
    layers.setActive(d.pages[1], FIRST_LAYER);
    history.undo(d);
    expect(d.pages[1].strokes.find((s) => s.id === "s2")?.layer).toBe("l2");
  });

  it("lets tools touch only the active layer, and reports a locked one", () => {
    const d = doc();
    const layers = new BoardLayers();
    layers.sync(d);
    layers.setActive(d.pages[1], "l2");
    expect(layers.editable("b", d.pages[1].strokes[0])).toBe(false);
    expect(layers.editable("b", d.pages[1].strokes[1])).toBe(true);
    expect(layers.editable("p", {})).toBe(true);
    expect(layers.locked("b")).toBe(false);
    layers.setActive(d.pages[1], "l3");
    expect(layers.locked("b")).toBe(true);
    expect(layers.locked("p")).toBe(false);
  });

  it("lets nothing be touched while the active layer is locked or hidden here", () => {
    const d = doc();
    const layers = new BoardLayers();
    layers.sync(d);
    layers.setActive(d.pages[1], "l3");
    const onLocked = stroke("s7", "l3");
    expect(layers.editable("b", onLocked)).toBe(false);
    layers.setActive(d.pages[1], "l2");
    layers.setHidden(d.pages[1], "l2", true);
    expect(layers.editable("b", d.pages[1].strokes[1])).toBe(false);
    layers.setHidden(d.pages[1], "l2", false);
    expect(layers.editable("b", d.pages[1].strokes[1])).toBe(true);
  });

  it("says when a step made something on a locked active layer", () => {
    const d = doc();
    const layers = new BoardLayers();
    layers.sync(d);
    layers.setActive(d.pages[1], "l3");
    d.pages[1].strokes.push(stroke("s8"));
    layers.afterStep(d);
    expect(layers.madeOnLocked).toBe(true);
    layers.sync(d);
    layers.setActive(d.pages[1], "l2");
    d.pages[1].strokes.push(stroke("s9"));
    layers.afterStep(d);
    expect(layers.madeOnLocked).toBe(false);
  });

  it("asks to show a hidden active layer that got something, and reports each view change", () => {
    const d = doc();
    const layers = new BoardLayers();
    const seen: string[] = [];
    layers.onViewChange = (pageId, view) =>
      seen.push(`${pageId}:${view.active ?? "-"}:${(view.hidden ?? []).join(",")}`);
    layers.sync(d);
    layers.setActive(d.pages[1], "l2");
    layers.setHidden(d.pages[1], "l2", true);
    d.pages[1].strokes.push(stroke("s9"));
    expect(layers.afterStep(d).map((p) => p.id)).toEqual(["b"]);
    expect(seen).toEqual(["b:l2:", "b:l2:l2"]);
    expect(layers.hiddenOf(d.pages[1]).has("l2")).toBe(true);
  });

  it("stamps nothing on a board it has not seen since it was read", () => {
    const d = doc();
    const layers = new BoardLayers();
    layers.setViews(new Map([["b", { active: "l2" }]]));
    d.pages[1].strokes.push(stroke("s9"));
    expect(layers.afterStep(d)).toEqual([]);
    expect(d.pages[1].strokes[2].layer).toBeUndefined();
    expect(layers.activeOf(d.pages[1])).toBe("l2");
  });
});
