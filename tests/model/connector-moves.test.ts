/**
 * An arrow joining two shapes goes to another page with them, whichever
 * command moves them: `MoveElementsToPage` (a drop on another page) or
 * `MoveToPage` (a lasso over joined pages). Undo and redo act on the same
 * objects each time, so the steps after a move still find what it moved.
 */

import { describe, expect, it } from "vitest";
import { MoveToPage } from "../../src/canvas/mirrors";
import { selectionBounds } from "../../src/canvas/lasso";
import { layoutPages } from "../../src/canvas/page-layout";
import { type PagePart, moveSpread, selectionOf } from "../../src/canvas/spread-selection";
import type { Command } from "../../src/model/commands";
import { RestyleConnector, liveConnectors } from "../../src/model/connectors";
import {
  type InkDocument,
  type Page,
  type ShapeConnector,
  type Stroke,
  blankPage,
  emptyDocument,
} from "../../src/model/document";
import { History } from "../../src/model/history";
import {
  MoveElementsToPage,
  RemoveElements,
  TranslateElements,
} from "../../src/model/selection-commands";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";

const rect = (id: string, x: number, y: number): Stroke => ({
  id,
  color: "#1f6feb",
  size: 3,
  tool: "pen",
  shape: "rect",
  pts: [x, y, 0.5, x + 100, y, 0.5, x + 100, y + 60, 0.5, x, y + 60, 0.5, x, y, 0.5],
});

const link = (id: string, from: string, to: string, bends?: number[]): ShapeConnector => ({
  id,
  from: { stroke: from, side: "right" },
  to: { stroke: to, side: "left" },
  color: "#1f6feb",
  size: 3,
  ...(bends ? { bends } : {}),
});

/** A shape on the first page, two joined by a bent arrow on the second, and an empty third. */
function notebook(): InkDocument {
  const page = (id: string, strokes: Stroke[]): Page => ({
    ...blankPage(id, { width: 800, height: 1000 }),
    strokes,
  });
  const doc: InkDocument = {
    ...emptyDocument(),
    pages: [
      page("p1", [rect("s1", 100, 880)]),
      page("p2", [rect("s2", 100, 60), rect("s3", 400, 60)]),
      page("p3", []),
    ],
  };
  doc.pages[1].connectors = [link("cn1", "s2", "s3", [300, 90, 300, 95])];
  return doc;
}

const only = (strokes: Stroke[]) => ({ strokes, images: [], textBoxes: [] });
const part = (page: Page): PagePart => ({ pageId: page.id, ...only([...page.strokes]) });
const arrows = (doc: InkDocument): string[][] =>
  doc.pages.map((page) => liveConnectors(page).map((c) => c.id));

/** Undo to `before` and redo to `after`, several times over. */
function rounds(doc: InkDocument, history: History, before: string, after: string, steps = 1) {
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < steps; i++) history.undo(doc);
    expect(JSON.stringify(doc)).toBe(before);
    for (let i = 0; i < steps; i++) history.redo(doc);
    expect(JSON.stringify(doc)).toBe(after);
  }
}

describe("MoveElementsToPage", () => {
  it("takes the arrow along when both its shapes move, bends too, and keeps it in the file", () => {
    const doc = notebook();
    const history = new History();
    const before = JSON.stringify(doc);
    history.push(doc, new MoveElementsToPage("p2", "p3", only([...doc.pages[1].strokes]), 10, 20));
    expect(arrows(doc)).toEqual([[], [], ["cn1"]]);
    expect(doc.pages[2].connectors?.[0].bends).toEqual([310, 110, 310, 115]);
    expect(doc.pages[1].connectors).toBeUndefined();
    expect(arrows(decodeDocument(encodeDocument(doc)))).toEqual([[], [], ["cn1"]]);
    rounds(doc, history, before, JSON.stringify(doc));
  });

  it("leaves an arrow behind, undrawn and unsaved, when one of its shapes moves; undo has it back", () => {
    const doc = notebook();
    const history = new History();
    const before = JSON.stringify(doc);
    history.push(doc, new MoveElementsToPage("p2", "p3", only([doc.pages[1].strokes[0]]), 0, 0));
    expect(doc.pages[1].connectors?.map((c) => c.id)).toEqual(["cn1"]);
    expect(arrows(doc)).toEqual([[], [], []]);
    expect(decodeDocument(encodeDocument(doc)).pages[1].connectors).toBeUndefined();
    rounds(doc, history, before, JSON.stringify(doc));
    history.undo(doc);
    expect(arrows(doc)).toEqual([[], ["cn1"], []]);
  });

  it("redoes a change to the arrow made after the move", () => {
    const doc = notebook();
    const history = new History();
    const before = JSON.stringify(doc);
    history.push(doc, new MoveElementsToPage("p2", "p3", only([...doc.pages[1].strokes]), 0, 0));
    const [moved] = doc.pages[2].connectors ?? [];
    history.push(doc, new RestyleConnector("p3", moved, { color: "#ff0000" }));
    expect(doc.pages[2].connectors?.[0].color).toBe("#ff0000");
    rounds(doc, history, before, JSON.stringify(doc), 2);
  });
});

describe("a selection over several pages", () => {
  it("keeps an arrow whose shapes both land on the next page", () => {
    const doc = notebook();
    const history = new History();
    const before = JSON.stringify(doc);
    const sel = selectionOf([part(doc.pages[0]), part(doc.pages[1])]);
    if (!sel) throw new Error("nothing selected");
    const steps: Command[] = [];
    moveSpread(
      sel,
      { kind: "move", dx: 0, dy: 1000 },
      {
        boxes: layoutPages(doc.pages, {}).boxes,
        boundsOf: (each) => selectionBounds(each.strokes, each.images, []),
        heightsOf: () => new Map(),
      },
      (command) => {
        steps.push(command);
        history.push(doc, command);
      },
    );
    history.group(steps, "Move");
    expect(doc.pages.map((p) => p.strokes.map((s) => s.id))).toEqual([[], ["s1"], ["s2", "s3"]]);
    expect(arrows(doc)).toEqual([[], [], ["cn1"]]);
    rounds(doc, history, before, JSON.stringify(doc));
  });
});

describe("MoveToPage", () => {
  /** What a lasso over the join between p1 and p2 does with `ids` on p2. */
  function pickedUp(doc: InkDocument, ids: string[]) {
    const { boxes } = layoutPages(doc.pages, { joined: true });
    const history = new History();
    const before = JSON.stringify(doc);
    const move = new MoveToPage("p2", "p1", boxes[1], boxes[0], { strokes: ids });
    history.push(doc, move);
    const selected = only([doc.pages[0].strokes[0], ...move.movedOf("strokes")]);
    return { history, before, move, selected };
  }

  it("takes the arrow along, and back when the selection is let go unused", () => {
    const doc = notebook();
    const { history, before, move } = pickedUp(doc, ["s2", "s3"]);
    expect(arrows(doc)).toEqual([["cn1"], [], []]);
    // Nothing moves on screen: 1000 px lower in the space of the page above.
    expect(doc.pages[0].connectors?.[0].bends).toEqual([300, 1090, 300, 1095]);
    history.withdraw(doc, move);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("follows shapes that get new ids", () => {
    const doc = notebook();
    doc.pages[0].strokes.push(rect("s2", 400, 100));
    const { history, before } = pickedUp(doc, ["s2", "s3"]);
    const [arrow] = liveConnectors(doc.pages[0]);
    const ids = doc.pages[0].strokes.slice(2).map((s) => s.id);
    expect(ids).not.toContain("s2");
    expect([arrow.from.stroke, arrow.to.stroke]).toEqual(ids);
    rounds(doc, history, before, JSON.stringify(doc));
  });

  it("leaves an arrow behind when one of its shapes is picked up", () => {
    const doc = notebook();
    const { history, before } = pickedUp(doc, ["s2"]);
    expect(arrows(doc)).toEqual([[], [], []]);
    expect(doc.pages[1].connectors?.map((c) => c.id)).toEqual(["cn1"]);
    rounds(doc, history, before, JSON.stringify(doc));
  });

  it("redoes a move of what it picked up", () => {
    const doc = notebook();
    const { history, before, selected } = pickedUp(doc, ["s2", "s3"]);
    history.push(doc, new TranslateElements("p1", selected, 50, 0));
    expect(doc.pages[0].strokes.map((s) => s.pts[0])).toEqual([150, 150, 450]);
    rounds(doc, history, before, JSON.stringify(doc));
  });

  it("redoes a deletion of what it picked up", () => {
    const doc = notebook();
    const { history, before, selected } = pickedUp(doc, ["s2"]);
    history.push(doc, new RemoveElements("p1", selected, "Delete"));
    expect(doc.pages.map((p) => p.strokes.map((s) => s.id))).toEqual([[], ["s3"], []]);
    rounds(doc, history, before, JSON.stringify(doc));
  });

  it("redoes the steps that came after it, one by one", () => {
    const doc = notebook();
    const { history, before, selected } = pickedUp(doc, ["s2", "s3"]);
    history.push(doc, new TranslateElements("p1", selected, 50, 0));
    history.push(doc, new MoveElementsToPage("p1", "p3", selected, 0, -800));
    history.push(doc, new RemoveElements("p3", only([selected.strokes[1]]), "Delete"));
    expect(doc.pages.map((p) => p.strokes.map((s) => s.id))).toEqual([[], [], ["s1", "s3"]]);
    rounds(doc, history, before, JSON.stringify(doc), 3);
  });
});
