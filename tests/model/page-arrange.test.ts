import { describe, expect, it } from "vitest";
import { emptyDocument, pdfFrameOf, type Backdrop, type Page } from "../../src/model/document";
import {
  ARRANGE_SHARE_MIN,
  arrangeFloor,
  arrangementFrom,
  arrangementOf,
  arrangePage,
  bandsOf,
  clampArrangement,
  defaultArrangement,
  openingArrangement,
  placeFrame,
  slideScaleRange,
  withArrangement,
  withRoom,
} from "../../src/model/page-arrange";

const A4 = { width: 1024, height: 1448 };
const SLIDE = { width: 1280, height: 720 };
const PDF: Backdrop = { kind: "pdf", path: "Slides.pdf", page: 0 };

function pageOf(backdrop: Backdrop, width: number, height: number): Page {
  const page = emptyDocument().pages[0];
  page.geometry = { width, height };
  page.backdrop = backdrop;
  page.strokes = [];
  page.images = [];
  page.textBoxes = [];
  return page;
}

describe("defaultArrangement", () => {
  it("is A4 portrait with the frame at 94 % of its width, top-centre", () => {
    expect(defaultArrangement()).toEqual({ sheet: A4, frameShare: 0.94, alignX: 0.5, alignY: 0 });
  });
  it("takes the notebook's page size without margins", () => {
    expect(defaultArrangement({ width: 800, height: 600 }).sheet).toEqual({
      width: 800,
      height: 600,
    });
  });
});

describe("clampArrangement", () => {
  it("makes bad input valid", () => {
    const a = clampArrangement({
      sheet: { width: Number.NaN, height: -4 },
      frameShare: 7,
      alignX: -1,
      alignY: 9,
    });
    expect(a.sheet.width).toBe(A4.width);
    expect(a.sheet.height).toBeGreaterThan(0);
    expect(a.frameShare).toBe(1);
    expect(a.alignX).toBe(0);
    expect(a.alignY).toBe(1);
    expect(clampArrangement({ frameShare: 0.01 }).frameShare).toBe(ARRANGE_SHARE_MIN);
  });
});

describe("placeFrame", () => {
  it("draws a PDF page into a frame at its share of the sheet's width, top-centre", () => {
    const p = placeFrame(SLIDE, defaultArrangement(), { resizable: true });
    expect(p.sheet).toEqual(A4);
    expect(p.frame.width).toBeCloseTo(0.94 * 1024, 1);
    // The aspect is kept.
    expect(p.frame.width / p.frame.height).toBeCloseTo(SLIDE.width / SLIDE.height, 2);
    expect(p.frame.y).toBe(0);
    expect(p.frame.x).toBe(Math.round((1024 - p.frame.width) / 2));
    expect(p.scale).toBeCloseTo(p.frame.width / SLIDE.width, 4);
  });

  it("fits by height where the page is taller than the sheet allows", () => {
    const p = placeFrame({ width: 1000, height: 2000 }, defaultArrangement(), { resizable: true });
    expect(p.frame.height).toBeLessThanOrEqual(A4.height);
    expect(p.frame.width).toBeLessThanOrEqual(A4.width);
    expect(p.frame.height).toBeCloseTo(A4.height, 0);
  });

  it("never resizes a paper page's frame", () => {
    const p = placeFrame({ width: 800, height: 1100 }, defaultArrangement(), { resizable: false });
    expect(p.scale).toBe(1);
    expect(p.frame).toMatchObject({ width: 800, height: 1100 });
  });

  it("grows the sheet rather than cut what is written in a margin", () => {
    const p = placeFrame(
      { width: 800, height: 600 },
      { sheet: { width: 820, height: 620 }, frameShare: 1, alignX: 0, alignY: 0 },
      { resizable: false, floor: { left: 30, right: 40, top: 0, bottom: 50 } },
    );
    expect(p.sheet.width).toBe(870);
    expect(p.sheet.height).toBe(650);
    expect(p.frame.x).toBe(30);
    expect(p.sheet.width - p.frame.x - p.frame.width).toBeGreaterThanOrEqual(40);
  });

  it("keeps the scale within what the text on the slide allows", () => {
    const p = placeFrame(SLIDE, defaultArrangement(), {
      resizable: true,
      range: { min: 0.9, max: 1.1 },
    });
    expect(p.scale).toBe(0.9);
  });

  it("never gives a negative margin", () => {
    for (const share of [0.25, 0.5, 1]) {
      for (const align of [0, 0.3, 1]) {
        const p = placeFrame(
          SLIDE,
          { ...defaultArrangement(), frameShare: share, alignX: align, alignY: align },
          { resizable: true },
        );
        expect(p.frame.x).toBeGreaterThanOrEqual(0);
        expect(p.frame.y).toBeGreaterThanOrEqual(0);
        expect(p.sheet.width - p.frame.x - p.frame.width).toBeGreaterThanOrEqual(0);
        expect(p.sheet.height - p.frame.y - p.frame.height).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe("arrangePage: a deck", () => {
  it("gives every page the same sheet and the same share of its width, each its own aspect", () => {
    const wide = pageOf(PDF, 1280, 720);
    const tall = pageOf({ ...PDF, page: 1 }, 900, 1200);
    const a = defaultArrangement();
    const one = arrangePage(wide, a);
    const two = arrangePage(tall, a);
    expect(one.geometry.width).toBe(two.geometry.width);
    expect(one.geometry.height).toBe(two.geometry.height);
    expect(one.frame.width / one.geometry.width).toBeCloseTo(0.94, 2);
    expect(two.frame.width / two.geometry.width).toBeCloseTo(0.94, 1);
    expect(one.frame.width / one.frame.height).toBeCloseTo(1280 / 720, 2);
    expect(two.frame.width / two.frame.height).toBeCloseTo(900 / 1200, 2);
    expect(one.frame.x).toBeGreaterThanOrEqual(0);
  });

  it("applies only the margins and position to a paper page", () => {
    const paper = pageOf({ kind: "ruled-wide" }, 1000, 1400);
    const plan = arrangePage(paper, {
      sheet: { width: 1300, height: 1400 },
      frameShare: 0.3,
      alignX: 1,
      alignY: 0,
    });
    expect(plan.scale).toBe(1);
    expect(plan.frame).toMatchObject({ x: 300, y: 0, width: 1000, height: 1400 });
    expect(plan.geometry).toMatchObject({ width: 1300, height: 1400 });
  });
});

describe("arrangementOf", () => {
  it("reads the sheet, share and place back from a page", () => {
    const page = pageOf({ ...PDF, frame: { x: 40, y: 10, width: 800, height: 450 } }, 1000, 900);
    const a = arrangementOf(page);
    expect(a.sheet).toEqual({ width: 1000, height: 900 });
    expect(a.frameShare).toBeCloseTo(0.8, 5);
    expect(a.alignX).toBeCloseTo(40 / 200, 5);
    expect(a.alignY).toBeCloseTo(10 / 450, 5);
    // Placing it again changes nothing.
    const again = arrangePage(page, a);
    expect(again.frame).toMatchObject({ x: 40, y: 10, width: 800, height: 450 });
    expect(again.geometry).toMatchObject({ width: 1000, height: 900 });
  });

  it("is valid for a page that was never arranged: the frame fills the sheet", () => {
    const a = arrangementOf(pageOf(PDF, 1280, 720));
    expect(a.frameShare).toBe(1);
    expect(
      arrangementFrom({ width: 100, height: 100 }, { x: 0, y: 0, width: 100, height: 100 }),
    ).toMatchObject({ alignX: 0.5, alignY: 0 });
  });
});

describe("withArrangement and withRoom", () => {
  it("places a new PDF page's frame on the sheet and marks the sheet", () => {
    const placed = withArrangement(SLIDE, PDF, defaultArrangement(), "lined");
    expect(placed.geometry).toMatchObject(A4);
    expect(placed.backdrop.frame?.width).toBeCloseTo(0.94 * 1024, 1);
    expect(placed.backdrop).toMatchObject({ sheet: true, marginPaper: "lined" });
  });

  it("keeps a paper page its own size and does not mark it", () => {
    const placed = withArrangement(
      { width: 700, height: 900 },
      { kind: "squared" },
      { sheet: { width: 900, height: 900 }, frameShare: 1, alignX: 1, alignY: 0 },
      "grid",
    );
    expect(placed.backdrop).not.toHaveProperty("sheet");
    expect((placed.backdrop as Backdrop).frame).toEqual({ x: 200, y: 0, width: 700, height: 900 });
  });

  it("gives a preset room the paper it is asked for", () => {
    const placed = withRoom({ width: 1000, height: 700 }, PDF, "below", "dotted");
    expect(placed.backdrop.marginPaper).toBe("dotted");
    expect(withRoom({ width: 1000, height: 700 }, PDF, "below").backdrop.marginPaper).toBe("lined");
    expect(
      withRoom({ width: 1000, height: 700 }, PDF, "below", "plain").backdrop,
    ).not.toHaveProperty("marginPaper");
  });
});

describe("what is written on a page, by where it lies", () => {
  it("tells the slide from each side of the frame", () => {
    const frame = { x: 100, y: 0, width: 1000, height: 1400 };
    expect(bandsOf(frame, [500, 500])).toEqual({ x: "within", y: "within" });
    expect(bandsOf(frame, [50, 500])).toEqual({ x: "before", y: "within" });
    expect(bandsOf(frame, [1200, 1500])).toEqual({ x: "after", y: "after" });
  });

  it("floors each margin by what lies beyond the frame on its side", () => {
    const page = pageOf(
      { ...PDF, frame: { x: 100, y: 100, width: 1000, height: 1400 } },
      1400,
      1700,
    );
    page.strokes.push(
      { id: "l", color: "#000", size: 4, tool: "pen", pts: [30, 400, 0.5] },
      { id: "r", color: "#000", size: 4, tool: "pen", pts: [1200, 400, 0.5] },
      { id: "b", color: "#000", size: 4, tool: "pen", pts: [500, 1600, 0.5] },
      { id: "s", color: "#000", size: 4, tool: "pen", pts: [600, 600, 0.5] },
    );
    const floor = arrangeFloor(page);
    // Left: the ink's right extent from the sheet's edge; right: how far past the frame.
    expect(floor.left).toBe(32);
    expect(floor.right).toBe(Math.ceil(1202 - 1100));
    expect(floor.bottom).toBe(Math.ceil(1602 - 1500));
    expect(floor.top).toBe(0);
    expect(pdfFrameOf(page.backdrop, page.geometry).x).toBe(100);
  });

  it("limits the scale by the text boxes on the slide only", () => {
    const page = pageOf({ ...PDF, frame: { x: 0, y: 0, width: 1000, height: 1000 } }, 1500, 1000);
    expect(slideScaleRange(page)).toBeNull();
    page.textBoxes.push({
      id: "t",
      x: 100,
      y: 100,
      w: 200,
      h: 50,
      text: "a",
      fontSize: 24,
    } as never);
    expect(slideScaleRange(page)?.min).toBeCloseTo(12 / 24, 5);
    page.textBoxes[0].x = 1200;
    expect(slideScaleRange(page)).toBeNull();
  });
});

describe("openingArrangement", () => {
  it("a PDF page with no room yet opens on an A4-shaped sheet round it, PDF at the top", () => {
    const page = pageOf(PDF, SLIDE.width, SLIDE.height);
    const opening = openingArrangement(page);
    expect(opening.sheet.width).toBe(SLIDE.width);
    expect(opening.sheet.height).toBeCloseTo((SLIDE.width * A4.height) / A4.width, 6);
    expect(opening).toMatchObject({ frameShare: 0.94, alignX: 0.5, alignY: 0 });
    const placed = arrangePage(page, opening);
    expect(placed.geometry.height).toBeGreaterThan(placed.frame.y + placed.frame.height);
  });
  it("a page already arranged opens as it is", () => {
    const page = pageOf({ ...PDF, frame: { x: 40, y: 0, width: 900, height: 506 } }, 1024, 1448);
    expect(openingArrangement(page)).toEqual(arrangementOf(page));
  });
  it("a paper page opens as it is", () => {
    const page = pageOf({ kind: "lined" }, A4.width, A4.height);
    expect(openingArrangement(page)).toEqual(arrangementOf(page));
  });
});
