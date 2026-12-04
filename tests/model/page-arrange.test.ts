import { describe, expect, it } from "vitest";
import {
  emptyDocument,
  pdfFrameOf,
  type Backdrop,
  type InkDocument,
  type Page,
} from "../../src/model/document";
import { History } from "../../src/model/history";
import {
  DEFAULT_ARRANGEMENT,
  arrangedMargin,
  arrangementOf,
  clampArrangement,
  snapArrangement,
  withArrangement,
} from "../../src/model/page-arrange";
import {
  SetPageMargin,
  marginFloor,
  marginOf,
  marginSideOf,
  marginStrips,
} from "../../src/model/page-margin";
import { sizeGeometry } from "../../src/model/templates";

const SLIDE = { width: 1280, height: 720 };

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

describe("arrangedMargin", () => {
  it("puts a 16:9 slide at the top centre of A4 portrait, room below", () => {
    const m = arrangedMargin(SLIDE, { ...DEFAULT_ARRANGEMENT });
    expect(m.top).toBe(0);
    expect(m.left).toBe(m.right);
    expect(m.bottom).toBeGreaterThan(0);
    // The sheet is A4-shaped (within a page px of rounding).
    const paper = sizeGeometry("standard", false);
    const width = m.left + SLIDE.width + m.right;
    const height = m.top + SLIDE.height + m.bottom;
    expect(width / height).toBeCloseTo(paper.width / paper.height, 2);
    // 94 % of the width.
    expect(SLIDE.width / width).toBeCloseTo(0.94, 2);
  });

  it("puts a portrait worksheet at the left of A4 landscape, room on the right", () => {
    const m = arrangedMargin(
      { width: 1000, height: 1414 },
      { size: "standard", landscape: true, widthPercent: 100, alignX: 0, alignY: 0 },
    );
    expect(m.left).toBe(0);
    expect(m.top).toBe(0);
    expect(m.bottom).toBe(0);
    expect(m.right).toBeGreaterThan(0);
  });

  it("at 100 % wide the frame fills the paper's width", () => {
    const m = arrangedMargin(SLIDE, { ...DEFAULT_ARRANGEMENT, widthPercent: 100 });
    expect(m.left + m.right).toBe(0);
    expect(m.bottom).toBeGreaterThan(0);
  });

  it("gives no room on an axis the frame fills, and never a negative one", () => {
    // Very tall frame: height limits, the room is on the sides.
    const m = arrangedMargin({ width: 500, height: 3000 }, { ...DEFAULT_ARRANGEMENT });
    for (const side of [m.left, m.right, m.top, m.bottom]) expect(side).toBeGreaterThanOrEqual(0);
    expect(m.top + m.bottom).toBe(0);
    expect(m.left + m.right).toBeGreaterThan(0);
  });

  it("aligns in the room: bottom puts it under, right beside", () => {
    const base = { ...DEFAULT_ARRANGEMENT, alignX: 1, alignY: 1 };
    const m = arrangedMargin(SLIDE, base);
    expect(m.right).toBe(0);
    expect(m.bottom).toBe(0);
    expect(m.top).toBeGreaterThan(0);
  });
});

describe("clampArrangement", () => {
  it("makes bad input valid", () => {
    expect(clampArrangement()).toEqual(DEFAULT_ARRANGEMENT);
    const bad = clampArrangement({
      size: "nope",
      widthPercent: Number.NaN,
      alignX: 7,
      alignY: -3,
      landscape: "yes" as unknown as boolean,
    });
    expect(bad).toEqual({ ...DEFAULT_ARRANGEMENT, alignX: 1, alignY: 0 });
    expect(clampArrangement({ widthPercent: 5 }).widthPercent).toBe(25);
    expect(clampArrangement({ widthPercent: 400 }).widthPercent).toBe(100);
    expect(clampArrangement({ alignX: Number.POSITIVE_INFINITY }).alignX).toBe(
      DEFAULT_ARRANGEMENT.alignX,
    );
  });

  it("arrangedMargin accepts nonsense without throwing", () => {
    const m = arrangedMargin(SLIDE, {
      size: "x",
      landscape: false,
      widthPercent: NaN,
      alignX: NaN,
      alignY: NaN,
    });
    expect(Number.isFinite(m.left + m.right + m.top + m.bottom)).toBe(true);
    expect(arrangedMargin({ width: 0, height: 0 }, DEFAULT_ARRANGEMENT)).toEqual({
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
    });
  });
});

describe("withArrangement and arrangementOf", () => {
  for (const [name, backdrop] of [
    ["a PDF page", PDF],
    ["a lined paper page", LINED],
  ] as const) {
    it(`round-trips on ${name}`, () => {
      const wanted = {
        size: "standard",
        landscape: false,
        widthPercent: 80,
        alignX: 0.25,
        alignY: 0.5,
      };
      const made = withArrangement(SLIDE, backdrop, wanted, "lined");
      expect(made.backdrop.frame).toMatchObject({ width: 1280, height: 720 });
      expect(made.backdrop.marginPaper).toBe("lined");
      const { page } = pageOn(made.backdrop, made.geometry.width, made.geometry.height);
      const back = arrangementOf(page);
      expect(back.size).toBe(wanted.size);
      expect(back.landscape).toBe(false);
      expect(back.widthPercent).toBe(80);
      expect(back.alignX).toBeCloseTo(0.25, 2);
      expect(back.alignY).toBeCloseTo(0.5, 2);
    });
  }

  it("finds the landscape paper for a wide sheet, and is valid for a page never arranged", () => {
    const wide = withArrangement(
      { width: 1000, height: 1414 },
      PDF,
      { size: "standard", landscape: true, widthPercent: 100, alignX: 0, alignY: 0 },
      "plain",
    );
    const { page } = pageOn(wide.backdrop, wide.geometry.width, wide.geometry.height);
    expect(arrangementOf(page).landscape).toBe(true);
    expect(wide.backdrop.marginPaper).toBeUndefined();

    const plain = pageOn(LINED).page;
    const a = arrangementOf(plain);
    expect(a).toEqual(clampArrangement(a));
    expect(a.widthPercent).toBe(100);
  });

  it("leaves the page as it was where there is no room", () => {
    const geometry = { width: 1000, height: 1414 };
    const made = withArrangement(
      geometry,
      PDF,
      { size: "standard", landscape: false, widthPercent: 100, alignX: 0, alignY: 0 },
      "lined",
    );
    expect(made.geometry).toBe(geometry);
    expect(made.backdrop).toBe(PDF);
  });
});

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

  it("applies a whole arrangement and takes it back to no frame", () => {
    const { doc, page } = pageOn(LINED);
    const margin = arrangedMargin(page.geometry, {
      ...DEFAULT_ARRANGEMENT,
      alignY: 0.5,
      alignX: 1,
    });
    new SetPageMargin([{ page, margin, paper: "lined" }]).apply(doc);
    expect(marginOf(page)).toEqual(margin);
    expect(pdfFrameOf(page.backdrop, page.geometry)).toMatchObject({
      x: margin.left,
      y: margin.top,
    });
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }]).apply(doc);
    expect(page.backdrop.frame).toBeUndefined();
    expect(page.geometry).toEqual({ width: 1000, height: 1400 });
  });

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

describe("snapArrangement", () => {
  const frame = SLIDE;
  const a = { ...DEFAULT_ARRANGEMENT, alignX: 0.5, alignY: 0.5 };
  const room = () => {
    const m = arrangedMargin(frame, a);
    return { x: m.left + m.right, y: m.top + m.bottom };
  };

  it("snaps to a line-aligned top within the threshold, and is free outside it", () => {
    const { y } = room();
    const lines = { pitchY: 100, phaseY: 0 };
    // Aim a few px past a multiple of 100 that is inside the room, away from 0, the middle and the end.
    const target = 100 * Math.round((y * 0.3) / 100);
    const near = { ...a, alignY: (target + 4) / y };
    const snapped = snapArrangement(frame, near, lines, 8);
    expect(snapped.snappedY).toBe(true);
    expect(snapped.guides.y).toBe("lines");
    expect(arrangedMargin(frame, snapped.arrangement).top % 100).toBe(0);
    const far = { ...a, alignY: (target + 30) / y };
    const free = snapArrangement(frame, far, lines, 8);
    expect(free.snappedY).toBe(false);
    expect(free.arrangement.alignY).toBe(far.alignY);
    expect(free.guides.y).toBeUndefined();
  });

  it("counts the page's first-line offset", () => {
    const { y } = room();
    const lines = { pitchY: 100, phaseY: 30 };
    const near = { ...a, alignY: (270 + 3) / y };
    const snapped = snapArrangement(frame, near, lines, 8);
    expect(snapped.guides.y).toBe("lines");
    expect(arrangedMargin(frame, snapped.arrangement).top).toBe(270);
  });

  it("snaps the left margin to a column on grid paper", () => {
    const { x } = room();
    const lines = { pitchX: 17, phaseX: 0 };
    const near = { ...a, alignX: (17 + 3) / x };
    const snapped = snapArrangement(frame, near, lines, 8);
    expect(snapped.snappedX).toBe(true);
    expect(arrangedMargin(frame, snapped.arrangement).left).toBe(17);
  });

  it("lets an alignment guide win over a nearer line", () => {
    const { y } = room();
    // Pitch 10 lines are everywhere; the middle is 5 px off, a line only 1 px.
    const near = { ...a, alignY: (y / 2 + 5) / y };
    const snapped = snapArrangement(frame, near, { pitchY: 11, phaseY: 0 }, 8);
    expect(snapped.guides.y).toBe("centre");
    expect(snapped.arrangement.alignY).toBeCloseTo(0.5, 6);
  });

  it("with no lines it only snaps to the alignments", () => {
    const { x, y } = room();
    const s = snapArrangement(frame, { ...a, alignX: 4 / x, alignY: 1 - 3 / y }, null, 8);
    expect(s.guides).toEqual({ x: "start", y: "end" });
    expect(s.arrangement.alignX).toBe(0);
    expect(s.arrangement.alignY).toBe(1);
    const free = snapArrangement(frame, { ...a, alignX: 0.3, alignY: 0.3 }, null, 8);
    expect(free.snappedX || free.snappedY).toBe(false);
    expect(free.arrangement.alignX).toBe(0.3);
  });

  it("does nothing where there is no room", () => {
    const s = snapArrangement(frame, { ...a, widthPercent: 100, alignX: 0.01 }, null, 8);
    expect(s.snappedX).toBe(false);
  });
});
