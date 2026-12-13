import { describe, expect, it } from "vitest";
import {
  type Box,
  MAX_PREVIEW_WIDTH,
  PREVIEW_OFF,
  intersectBox,
  pagesOnScreen,
  previewRegions,
  previewWidth,
  samePreviewState,
  strokeClearRect,
  subtractBox,
} from "../../src/input/fast-ink";

const box = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
});

/** The area of some boxes, which must not overlap. */
const area = (boxes: Box[]): number =>
  boxes.reduce((sum, b) => sum + (b.right - b.left) * (b.bottom - b.top), 0);

describe("intersectBox", () => {
  it("is the overlap", () => {
    expect(intersectBox(box(0, 0, 10, 10), box(5, 2, 20, 8))).toEqual(box(5, 2, 10, 8));
  });

  it("is null for boxes that only touch, or are apart", () => {
    expect(intersectBox(box(0, 0, 10, 10), box(10, 0, 20, 10))).toBeNull();
    expect(intersectBox(box(0, 0, 10, 10), box(30, 30, 40, 40))).toBeNull();
  });
});

describe("subtractBox", () => {
  it("leaves a box the hole misses", () => {
    expect(subtractBox(box(0, 0, 10, 10), box(20, 20, 30, 30))).toEqual([box(0, 0, 10, 10)]);
  });

  it("leaves nothing of a box the hole covers", () => {
    expect(subtractBox(box(2, 2, 8, 8), box(0, 0, 10, 10))).toEqual([]);
  });

  it("leaves four pieces round a hole in the middle, which add up to the rest", () => {
    const pieces = subtractBox(box(0, 0, 100, 100), box(40, 30, 60, 50));
    expect(pieces).toHaveLength(4);
    expect(area(pieces)).toBe(100 * 100 - 20 * 20);
    for (const p of pieces) expect(intersectBox(p, box(40, 30, 60, 50))).toBeNull();
  });

  it("cuts a band off where the hole runs across one side", () => {
    // A toolbar floating across the top of the page.
    expect(subtractBox(box(0, 0, 100, 100), box(-10, -10, 110, 20))).toEqual([
      box(0, 20, 100, 100),
    ]);
  });
});

describe("previewRegions", () => {
  const pane = box(0, 100, 720, 960);

  it("is each page's part in the pane, in screen px", () => {
    const pages = [box(60, 50, 660, 900), box(60, 920, 660, 1770)];
    expect(previewRegions(pages, pane, [], 2)).toEqual([
      [120, 200, 1320, 1800],
      [120, 1840, 1320, 1920],
    ]);
  });

  it("leaves out pages off the pane", () => {
    expect(previewRegions([box(0, 1000, 720, 1800)], pane, [], 2)).toEqual([]);
  });

  it("leaves out what is layered over the pages", () => {
    const regions = previewRegions([box(0, 100, 720, 960)], pane, [box(500, 120, 700, 400)], 1);
    const covered = (x: number, y: number) =>
      regions.some(([l, t, r, b]) => x >= l && x < r && y >= t && y < b);
    expect(covered(600, 200)).toBe(false);
    expect(covered(100, 200)).toBe(true);
    expect(covered(600, 500)).toBe(true);
  });

  it("rounds inwards, so the preview stays on the page", () => {
    expect(previewRegions([box(10.25, 20.75, 100.5, 200.5)], box(0, 0, 999, 999), [], 2)).toEqual([
      [21, 42, 201, 401],
    ]);
  });

  it("is nothing for a pixel ratio that makes no sense", () => {
    expect(previewRegions([pane], pane, [], 0)).toEqual([]);
    expect(previewRegions([pane], pane, [], Number.NaN)).toEqual([]);
  });
});

describe("pagesOnScreen", () => {
  it("places each page at its zoom, centred and scrolled, in the pane", () => {
    const boxes = [
      { x: 0, y: 0, width: 600, height: 800 },
      { x: 0, y: 820, width: 600, height: 800 },
    ];
    // The pane's top at 174, the page centred 60 px in, scrolled 500 layout px down, at half size.
    expect(pagesOnScreen(boxes, box(0, 174, 720, 960), 60, 500, 0.5)).toEqual([
      box(60, -76, 360, 324),
      box(60, 334, 360, 734),
    ]);
  });
});

describe("previewWidth", () => {
  it("is the pen's width on screen", () => {
    expect(previewWidth(3, 0.7, 2)).toBe(4.2);
  });

  it("is at least a pixel and at most a marker's", () => {
    expect(previewWidth(0.1, 0.5, 2)).toBe(1);
    expect(previewWidth(100, 4, 2)).toBe(MAX_PREVIEW_WIDTH);
    expect(previewWidth(3, Number.POSITIVE_INFINITY, 2)).toBe(1);
  });
});

describe("strokeClearRect", () => {
  it("is the stroke's bounds in screen px, with room for the line, rounded outwards", () => {
    expect(strokeClearRect(box(100, 200, 150.2, 260), 4, 2)).toEqual([194, 394, 307, 526]);
  });
});

describe("samePreviewState", () => {
  const on = { regions: [[0, 0, 10, 10] as const], color: "#000000", width: 3 };

  it("tells a change of region, colour or width", () => {
    expect(samePreviewState(on, { ...on, regions: [[0, 0, 10, 10]] })).toBe(true);
    expect(samePreviewState(on, { ...on, regions: [[0, 0, 10, 11]] })).toBe(false);
    expect(samePreviewState(on, { ...on, color: "#1971c2" })).toBe(false);
    expect(samePreviewState(on, { ...on, width: 4 })).toBe(false);
  });

  it("counts any two offs the same, whatever the pen", () => {
    expect(samePreviewState(PREVIEW_OFF, { regions: [], color: "#ffffff", width: 9 })).toBe(true);
    expect(samePreviewState(PREVIEW_OFF, on)).toBe(false);
  });
});
