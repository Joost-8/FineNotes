import { describe, expect, it } from "vitest";
import {
  arrangeView,
  cssToPage,
  guideSegments,
  handleAt,
  moveArrangement,
  nudgeArrangement,
  onPage,
  previewSize,
  resetPosition,
  resizeArrangement,
  scaleArrangement,
  spread,
  corner,
} from "../../src/model/arrange-preview";
import {
  DEFAULT_ARRANGEMENT,
  arrangedMargin,
  withRoom,
  type PageArrangement,
} from "../../src/model/page-arrange";
import { sizeGeometry } from "../../src/model/templates";
import type { Backdrop } from "../../src/model/document";

const SLIDE = { width: 1280, height: 720 };
const A: PageArrangement = { ...DEFAULT_ARRANGEMENT, widthPercent: 60, alignX: 0.5, alignY: 0 };

describe("the arrange preview's geometry", () => {
  it("places the page where the margins that will be made put it", () => {
    const view = arrangeView(SLIDE, A);
    const m = arrangedMargin(SLIDE, A);
    expect(view.rect.x).toBeCloseTo(m.left * view.k, 6);
    expect(view.rect.y).toBe(0);
    expect(view.rect.width).toBeCloseTo((60 / 100) * view.paper.width, 6);
    expect(view.paper).toEqual({ ...sizeGeometry("standard", false) });
  });

  it("moves the page by a drag and keeps it on the sheet", () => {
    const start = arrangeView(SLIDE, A);
    const moved = moveArrangement(SLIDE, A, 40, 100);
    const after = arrangeView(SLIDE, moved);
    expect(after.rect.x).toBeCloseTo(start.rect.x + 40, 0);
    expect(after.rect.y).toBeCloseTo(100, 0);
    const far = arrangeView(SLIDE, moveArrangement(SLIDE, A, 99999, 99999));
    expect(far.rect.x + far.rect.width).toBeLessThanOrEqual(far.paper.width + 1);
    expect(far.rect.y + far.rect.height).toBeLessThanOrEqual(far.paper.height + 1);
    const back = arrangeView(SLIDE, moveArrangement(SLIDE, A, -99999, -99999));
    expect(back.rect.x).toBeGreaterThanOrEqual(0);
    expect(back.rect.y).toBeGreaterThanOrEqual(0);
  });

  it("finds the corner under a finger, the nearest within the radius", () => {
    const { rect } = arrangeView(SLIDE, A);
    expect(handleAt(rect, { x: rect.x + 3, y: rect.y + 2 }, 20)).toBe("nw");
    const se = corner(rect, "se");
    expect(handleAt(rect, { x: se.x - 4, y: se.y + 4 }, 20)).toBe("se");
    expect(
      handleAt(rect, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, 20),
    ).toBeNull();
  });

  it("takes a small page's hit area up to a finger's size", () => {
    const rect = { x: 100, y: 100, width: 20, height: 10 };
    expect(onPage(rect, { x: 90, y: 95 }, 44)).toBe(true);
    expect(onPage(rect, { x: 60, y: 95 }, 44)).toBe(false);
    expect(onPage(rect, { x: 110, y: 400 }, 44)).toBe(false);
  });

  it("pulls a corner: the opposite corner stays, the width follows", () => {
    const view = arrangeView(SLIDE, A);
    const se = corner(view.rect, "se");
    const next = resizeArrangement(SLIDE, A, "se", { x: se.x + 80, y: se.y + 80 * (720 / 1280) });
    const grown = arrangeView(SLIDE, next);
    expect(next.widthPercent).toBeGreaterThan(A.widthPercent);
    expect(grown.rect.x).toBeCloseTo(view.rect.x, -1);
    expect(grown.rect.y).toBeCloseTo(view.rect.y, -1);
    // From the other side, the bottom right stays instead.
    const nw = corner(view.rect, "nw");
    const smaller = resizeArrangement(SLIDE, A, "nw", {
      x: nw.x + 60,
      y: nw.y + 60 * (720 / 1280),
    });
    const shrunk = arrangeView(SLIDE, smaller);
    expect(smaller.widthPercent).toBeLessThan(A.widthPercent);
    expect(shrunk.rect.x + shrunk.rect.width).toBeCloseTo(view.rect.x + view.rect.width, -1);
  });

  it("keeps the width between 25 and 100 per cent", () => {
    const tiny = resizeArrangement(SLIDE, A, "se", { x: 0, y: 0 });
    expect(tiny.widthPercent).toBe(25);
    const huge = resizeArrangement(SLIDE, A, "se", { x: 1e6, y: 1e6 });
    expect(huge.widthPercent).toBeLessThanOrEqual(100);
  });

  it("scales by a pinch about its centre", () => {
    const view = arrangeView(SLIDE, A);
    const centre = { x: view.rect.x + view.rect.width / 2, y: view.rect.y + view.rect.height / 2 };
    const next = scaleArrangement(SLIDE, A, 0.5, centre);
    const after = arrangeView(SLIDE, next);
    expect(after.rect.width).toBeCloseTo(view.rect.width / 2, -1);
    expect(after.rect.x + after.rect.width / 2).toBeCloseTo(centre.x, -1);
    expect(scaleArrangement(SLIDE, A, Number.NaN, centre).widthPercent).toBe(A.widthPercent);
  });

  it("nudges by a step and ignores an axis with no room", () => {
    expect(nudgeArrangement(SLIDE, A, 1, 0).alignX).toBeCloseTo(0.52, 6);
    expect(nudgeArrangement(SLIDE, A, 0, -1).alignY).toBe(0);
    const full = { ...A, widthPercent: 100 };
    expect(nudgeArrangement(SLIDE, full, 1, 0).alignX).toBe(full.alignX);
  });

  it("resets the place and keeps the size and paper", () => {
    const moved = { ...A, size: "a5", landscape: true, alignX: 0.9, alignY: 0.7 };
    expect(resetPosition(moved)).toEqual({ ...moved, alignX: 0.5, alignY: 0 });
  });

  it("sizes the preview to its room, width first, then height", () => {
    const paper = { width: 1000, height: 1400 };
    expect(previewSize(paper, 400, 1000)).toEqual({ width: 400, height: 560 });
    expect(previewSize(paper, 400, 280)).toEqual({ width: 200, height: 280 });
  });

  it("converts CSS px to page px through the preview's scale", () => {
    const view = arrangeView(SLIDE, A);
    const page = cssToPage(8, 400, view);
    expect(page).toBeCloseTo(8 / ((400 / view.paper.width) * view.k), 9);
  });

  it("measures a pinch", () => {
    expect(spread({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it("draws a guide along the page's edge or middle", () => {
    const view = arrangeView(SLIDE, A);
    const [x, y] = guideSegments(view, { x: "centre", y: "start" });
    expect(x.dashed).toBe(true);
    expect(x.x1).toBeCloseTo(view.rect.x + view.rect.width / 2, 6);
    expect(y.dashed).toBe(false);
    expect(y.y1).toBe(view.rect.y);
    expect(guideSegments(view, {})).toEqual([]);
  });
});

describe("a room, from a preset or an arrangement", () => {
  const backdrop: Backdrop = { kind: "pdf", path: "S.pdf", page: 0 };

  it("keeps the presets as they were", () => {
    const shaped = withRoom(SLIDE, backdrop, "below");
    expect(shaped.backdrop.frame).toEqual({ x: 0, y: 0, ...SLIDE });
    expect(withRoom(SLIDE, backdrop, "none")).toEqual({ geometry: SLIDE, backdrop });
  });

  it("puts a page on the sheet an arrangement describes", () => {
    const shaped = withRoom(SLIDE, backdrop, { arrangement: A, paper: "dotted" });
    const m = arrangedMargin(SLIDE, A);
    expect(shaped.backdrop.frame).toEqual({ x: m.left, y: m.top, ...SLIDE });
    expect(shaped.backdrop.marginPaper).toBe("dotted");
    expect(shaped.geometry.width).toBe(m.left + SLIDE.width + m.right);
  });
});
