import { describe, expect, it } from "vitest";
import {
  type ArrangeLimits,
  type Layout,
  centreFrame,
  dragSheet,
  fitView,
  hitTest,
  moveFrame,
  nudgeFrame,
  resizeFrame,
  toCss,
  toPage,
} from "../../src/model/arrange-layout";
import {
  ARRANGE_SHEET_LONG,
  ARRANGE_SHEET_SHORT,
  SHEET_SHAPES,
  marginsOf,
  pickSnap,
  snapFrameMove,
  snapFrameResize,
  snapSheetEdge,
} from "../../src/model/arrange-snap";

const NONE = { left: 0, right: 0, top: 0, bottom: 0 };
const LIMITS: ArrangeLimits = {
  floor: NONE,
  resizable: true,
  aspect: 16 / 9,
  minShare: 0.25,
  scale: null,
  lines: null,
};

/** A 900 x 506 slide at (50, 0) on a 1000 x 1400 sheet. */
function layout(): Layout {
  return {
    sheet: { width: 1000, height: 1400 },
    frame: { x: 50, y: 0, width: 900, height: 506.25 },
  };
}

describe("pickSnap", () => {
  it("takes the nearest guide within the threshold, the earlier kind first", () => {
    const r = pickSnap(
      10,
      [
        { value: 12, guide: { kind: "lines" } },
        { value: 16, guide: { kind: "equal" } },
      ],
      8,
    );
    expect(r.value).toBe(16);
    expect(r.guide?.kind).toBe("equal");
  });
  it("leaves a value outside every threshold alone", () => {
    expect(pickSnap(10, [{ value: 30, guide: { kind: "equal" } }], 8)).toEqual({ value: 10 });
  });
});

describe("snapSheetEdge", () => {
  it("pulls a margin to equal margins within the threshold, and is free outside it", () => {
    const start = layout();
    // The right margin is 50: a left margin asked for at 55 snaps to it.
    const near = snapSheetEdge(start, "left", 55, LIMITS, 8);
    expect(near.margin).toBe(50);
    expect(near.guide?.kind).toBe("equal");
    const far = snapSheetEdge(start, "left", 70, LIMITS, 8);
    expect(far.margin).toBe(70);
    expect(far.guide).toBeUndefined();
  });

  it("pulls the sheet to A4's exact shape and names it", () => {
    const start: Layout = {
      sheet: { width: 1000, height: 1448 },
      frame: { x: 50, y: 0, width: 900, height: 506.25 },
    };
    // A4 portrait at this height is 1024 wide: a right margin of 74 (the left is 50).
    const r = snapSheetEdge(start, "right", 77, LIMITS, 8);
    expect(r.guide).toEqual({ kind: "shape", label: "A4" });
    const width = 50 + 900 + r.margin;
    expect(width / 1448).toBeCloseTo(1024 / 1448, 6);
  });

  it("knows A4 and Letter, portrait and landscape", () => {
    expect(SHEET_SHAPES.map((s) => s.label)).toEqual(["A4", "A4", "Letter", "Letter"]);
    expect(SHEET_SHAPES[0].ratio).toBeLessThan(1);
    expect(SHEET_SHAPES[1].ratio).toBeGreaterThan(1);
  });

  it("prefers equal margins to a sheet shape, even a farther one", () => {
    const start: Layout = {
      sheet: { width: 1000, height: 1448 },
      frame: { x: 70, y: 0, width: 900, height: 506.25 },
    };
    // Shape A4 wants a right margin of 54; equal wants 70; asked 57 is nearer the shape.
    const r = snapSheetEdge(start, "right", 62, LIMITS, 8);
    expect(r.guide?.kind).toBe("equal");
    expect(r.margin).toBe(70);
  });

  it("prefers a sheet shape to the room's lines", () => {
    const start: Layout = {
      sheet: { width: 1000, height: 1448 },
      frame: { x: 10, y: 0, width: 900, height: 506.25 },
    };
    const lines = { pitchX: 30, rides: false, offsetX: 0, offsetY: 0 };
    // Shape: right margin 114. A rule at 120 + 0 would be 6 away: the shape wins.
    const r = snapSheetEdge(start, "right", 116, { ...LIMITS, lines }, 8);
    expect(r.guide?.kind).toBe("shape");
  });

  it("meets a rule where nothing earlier is near", () => {
    const start = layout();
    const lines = { pitchY: 40, rides: false, offsetX: 0, offsetY: 0 };
    // The room below ruled from the frame's foot: 500 is not a multiple of 40; 520 is.
    const r = snapSheetEdge(start, "bottom", 517, { ...LIMITS, lines }, 8);
    expect(r.guide?.kind).toBe("lines");
    expect(r.margin).toBe(520);
  });

  it("stops at the ink in the margin and never goes negative", () => {
    const start = layout();
    const floor = { ...NONE, right: 60 };
    expect(snapSheetEdge(start, "right", 10, { ...LIMITS, floor }, 0).margin).toBe(60);
    expect(snapSheetEdge(start, "left", -300, LIMITS, 0).margin).toBe(0);
  });
});

describe("dragSheet", () => {
  it("moves the dragged edge, leaves the frame, and keeps what it does not touch", () => {
    const start = layout();
    const { layout: next } = dragSheet(start, ["right"], { x: 1100, y: 700 }, LIMITS, 0);
    expect(next.sheet.width).toBe(1100);
    expect(next.sheet.height).toBe(1400);
    expect(next.frame).toEqual(start.frame);
  });

  it("an outward drag of the left edge makes the margin, the frame keeps its place in the sheet's own units shifted by it", () => {
    const start = layout();
    const { layout: next } = dragSheet(start, ["left"], { x: -100, y: 0 }, LIMITS, 0);
    expect(marginsOf(next).left).toBe(150);
    expect(marginsOf(next).right).toBe(50);
    expect(next.sheet.width).toBe(1100);
  });

  it("a corner moves two edges", () => {
    const start = layout();
    const { layout: next } = dragSheet(start, ["right", "bottom"], { x: 1200, y: 1700 }, LIMITS, 0);
    expect(next.sheet).toEqual({ width: 1200, height: 1700 });
  });

  it("the sheet stops at A3, either way up: a long side leaves the other at A3's short side", () => {
    const start = layout();
    const wide = dragSheet(start, ["right"], { x: 9000, y: 700 }, LIMITS, 0).layout;
    expect(wide.sheet.width).toBe(ARRANGE_SHEET_LONG);
    const both = dragSheet(wide, ["bottom"], { x: 0, y: 9000 }, LIMITS, 0).layout;
    // 1400 tall was under A3's short side; now the width is A3's long side, the height stops at its short side.
    expect(both.sheet.height).toBe(Math.max(1400, ARRANGE_SHEET_SHORT));
    const corner = dragSheet(start, ["right", "bottom"], { x: 9000, y: 9000 }, LIMITS, 0).layout;
    const long = Math.max(corner.sheet.width, corner.sheet.height);
    const short = Math.min(corner.sheet.width, corner.sheet.height);
    expect(long).toBeLessThanOrEqual(ARRANGE_SHEET_LONG);
    expect(short).toBeLessThanOrEqual(ARRANGE_SHEET_SHORT);
  });

  it("a page larger than A3 on its own keeps its size: the cap never cuts what is there", () => {
    const big: Layout = {
      sheet: { width: 3000, height: 3000 },
      frame: { x: 0, y: 0, width: 3000, height: 3000 },
    };
    const { layout: next } = dragSheet(big, ["right"], { x: 4000, y: 0 }, LIMITS, 0);
    expect(next.sheet.width).toBe(3000);
  });

  it("stops at the frame: an edge dragged inward leaves no negative margin", () => {
    const start = layout();
    const { layout: next } = dragSheet(start, ["right"], { x: 400, y: 0 }, LIMITS, 0);
    expect(marginsOf(next).right).toBe(0);
    expect(next.sheet.width).toBe(950);
  });
});

describe("moveFrame", () => {
  it("keeps the sheet and the margins' total, and pulls to the middle", () => {
    const start: Layout = { ...layout(), frame: { x: 20, y: 100, width: 900, height: 506.25 } };
    const total = marginsOf(start).left + marginsOf(start).right;
    const { layout: next, guides } = moveFrame(start, 27, 0, LIMITS, 8);
    // The room is 100 wide; the middle is 50; 20 + 27 = 47 is within 8 of it.
    expect(next.frame.x).toBe(50);
    expect(guides.x?.kind).toBe("centre");
    expect(next.sheet).toEqual(start.sheet);
    expect(marginsOf(next).left + marginsOf(next).right).toBeCloseTo(total, 9);
  });

  it("is free outside the threshold and bounded by the sheet", () => {
    const start = layout();
    expect(moveFrame(start, 20, 0, { ...LIMITS }, 3).layout.frame.x).toBe(70);
    const far = moveFrame(start, 5000, 5000, LIMITS, 0).layout.frame;
    expect(far.x).toBe(100);
    expect(far.y).toBe(1400 - 506.25);
    expect(moveFrame(start, -5000, -5000, LIMITS, 0).layout.frame).toMatchObject({ x: 0, y: 0 });
  });

  it("stays off what is written beside it", () => {
    const start = layout();
    const floor = { ...NONE, left: 40 };
    expect(moveFrame(start, -500, 0, { ...LIMITS, floor }, 0).layout.frame.x).toBe(40);
  });

  it("pulls a PDF's top onto a rule", () => {
    const start = layout();
    const lines = { pitchY: 40, rides: false, offsetX: 0, offsetY: 0 };
    const r = snapFrameMove(start, 50, 83, { ...LIMITS, lines }, 6);
    expect(r.y).toBe(80);
    expect(r.guides.y?.kind).toBe("lines");
    // Paper rides with the frame: no pull.
    const paper = snapFrameMove(start, 50, 83, { ...LIMITS, lines: { ...lines, rides: true } }, 6);
    expect(paper.y).toBe(83);
  });
});

describe("resizeFrame", () => {
  it("keeps the aspect and the corner opposite the one pulled", () => {
    const start = layout();
    const { layout: next } = resizeFrame(start, "se", { x: 650, y: 400 }, LIMITS, 0);
    expect(next.frame.x).toBe(50);
    expect(next.frame.y).toBe(0);
    expect(next.frame.width / next.frame.height).toBeCloseTo(900 / 506.25, 6);
    expect(next.frame.width).toBeGreaterThanOrEqual(250);
    // A north-west pull keeps the south-east corner.
    const nw = resizeFrame(start, "nw", { x: 400, y: 200 }, LIMITS, 0).layout.frame;
    expect(nw.x + nw.width).toBeCloseTo(950, 6);
    expect(nw.y + nw.height).toBeCloseTo(506.25, 6);
  });

  it("is at least a quarter of the sheet's width and never past the sheet", () => {
    const start = layout();
    const small = resizeFrame(start, "se", { x: 51, y: 1 }, LIMITS, 0).layout.frame;
    expect(small.width).toBe(250);
    const big = resizeFrame(start, "se", { x: 9000, y: 9000 }, LIMITS, 0).layout.frame;
    expect(big.x + big.width).toBeLessThanOrEqual(1000);
    expect(big.width).toBeLessThanOrEqual(950);
  });

  it("pulls to the full width and to equal margins", () => {
    const start = layout();
    // Pulling the east side: full width is 1000, but the anchor is at 50: the width is limited to 950.
    const eq = snapFrameResize(start, "se", 897, LIMITS, 8);
    // Equal margins with the left at 50: width 900.
    expect(eq.width).toBe(900);
    expect(eq.guide?.kind).toBe("equal");
    const free = snapFrameResize(start, "se", 700, LIMITS, 8);
    expect(free.width).toBe(700);
    expect(free.guide).toBeUndefined();
  });

  it("pulls the foot onto a rule on a PDF", () => {
    const start = layout();
    const lines = { pitchY: 40, rides: false, offsetX: 0, offsetY: 0 };
    // foot = width / aspect: a width of 706 gives 397; the rule at 400 is 3 away (5 in width).
    const r = snapFrameResize(start, "se", 706, { ...LIMITS, lines }, 8);
    expect(r.guide?.kind).toBe("lines");
    expect(r.width / (900 / 506.25)).toBeCloseTo(400, 6);
  });

  it("stays within what the text on it allows", () => {
    const start = layout();
    const scale = { min: 0.8, max: 1.0 };
    const small = resizeFrame(start, "se", { x: 51, y: 1 }, { ...LIMITS, scale }, 0).layout.frame;
    expect(small.width).toBeCloseTo(720, 6);
  });

  it("does nothing to a paper page", () => {
    const start = layout();
    expect(
      resizeFrame(start, "se", { x: 300, y: 300 }, { ...LIMITS, resizable: false }, 8).layout,
    ).toBe(start);
  });
});

describe("centring and nudging", () => {
  it("centres the frame on the room both ways, within the floors", () => {
    const start: Layout = { ...layout(), frame: { x: 0, y: 0, width: 900, height: 506.25 } };
    const c = centreFrame(start, LIMITS);
    expect(c.frame.x).toBe(50);
    expect(c.frame.y).toBeCloseTo((1400 - 506.25) / 2, 6);
    expect(centreFrame(start, LIMITS, { x: true, y: false }).frame.y).toBe(0);
  });
  it("a key moves it a step, bounded", () => {
    const start = layout();
    expect(nudgeFrame(start, 1, 0, LIMITS).frame.x).toBe(60);
    expect(nudgeFrame(start, -9, 0, LIMITS).frame.x).toBe(0);
    expect(nudgeFrame(start, 0, -1, LIMITS).frame.y).toBe(0);
  });
});

describe("the preview", () => {
  it("fits the sheet and maps points both ways", () => {
    const view = fitView({ width: 1000, height: 1400 }, { width: 400, height: 500 }, 30);
    expect(view.k).toBeCloseTo(440 / 1400, 6);
    const there = toCss(view, { x: 123, y: 456 });
    const back = toPage(view, there);
    expect(back.x).toBeCloseTo(123, 6);
    expect(back.y).toBeCloseTo(456, 6);
  });

  it("finds what a finger is on: an edge pill, a sheet corner, a frame corner, the frame", () => {
    const l = layout();
    const view = { k: 0.3, ox: 40, oy: 40 };
    const mid = toCss(view, { x: 1000, y: 700 });
    expect(hitTest(l, view, mid, true)).toEqual({ kind: "edge", edges: ["right"] });
    const corner = toCss(view, { x: 0, y: 1400 });
    expect(hitTest(l, view, corner, true)).toEqual({ kind: "corner", edges: ["left", "bottom"] });
    const handle = toCss(view, { x: 950, y: 506.25 });
    expect(hitTest(l, view, handle, true)).toEqual({ kind: "handle", handle: "se" });
    // A paper page has no frame handles: that point is on the frame.
    expect(hitTest(l, view, handle, false)).toEqual({ kind: "frame" });
    expect(hitTest(l, view, toCss(view, { x: 400, y: 250 }), true)).toEqual({ kind: "frame" });
    expect(hitTest(l, view, { x: 0, y: 0 }, true)).toBeNull();
  });

  it("gives a sheet point the tie against a frame corner on it", () => {
    const l: Layout = {
      sheet: { width: 1000, height: 1400 },
      frame: { x: 0, y: 0, width: 1000, height: 562.5 },
    };
    const view = { k: 0.3, ox: 40, oy: 40 };
    expect(hitTest(l, view, toCss(view, { x: 0, y: 0 }), true)).toEqual({
      kind: "corner",
      edges: ["left", "top"],
    });
  });
});
