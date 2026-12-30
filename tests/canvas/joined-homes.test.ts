import { describe, expect, it } from "vitest";
import { homeMoves } from "../../src/canvas/joined-homes";
import { selectionBounds } from "../../src/canvas/lasso";
import { layoutPages } from "../../src/canvas/page-layout";
import { type GroupSelection, type PagePart, partsOf } from "../../src/canvas/spread-selection";
import {
  type ImageElement,
  type InkDocument,
  type Page,
  type ShapeConnector,
  type Stroke,
  type TableElement,
  type TextBoxElement,
  blankPage,
  emptyDocument,
} from "../../src/model/document";

const line = (id: string, y: number, more: Partial<Stroke> = {}): Stroke => ({
  id,
  tool: "pen",
  color: "#000000",
  size: 2,
  pts: [100, y, 0.5, 200, y + 20, 0.5],
  ...more,
});

/** Two joined pages, 1000 high; everything given is on the first and selected. */
function sheet(content: Partial<Page>, unselected: readonly string[] = []) {
  const first: Page = { ...blankPage("p1", { width: 800, height: 1000 }), ...content };
  const doc: InkDocument = {
    ...emptyDocument(),
    pages: [first, blankPage("p2", { width: 800, height: 1000 })],
  };
  const { boxes } = layoutPages(doc.pages, { joined: true });
  const sel: GroupSelection = {
    pageId: "p1",
    strokes: first.strokes.filter((e) => !unselected.includes(e.id)),
    images: first.images.filter((e) => !unselected.includes(e.id)),
    textBoxes: first.textBoxes.filter((e) => !unselected.includes(e.id)),
    tables: (first.tables ?? []).filter((e) => !unselected.includes(e.id)),
  };
  const boundsOf = (part: PagePart) =>
    selectionBounds(part.strokes, part.images, [
      ...part.textBoxes.map((t) => ({ x: t.x, y: t.y, w: t.w, h: 30 })),
      ...(part.tables ?? []).map((t) => ({ x: t.x, y: t.y, w: 300, h: 200 })),
    ]);
  const plan = homeMoves(sel, {
    boxes,
    boundsOf,
    pageOf: (id) => doc.pages.find((page) => page.id === id),
  });
  const before = structuredClone(doc.pages);
  for (const command of plan.commands) command.apply(doc);
  const held = doc.pages.map((page) =>
    [...page.strokes, ...page.images, ...page.textBoxes, ...(page.tables ?? [])].map((e) => e.id),
  );
  const undo = () => [...plan.commands].reverse().forEach((command) => command.invert(doc));
  return { doc, sel, plan, held, before, undo };
}

describe("homeMoves", () => {
  it("leaves alone what is on its own page, over the join a little or not", () => {
    const { sel, plan } = sheet({ strokes: [line("s1", 100), line("s2", 985)] });
    expect(plan.commands).toEqual([]);
    expect(plan.now).toBe(sel);
  });

  it("hands each thing to the page its middle lies on, in place, and undoes", () => {
    const { doc, plan, held, before, undo } = sheet({
      strokes: [line("s1", 100), line("s2", 1100)],
    });
    expect(held).toEqual([["s1"], ["s2"]]);
    expect(doc.pages[1].strokes[0].pts.slice(0, 2)).toEqual([100, 100]);
    expect(partsOf(plan.now).map((part) => [part.pageId, part.strokes[0].id])).toEqual([
      ["p1", "s1"],
      ["p2", "s2"],
    ]);
    undo();
    expect(doc.pages).toEqual(before);
  });

  it("keeps a sticky note with its ink and its text", () => {
    const note = { id: "i1", path: "", x: 100, y: 900, w: 300, h: 300, sticky: {} };
    const { held } = sheet({
      images: [note as unknown as ImageElement],
      strokes: [line("s1", 910, { onSticky: "i1" }), line("s2", 910)],
      textBoxes: [{ id: "t1", x: 110, y: 920, w: 80, onSticky: "i1" } as unknown as TextBoxElement],
    });
    expect(held).toEqual([["s2"], ["s1", "i1", "t1"]]);
  });

  it("keeps the text on a shape, the writing in a table and arrowed shapes together", () => {
    const text = { id: "t1", x: 100, y: 960, w: 80, onShape: "s1" } as unknown as TextBoxElement;
    expect(sheet({ strokes: [line("s1", 1050)], textBoxes: [text] }).held).toEqual([
      [],
      ["s1", "t1"],
    ]);
    const table = { id: "tb1", x: 90, y: 950, cols: [300], rows: [200] } as unknown as TableElement;
    expect(sheet({ strokes: [line("s1", 960)], tables: [table] }).held).toEqual([
      [],
      ["s1", "tb1"],
    ]);
    const arrow = {
      id: "cn1",
      from: { stroke: "s1", side: "bottom" },
      to: { stroke: "s2", side: "top" },
      color: "#000000",
      size: 2,
    } as ShapeConnector;
    const joined = sheet({ strokes: [line("s1", 900), line("s2", 1300)], connectors: [arrow] });
    expect(joined.held).toEqual([[], ["s1", "s2"]]);
    expect(joined.doc.pages[1].connectors?.map((c) => c.id)).toEqual(["cn1"]);
  });

  it("leaves what is tied to something not selected where that is", () => {
    const arrow = {
      id: "cn1",
      from: { stroke: "s1", side: "bottom" },
      to: { stroke: "s2", side: "top" },
      color: "#000000",
      size: 2,
    } as ShapeConnector;
    const shapes = { strokes: [line("s1", 900), line("s2", 1300)], connectors: [arrow] };
    expect(sheet(shapes, ["s1"]).held).toEqual([["s1", "s2"], []]);
    expect(sheet(shapes, ["s2"]).held).toEqual([["s1", "s2"], []]);
    const note = { id: "i1", path: "", x: 90, y: 900, w: 300, h: 300, sticky: {} };
    const images = [note as unknown as ImageElement];
    const on = sheet({ images, strokes: [line("s1", 1050, { onSticky: "i1" })] }, ["i1"]);
    expect(on.held).toEqual([["s1", "i1"], []]);
    // Dragged off the note, it goes to the page it is on.
    const off = sheet({ images, strokes: [line("s1", 1500, { onSticky: "i1" })] }, ["i1"]);
    expect(off.held).toEqual([["i1"], ["s1"]]);
    const table = { id: "tb1", x: 90, y: 950, cols: [300], rows: [200] } as unknown as TableElement;
    expect(sheet({ strokes: [line("s1", 1050)], tables: [table] }, ["tb1"]).held).toEqual([
      ["s1", "tb1"],
      [],
    ]);
    // One that only shows here, from the next page, holds nothing back.
    const mirror = { ...table, join: "p2/tb1" };
    expect(sheet({ strokes: [line("s1", 1050)], tables: [mirror] }, ["tb1"]).held).toEqual([
      ["tb1"],
      ["s1"],
    ]);
  });
});
