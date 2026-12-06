import { describe, expect, it } from "vitest";
import {
  emptyDocument,
  type Backdrop,
  type InkDocument,
  type Page,
} from "../../src/model/document";
import { History } from "../../src/model/history";
import {
  SetPageMargin,
  marginFloor,
  marginOf,
  marginSideOf,
  marginStrips,
} from "../../src/model/page-margin";

function pageOn(backdrop: Backdrop, width = 1000, height = 1400): { doc: InkDocument; page: Page } {
  const doc = emptyDocument();
  const page = doc.pages[0];
  page.geometry = { width, height };
  page.backdrop = backdrop;
  page.strokes = [];
  page.images = [];
  page.textBoxes = [];
  return { doc, page };
}

const PDF: Backdrop = { kind: "pdf", path: "Slides.pdf", page: 0 };
const LINED: Backdrop = { kind: "ruled-wide" };

describe("SetPageMargin with a top margin", () => {
  for (const [name, backdrop] of [
    ["a PDF page", PDF],
    ["a lined paper page", LINED],
  ] as const) {
    it(`moves ink down by the top and back on undo, on ${name}`, () => {
      const { doc, page } = pageOn(backdrop);
      page.strokes.push({ id: "s1", color: "#000", size: 4, tool: "pen", pts: [100, 200, 0.5] });
      page.textBoxes.push({ id: "t1", x: 50, y: 60, w: 200, h: 40, text: "n" } as never);
      page.comments = [{ id: "c1", x: 300, y: 400, text: "?", author: "you", created: 1 }];
      page.sections = [{ id: "c2", x: 10, y: 20, title: "S" } as never];
      page.regions = [{ id: "rg1", name: "r", x: 5, y: 6, w: 10, h: 10 }];
      const before = structuredClone(page);
      const history = new History();
      history.push(
        doc,
        new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 300, bottom: 0 } }]),
      );
      expect(page.geometry.height).toBe(1700);
      expect(page.backdrop.frame).toEqual({ x: 0, y: 300, width: 1000, height: 1400 });
      expect(page.strokes[0].pts[1]).toBe(500);
      expect(page.textBoxes[0].y).toBe(360);
      expect(page.comments[0].y).toBe(700);
      expect(page.sections?.[0].y).toBe(320);
      expect(page.regions?.[0].y).toBe(306);
      expect(marginOf(page)).toEqual({ left: 0, right: 0, top: 300, bottom: 0 });
      expect(marginSideOf(marginOf(page))).toBe("custom");
      history.undo(doc);
      expect(page.geometry).toEqual(before.geometry);
      expect(page.backdrop).toEqual(before.backdrop);
      expect(page.strokes[0].pts).toEqual(before.strokes[0].pts);
      expect(page.comments?.[0]).toEqual(before.comments?.[0]);
      expect(page.sections?.[0]).toEqual(before.sections?.[0]);
      expect(page.regions?.[0]).toEqual(before.regions?.[0]);
    });
  }

  it("keeps ink above the frame: the floor and keepContent", () => {
    const { doc, page } = pageOn(PDF);
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 300, bottom: 0 } }]).apply(doc);
    page.strokes.push({ id: "s1", color: "#000", size: 4, tool: "pen", pts: [100, 100, 0.5] });
    expect(marginFloor(page).top).toBe(202);
    const closing = new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }]);
    closing.apply(doc);
    expect(marginOf(page).top).toBe(202);
    closing.invert(doc);
    expect(marginOf(page).top).toBe(300);
  });

  it("deleting a top margin with dropContent takes what lies wholly in it", () => {
    const { doc, page } = pageOn(PDF);
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 300, bottom: 0 } }]).apply(doc);
    page.strokes.push({ id: "s1", color: "#000", size: 4, tool: "pen", pts: [100, 100, 0.5] });
    const drop = new SetPageMargin(
      [{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }],
      true,
    );
    drop.apply(doc);
    expect(page.strokes).toHaveLength(0);
    drop.invert(doc);
    expect(page.strokes).toHaveLength(1);
  });

  it("lays the strips: sides full height, the top between them before the bottom", () => {
    const { doc, page } = pageOn(PDF);
    new SetPageMargin([
      { page, margin: { left: 100, right: 200, top: 50, bottom: 60 }, paper: "lined" },
    ]).apply(doc);
    expect(marginStrips(page)).toEqual([
      { x: 0, y: 0, width: 100, height: 1510 },
      { x: 1100, y: 0, width: 200, height: 1510 },
      { x: 100, y: 0, width: 1000, height: 50 },
      { x: 100, y: 1450, width: 1000, height: 60 },
    ]);
    expect(marginSideOf(marginOf(page))).toBe("custom");
  });
});
