import { describe, expect, it } from "vitest";
import { layoutPages } from "../../src/canvas/page-layout";
import {
  type GroupSelection,
  type PagePart,
  type SpreadMotion,
  gatherSelection,
  isSpread,
  keptOn,
  loopOn,
  moveSpread,
  pagesUnderLoop,
  partOffset,
  partsCommand,
  partsOf,
  selectionOf,
  selectionStillOn,
} from "../../src/canvas/spread-selection";
import { selectionBounds } from "../../src/canvas/lasso";
import {
  type ImageElement,
  type InkDocument,
  type Page,
  type Stroke,
  blankPage,
  emptyDocument,
} from "../../src/model/document";
import { History } from "../../src/model/history";
import { RecolorStrokes, RemoveElements } from "../../src/model/selection-commands";

const line = (id: string, x: number, y: number): Stroke => ({
  id,
  tool: "pen",
  color: "#000000",
  size: 2,
  pts: [x, y, 0.5, x + 100, y + 20, 0.5],
});
const picture = (id: string, x: number, y: number): ImageElement => ({
  id,
  path: "a.png",
  x,
  y,
  w: 80,
  h: 60,
});

/** Three pages set apart: a line at the foot of the first, a line and a picture at the top of the second. */
function notebook() {
  const page = (id: string, strokes: Stroke[], images: ImageElement[] = []): Page => ({
    ...blankPage(id, { width: 800, height: 1000 }),
    strokes,
    images,
  });
  const doc: InkDocument = {
    ...emptyDocument(),
    pages: [
      page("p1", [line("s1", 100, 900), line("s2", 100, 100)]),
      page("p2", [line("s3", 100, 60)], [picture("i1", 300, 50)]),
      page("p3", [line("s4", 100, 60)]),
    ],
  };
  const { boxes } = layoutPages(doc.pages, {});
  const [p1, p2] = doc.pages;
  const sel = selectionOf([
    { pageId: "p1", strokes: [p1.strokes[0]], images: [], textBoxes: [] },
    { pageId: "p2", strokes: [...p2.strokes], images: [...p2.images], textBoxes: [] },
  ]) as GroupSelection;
  const bounds = (part: PagePart) => selectionBounds(part.strokes, part.images, []);
  const history = new History();
  const move = (motion: SpreadMotion) => {
    const steps: Parameters<typeof history.group>[0][number][] = [];
    const now = moveSpread(
      sel,
      motion,
      { boxes, boundsOf: bounds, heightsOf: () => new Map() },
      (command) => {
        steps.push(command);
        history.push(doc, command);
      },
    );
    history.group(steps, "Move");
    return now as GroupSelection;
  };
  return { doc, boxes, sel, bounds, history, move };
}

/** What each page holds, by id. */
const held = (doc: InkDocument): string[][] =>
  doc.pages.map((page) => [...page.strokes, ...page.images].map((element) => element.id));

describe("a selection over several pages", () => {
  it("lists everything, and says what is on which page", () => {
    const { sel } = notebook();
    expect(isSpread(sel)).toBe(true);
    expect(sel.pageId).toBe("p1");
    expect(sel.strokes.map((s) => s.id)).toEqual(["s1", "s3"]);
    expect(partsOf(sel).map((part) => [part.pageId, part.strokes.length])).toEqual([
      ["p1", 1],
      ["p2", 1],
    ]);
  });

  it("is a plain one where one page holds it all, and none where nothing does", () => {
    const { doc } = notebook();
    const nothing = { strokes: [], images: [], textBoxes: [] };
    const two = { ...nothing, strokes: doc.pages[1].strokes };
    const one = selectionOf([
      { pageId: "p1", ...nothing },
      { pageId: "p2", ...two },
    ]);
    expect(one?.pageId).toBe("p2");
    expect(isSpread(one)).toBe(false);
    expect(selectionOf([{ pageId: "p1", ...nothing }])).toBeNull();
  });

  it("drops what is no longer on its page", () => {
    const { doc, sel } = notebook();
    doc.pages[0].strokes = [];
    const left = selectionStillOn(doc, sel);
    expect(left?.pageId).toBe("p2");
    expect(isSpread(left)).toBe(false);
    doc.pages.splice(1, 1);
    expect(selectionStillOn(doc, sel)).toBeNull();
  });

  it("reaches the pages its loop lies over, and joined the ones beside", () => {
    const { boxes } = notebook();
    const loop = { minX: 50, minY: 850, maxX: 400, maxY: 1200 };
    const ids = (joined: boolean, area = loop) =>
      pagesUnderLoop(boxes, boxes[0], area, joined).map((box) => box.id);
    expect(ids(false)).toEqual(["p2"]);
    expect(ids(false, { ...loop, maxY: 2900 })).toEqual(["p2", "p3"]);
    // Only over the gap: no page.
    expect(ids(false, { ...loop, maxY: 1001 })).toEqual([]);
    expect(ids(true, { ...loop, maxY: 900 })).toEqual(["p2"]);
    expect(loopOn([10, 1100], boxes[0], boxes[1])).toEqual([10, 1100 - boxes[1].y + boxes[0].y]);
  });

  it("is edited on every page as one step", () => {
    const { doc, sel, history } = notebook();
    const before = structuredClone(doc.pages);
    const red = partsCommand(sel, (p) => new RecolorStrokes(p.pageId, p.strokes, "#ff0000"));
    if (red) history.push(doc, red);
    expect([doc.pages[0].strokes[0].color, doc.pages[1].strokes[0].color]).toEqual([
      "#ff0000",
      "#ff0000",
    ]);
    history.undo(doc);
    expect(doc.pages).toEqual(before);
    const gone = partsCommand(sel, (p) => new RemoveElements(p.pageId, p));
    if (gone) history.push(doc, gone);
    expect(held(doc)).toEqual([["s2"], [], ["s4"]]);
    history.undo(doc);
    expect(doc.pages).toEqual(before);
  });

  it("copies all of it into one page's space", () => {
    const { boxes, sel } = notebook();
    let n = 0;
    const next = () => `n${n++}`;
    const ids = {
      stroke: next,
      image: next,
      textBox: next,
      table: next,
      graph: next,
      equation: next,
    };
    const all = gatherSelection(boxes, sel, ids, 5, 0);
    const down = boxes[1].y - boxes[0].y;
    expect(partOffset(boxes, sel, "p2")).toEqual({ x: 0, y: down });
    expect(all.strokes.map((s) => s.pts.slice(0, 2))).toEqual([
      [105, 900],
      [105, 60 + down],
    ]);
    expect(all.images.map((i) => [i.x, i.y])).toEqual([[305, 50 + down]]);
    // The notebook's own are left as they were.
    expect(sel.strokes[1].pts.slice(0, 2)).toEqual([100, 60]);
  });
});

describe("moveSpread", () => {
  it("moves each part on its own page while it stays there", () => {
    const { doc, sel, history, move } = notebook();
    const before = structuredClone(doc.pages);
    const now = move({ kind: "move", dx: 30, dy: 20 });
    expect(held(doc)).toEqual([["s1", "s2"], ["s3", "i1"], ["s4"]]);
    expect(sel.strokes.map((s) => s.pts.slice(0, 2))).toEqual([
      [130, 920],
      [130, 80],
    ]);
    expect(isSpread(now)).toBe(true);
    history.undo(doc);
    expect(doc.pages).toEqual(before);
    expect(history.canUndo()).toBe(false);
  });

  it("puts a part on the page it is dropped on, whole, and one undo brings all back", () => {
    for (const [dy, pages] of [
      [-400, [["s1", "s2", "s3", "i1"], [], ["s4"]]],
      [400, [["s2"], ["s3", "s1", "i1"], ["s4"]]],
      [1000, [["s2"], ["s1"], ["s4", "s3", "i1"]]],
    ] as const) {
      const { doc, bounds, history, move } = notebook();
      const before = structuredClone(doc.pages);
      const now = move({ kind: "move", dx: 0, dy });
      expect(held(doc)).toEqual(pages);
      for (const part of partsOf(now)) {
        const b = bounds(part);
        expect(b && b.minY >= 0 && b.maxY <= 1000).toBe(true);
      }
      expect(now.strokes.map((s) => s.id).sort()).toEqual(["s1", "s3"]);
      history.undo(doc);
      expect(doc.pages).toEqual(before);
      history.redo(doc);
      expect(held(doc)).toEqual(pages);
    }
  });

  it("resizes, turns and mirrors all of it about one point, leaving nothing between pages", () => {
    const motions: SpreadMotion[] = [
      { kind: "scale", x: 100, y: 900, k: 1.5 },
      { kind: "scale", x: 100, y: 900, k: 0.5 },
      { kind: "flip", x: 250, y: 1000, axis: "y" },
      { kind: "flip", x: 250, y: 1000, axis: "x" },
      {
        kind: "turn",
        motion: { anchor: { x: 250, y: 1000 }, angle: Math.PI / 2, dx: 0, dy: 0 },
      },
    ];
    for (const motion of motions) {
      const { doc, bounds, history, move } = notebook();
      const before = structuredClone(doc.pages);
      const now = move(motion);
      expect(held(doc).flat().sort()).toEqual(["i1", "s1", "s2", "s3", "s4"]);
      for (const part of partsOf(now)) {
        const b = bounds(part);
        expect(b && b.minX >= -1e-9 && b.maxX <= 800 && b.minY >= -1e-9 && b.maxY <= 1000).toBe(
          true,
        );
      }
      history.undo(doc);
      expect(doc.pages).toEqual(before);
    }
  });

  it("pulls a part a turn put past its page's edge back onto it", () => {
    const { doc, boxes, bounds, history, move } = notebook();
    const before = structuredClone(doc.pages);
    // About the middle of what is at the top of the second page: it ends up taller than its place.
    const anchor = { x: 240, y: boxes[1].y - boxes[0].y + 80 };
    const now = move({ kind: "turn", motion: { anchor, angle: Math.PI / 2, dx: 0, dy: 0 } });
    for (const part of partsOf(now)) {
      const b = bounds(part);
      expect(b?.minY).toBeGreaterThanOrEqual(0);
      expect(b?.maxY).toBeLessThanOrEqual(1000);
    }
    history.undo(doc);
    expect(doc.pages).toEqual(before);
  });

  it("keeps a part no further past its page's edge than it was", () => {
    const page = { width: 800, height: 1000 };
    const over = { minX: -20, minY: 900, maxX: 100, maxY: 1010 };
    expect(keptOn(over, -50, 40, page)).toEqual({ dx: 0, dy: 0 });
    expect(keptOn(over, 50, -40, page)).toEqual({ dx: 50, dy: -40 });
  });
});
