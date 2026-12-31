import { describe, expect, it } from "vitest";
import { DEFAULT_LASSO_FILTER, type LassoFilter } from "../../src/canvas/lasso";
import { bucketFill } from "../../src/canvas/bucket-fill";
import { layoutPages } from "../../src/canvas/page-layout";
import {
  type ContentPlace,
  noteTogether,
  onlyOwn,
  ownCopies,
  withShapeContent,
  withShapeLabels,
} from "../../src/canvas/shape-content";
import type { GroupSelection } from "../../src/canvas/spread-selection";
import { fillStroke } from "../../src/model/fill-region";
import {
  type Page,
  type Stroke,
  type TableElement,
  type TextBoxElement,
  emptyDocument,
} from "../../src/model/document";

function ink(id: string, points: Array<[number, number]>, extra: Partial<Stroke> = {}): Stroke {
  const pts = points.flatMap(([x, y]) => [x, y, 0.5]);
  return { id, color: "#000000", size: 2, tool: "pen", pts, ...extra };
}

function rect(id: string, x: number, y: number, w: number, h: number): Stroke {
  const corners: Array<[number, number]> = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ];
  return ink(id, corners, { shape: "rect" });
}

/** A straight stroke of `n` points from x0 to x1. */
function line(id: string, x0: number, x1: number, y: number, n = 21): Stroke {
  return ink(
    id,
    Array.from({ length: n }, (_, i) => [x0 + ((x1 - x0) * i) / (n - 1), y]),
  );
}

function text(id: string, x: number, y: number, extra: Partial<TextBoxElement> = {}) {
  return { id, x, y, w: 60, text: "Hi", color: "#000000", fontSize: 16, ...extra };
}

function pageWith(strokes: Stroke[], textBoxes: TextBoxElement[] = [], id = "p1"): Page {
  return { ...emptyDocument().pages[0], id, strokes, textBoxes };
}

function place(pages: Page[], filter: Partial<LassoFilter> = {}, extra = {}): ContentPlace {
  return {
    pages,
    filter: { ...DEFAULT_LASSO_FILTER, ...filter },
    owns: () => true,
    coverOf: (_page, { x, y, w }) => ({ x, y, w, h: 20 }),
    tableFrameOf: (table) => ({ x: table.x, y: table.y, w: 100, h: 100 }),
    joined: null,
    ...extra,
  };
}

const pick = (strokes: Stroke[], extra: Partial<GroupSelection> = {}): GroupSelection => ({
  pageId: "p1",
  strokes,
  images: [],
  textBoxes: [],
  ...extra,
});

const ids = (sel: GroupSelection): string[] =>
  [...sel.strokes, ...sel.textBoxes].map((element) => element.id);

const box = rect("box", 100, 100, 200, 200);

describe("what goes with a shape", () => {
  it("is the ink and text in it, whichever came first, in the page's order", () => {
    const page = pageWith(
      [
        line("before", 120, 200, 150),
        box,
        line("after", 120, 200, 180),
        line("out", 320, 400, 150),
      ],
      [text("in", 150, 220), text("far", 500, 220)],
    );
    expect(ids(withShapeContent(pick([box]), place([page])))).toEqual([
      "before",
      "box",
      "after",
      "in",
    ]);
  });

  it("is only the text typed on it with the switch off", () => {
    const page = pageWith(
      [box, line("a", 120, 200, 150)],
      [text("in", 150, 220), text("label", 900, 900, { onShape: "box" })],
    );
    const off = place([page], { shapeContent: false });
    expect(ids(withShapeContent(pick([box]), off))).toEqual(["box", "label"]);
    expect(ids(withShapeLabels(pick([box]), [page]))).toEqual(["box", "label"]);
    expect(withShapeContent(pick([box]), off, false)).toMatchObject({ textBoxes: [] });
  });

  it("takes a stroke nine tenths inside, not one that crosses out", () => {
    const page = pageWith([box, line("just", 120, 305, 150), line("cross", 120, 400, 180)]);
    expect(ids(withShapeContent(pick([box]), place([page])))).toEqual(["box", "just"]);
  });

  it("does not take a text box that is much larger than the shape round one word of it", () => {
    const page = pageWith([box], [text("wide", -300, 190, { w: 1000 })]);
    expect(ids(withShapeContent(pick([box]), place([page])))).toEqual(["box"]);
  });

  it("goes only with shapes picked up alone: a lasso says itself what it takes", () => {
    const word = line("word", 320, 400, 150);
    const page = pageWith([box, line("a", 120, 200, 150), word]);
    const both = pick([box, word]);
    expect(withShapeContent(both, place([page]))).toBe(both);
    const all = pick([...page.strokes]);
    expect(withShapeContent(all, place([page]))).toBe(all);
  });

  it("leaves what the lasso's switches leave out, and what may not be edited", () => {
    const page = pageWith([box, line("a", 120, 200, 150)], [text("t", 150, 220)]);
    const sel = pick([box]);
    expect(ids(withShapeContent(sel, place([page], { handwriting: false })))).toEqual(["box", "t"]);
    expect(ids(withShapeContent(sel, place([page], { textBoxes: false })))).toEqual(["box", "a"]);
    expect(withShapeContent(sel, place([page], {}, { owns: () => false }))).toBe(sel);
  });

  it("brings a shape inside it with that shape's own text", () => {
    const inner = rect("inner", 120, 120, 80, 80);
    const page = pageWith(
      [box, inner],
      [
        text("on-inner", 130, 150, { onShape: "inner" }),
        text("on-box", 150, 250, { onShape: "box" }),
      ],
    );
    const sel = pick([box]);
    expect(ids(withShapeContent(sel, place([page])))).toEqual([
      "box",
      "inner",
      "on-inner",
      "on-box",
    ]);
    // A resize wraps the shape's own text again; the inner one's grows with it.
    expect(ids(withShapeContent(sel, place([page]), false))).toEqual(["box", "inner", "on-inner"]);
  });

  it("leaves text typed on a shape that stays, and what is on a sticky note", () => {
    const over = rect("over", 150, 150, 400, 100);
    const page = pageWith(
      [box, over, line("noted", 120, 200, 150)],
      [text("on-over", 180, 180, { onShape: "over" }), text("n", 150, 220, { onSticky: "i1" })],
    );
    page.strokes[2].onSticky = "i1";
    expect(ids(withShapeContent(pick([box]), place([page])))).toEqual(["box"]);
  });

  it("leaves the writing in a table with the table", () => {
    const page = pageWith([box, line("cell", 120, 180, 150), line("free", 120, 180, 250)]);
    page.tables = [{ id: "tb", x: 110, y: 110 } as TableElement];
    expect(ids(withShapeContent(pick([box]), place([page])))).toEqual(["box", "free"]);
  });

  it("takes touching cover tape as one piece, or not at all", () => {
    const tape = (id: string, x0: number, x1: number, y: number): Stroke =>
      ink(id, [[x0, y], [x1, y]], { tool: "tape", size: 20, color: "#e6d3a3" }); // prettier-ignore
    const page = pageWith([
      box,
      tape("in1", 120, 180, 150),
      tape("in2", 170, 240, 150),
      tape("half1", 120, 250, 250),
      tape("half2", 240, 420, 250),
    ]);
    expect(ids(withShapeContent(pick([box]), place([page])))).toEqual(["box", "in1", "in2"]);
  });
});

describe("a copy lying over its original", () => {
  const shifted = (stroke: Stroke, id: string): Stroke => ({
    ...stroke,
    id,
    pts: stroke.pts.map((v, i) => (i % 3 === 2 ? v : v + 24)),
  });

  it("keeps its own writing, as the original keeps its own", () => {
    const a = line("a", 150, 200, 150);
    const boxes = [box, shifted(box, "box2"), shifted(shifted(box, ""), "box3")];
    const writing = [a, shifted(a, "a2"), shifted(shifted(a, ""), "a3")];
    noteTogether(...boxes.map((shape, i) => ({ strokes: [shape, writing[i]], textBoxes: [] })));
    const page = pageWith([box, a, boxes[1], writing[1], boxes[2], writing[2]]);
    boxes.forEach((shape, i) => {
      expect(ids(withShapeContent(pick([shape]), place([page])))).toEqual([
        shape.id,
        writing[i].id,
      ]);
    });
  });

  it("moved off its original into another box, its writing is that box's", () => {
    const copy = line("copied", 120, 200, 150);
    noteTogether({ strokes: [copy, rect("gone", 900, 900, 50, 50)], textBoxes: [] });
    const page = pageWith([box, copy]);
    expect(ids(withShapeContent(pick([box]), place([page])))).toEqual(["box", "copied"]);
  });

  it("takes what is written in it later, inside a larger shape too", () => {
    const [first, copy] = [rect("first", 20, 20, 100, 100), rect("copy", 300, 300, 100, 100)];
    noteTogether({ strokes: [first], textBoxes: [] }, { strokes: [copy], textBoxes: [] });
    const page = pageWith(
      [rect("frame", 0, 0, 900, 900), first, copy, line("new", 310, 380, 350)],
      [text("typed", 320, 370)],
    );
    expect(ids(withShapeContent(pick([copy]), place([page])))).toEqual(["copy", "new", "typed"]);
  });

  it("gives back the copies of what was selected", () => {
    const a = line("a", 1, 2, 3);
    const from = { pageId: "p1", strokes: [a, box], images: [], textBoxes: [] };
    const made = { ...from, strokes: [shifted(a, "a2"), shifted(box, "box2")] };
    expect(ownCopies(made, from, pick([box])).strokes).toEqual([made.strokes[1]]);
    expect(ownCopies(made, { ...from, pageId: "p2" }, pick([box])).strokes).toEqual([]);
  });
});

describe("a shape filled with the Fill tool", () => {
  it.each([1, 2, 4, 8])("takes its colour along, its line %d wide", (size) => {
    for (const off of [0, 0.3, 0.77]) {
      const outline = { ...rect("box", 100 + off, 100 + off, 150, 100), size };
      const found = bucketFill({
        width: 600,
        height: 800,
        ink: [{ pts: outline.pts, radius: size * 0.35 }],
        x: 170,
        y: 150,
        gap: 8,
      } as never) as unknown as { outline: number[] };
      const fill = fillStroke("fill", "#74c0fc", found.outline);
      const word = line("word", 130, 200, 150);
      const page = pageWith([fill, outline, word]);
      expect(ids(withShapeContent(pick([outline]), place([page])))).toEqual([
        "fill",
        "box",
        "word",
      ]);
      // The colour picked up by itself is only the colour.
      expect(ids(withShapeContent(pick([fill]), place([page])))).toEqual(["fill"]);
    }
  });
});

describe("over joined pages", () => {
  const pages = [
    pageWith([rect("box", 100, 900, 300, 800)]),
    pageWith([line("below", 120, 200, 40)], [], "p2"),
  ];
  const { boxes } = layoutPages(pages, { gap: 0 } as never);
  // On the second page, inside the part of the box that reaches over the join.
  const reach = boxes[1].y - boxes[0].y;
  pages[0].strokes[0] = rect("box", 100, reach - 100, 300, 400);
  const sel = pick([pages[0].strokes[0]]);

  it("brings what belongs to the page beside it, on that page", () => {
    const now = withShapeContent(sel, place(pages, {}, { joined: boxes }));
    expect(now.pageId).toBe("p1");
    expect(now.parts?.map((part) => [part.pageId, ids(part)])).toEqual([
      ["p1", ["box"]],
      ["p2", ["below"]],
    ]);
    expect(onlyOwn(now, sel)).toMatchObject({ pageId: "p1", strokes: sel.strokes });
    expect(onlyOwn(now, sel)?.parts).toBeUndefined();
  });

  it("tells a copy from its original, and gives a copy what is written in it later", () => {
    const shape = pages[0].strokes[0];
    const below = pages[1].strokes[0];
    const copy = rect("copy", 124, reach - 76, 300, 400);
    const copied = line("copied", 144, 224, 64);
    noteTogether({ strokes: [shape, below], textBoxes: [] }, { strokes: [copy, copied], textBoxes: [] }); // prettier-ignore
    const mirror = { ...rect("m", 124, -76, 300, 400), join: "p1/copy" };
    const both = [pageWith([shape, copy]), pageWith([below, copied, mirror], [], "p2")];
    const joined = place(both, {}, { joined: boxes });
    const taken = (stroke: Stroke) => ids(withShapeContent(pick([stroke]), joined));
    expect(taken(shape)).toEqual(["box", "below"]);
    expect(taken(copy)).toEqual(["copy", "copied"]);
    both[1].strokes.push(line("new", 200, 280, 200));
    expect(taken(copy)).toEqual(["copy", "copied", "new"]);
  });

  it("stays on its own page when the pages stand apart", () => {
    expect(withShapeContent(sel, place(pages))).toBe(sel);
  });
});
