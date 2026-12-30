/**
 * `src/canvas/page-pairs.ts` — pages in rows of two (discussion #635): where
 * they lie, which one is being read, and how far a step or a jump goes.
 */

import { describe, expect, it } from "vitest";
import { crossPageDelta, dropPageAt } from "../../src/canvas/lasso";
import { type DocumentLayout, layoutPages } from "../../src/canvas/page-layout";
import {
  PAIR_GAP,
  PAIR_MIN_WIDTH,
  PairRoom,
  currentPageInPairs,
  dragZoomBoxInPairs,
  pairJumpFrom,
  pairRowOf,
  pairScrollX,
  pairStep,
  pairsFitPane,
} from "../../src/canvas/page-pairs";
import { pagesUnderLoop } from "../../src/canvas/spread-selection";
import { type Page, blankPage } from "../../src/model/document";
import type { Pairing } from "../../src/model/two-pages";

function sheet(id: string, width = 400, height = 600): Page {
  const page = blankPage(id);
  page.geometry = { ...page.geometry, width, height };
  return page;
}

const sheets = (count: number): Page[] =>
  Array.from({ length: count }, (_, i) => sheet(`p${i + 1}`));

const lay = (pages: Page[], pairs: Pairing = "paired"): DocumentLayout =>
  layoutPages(pages, { direction: "vertical", pairs });

/** The pages of every row, by index, top to bottom. */
function rows(layout: DocumentLayout): number[][] {
  const byY = new Map<number, number[]>();
  for (const box of layout.boxes) byY.set(box.y, [...(byY.get(box.y) ?? []), box.index]);
  return [...byY.entries()].sort((a, b) => a[0] - b[0]).map(([, row]) => row);
}

describe("pairsFitPane", () => {
  it("wants a pane wide enough, and wider than tall", () => {
    expect(pairsFitPane(1180, 820, false)).toBe(true);
    expect(pairsFitPane(820, 1180, false)).toBe(false);
    expect(pairsFitPane(PAIR_MIN_WIDTH - 1, 400, true)).toBe(false);
    expect(pairsFitPane(PAIR_MIN_WIDTH, 400, false)).toBe(true);
  });

  it("does not flip a squarish pane for a toolbar row", () => {
    expect(pairsFitPane(800, 840, false)).toBe(false);
    expect(pairsFitPane(800, 840, true)).toBe(true);
    expect(pairsFitPane(800, 900, true)).toBe(false);
  });
});

describe("PairRoom", () => {
  it("keeps its answer while something is typed in, and measures afresh after", () => {
    const room = new PairRoom();
    expect(room.measure(820, 1180, false, false)).toBe(false);
    expect(room.measure(820, 600, true, false)).toBe(false);
    // The keyboard goes and the pane keeps its size: it is measured again.
    expect(room.measure(820, 600, false, false)).toBe(true);
    expect(room.measure(820, 1180, false, false)).toBe(false);
  });

  it("follows another width even while typing", () => {
    const room = new PairRoom();
    expect(room.measure(1180, 820, false, false)).toBe(true);
    expect(room.measure(820, 1180, true, false)).toBe(false);
  });

  it("does not flip a nearly square pane for a toolbar row, or for a layout after it", () => {
    const room = new PairRoom();
    expect(room.measure(916, 940, false, false)).toBe(false);
    expect(room.measure(916, 896, false, true)).toBe(false);
    expect(room.measure(916, 896, false, false)).toBe(false);
    expect(room.measure(916, 700, false, false)).toBe(true);
  });
});

describe("the layout", () => {
  it("puts pages in rows of two that meet at the spine", () => {
    const layout = lay(sheets(4));
    expect(rows(layout)).toEqual([
      [0, 1],
      [2, 3],
    ]);
    const [a, b, c] = layout.boxes;
    expect(b.x - (a.x + a.width)).toBe(PAIR_GAP);
    expect(c.x).toBe(a.x);
    expect(c.y).toBeGreaterThan(a.y + a.height);
    // The spine is the layout's middle, and the whole row is what fits the pane.
    expect(a.x + a.width + PAIR_GAP / 2).toBe(layout.width / 2);
    expect(layout.fitWidth).toBe(layout.width);
    expect(layout.pairs).toBe("paired");
  });

  it("leaves a first page alone on the right and an odd last page on the left", () => {
    const layout = lay(sheets(4), "alone");
    expect(rows(layout)).toEqual([[0], [1, 2], [3]]);
    expect(layout.boxes[0].x).toBe(layout.boxes[2].x);
    expect(layout.boxes[3].x).toBe(layout.boxes[1].x);
    expect(rows(lay(sheets(3)))).toEqual([[0, 1], [2]]);
  });

  it("starts the next row below the taller page, tops aligned, both at the spine", () => {
    const layout = lay([sheet("a", 400, 600), sheet("b", 800, 450), sheet("c"), sheet("d")]);
    const [a, b, c] = layout.boxes;
    expect(a.y).toBe(b.y);
    expect(b.x - (a.x + a.width)).toBe(PAIR_GAP);
    expect(c.y).toBeGreaterThan(a.y + 600);
    expect(b.x + b.width).toBeLessThanOrEqual(layout.width);
    expect(a.x).toBeGreaterThan(0);
  });

  it("overlaps no two pages, whatever the sizes", () => {
    const sizes = [300, 900, 450, 700, 500, 1200, 320];
    for (const pairing of ["paired", "alone"] as const) {
      const { boxes, width, height } = lay(
        sizes.map((size, i) => sheet(`p${i}`, size, sizes[(i * 3) % sizes.length])),
        pairing,
      );
      for (const a of boxes) {
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.x + a.width).toBeLessThanOrEqual(width);
        expect(a.y + a.height).toBeLessThanOrEqual(height);
        for (const b of boxes) {
          if (a === b) continue;
          const apart =
            a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y;
          expect(apart).toBe(true);
        }
      }
    }
  });

  it("is the old column without a pairing, for joined pages, one page and a row", () => {
    const column = layoutPages(sheets(3), { direction: "vertical" });
    expect(layoutPages(sheets(3), { direction: "vertical", pairs: null })).toEqual(column);
    expect("pairs" in column).toBe(false);
    for (const [pages, options] of [
      [sheets(3), { direction: "vertical", joined: true }],
      [sheets(1), { direction: "vertical" }],
      [sheets(3), { direction: "horizontal" }],
    ] as const) {
      expect(layoutPages(pages, { ...options, pairs: "paired" })).toEqual(
        layoutPages(pages, options),
      );
    }
  });
});

describe("the page being read", () => {
  const layout = lay(sheets(4));
  const [a, b, c] = layout.boxes;
  const whole = { left: 0, right: layout.width, top: 0, bottom: 500 };

  it("is the left one, or the one last touched, with both in view", () => {
    expect(currentPageInPairs(layout, whole, null)).toBe(0);
    expect(currentPageInPairs(layout, whole, "p2")).toBe(1);
    expect(currentPageInPairs(layout, whole, "p4")).toBe(0);
    const down = { ...whole, top: c.y, bottom: c.y + 500 };
    expect(currentPageInPairs(layout, down, "p2")).toBe(2);
    expect(currentPageInPairs(layout, down, "p4")).toBe(3);
  });

  it("is the one showing clearly more when zoomed in, whatever was touched", () => {
    const right = { ...whole, left: b.x + 20, right: b.x + 300 };
    expect(currentPageInPairs(layout, right, "p1")).toBe(1);
    const left = { ...whole, left: a.x, right: a.x + 300 };
    expect(currentPageInPairs(layout, left, "p2")).toBe(0);
  });

  it("is the touched one in whichever row, when slides show several rows whole", () => {
    const slides = lay(Array.from({ length: 20 }, (_, i) => sheet(`p${i + 1}`, 960, 540)));
    const last = slides.boxes[19];
    const end = { left: 0, right: slides.width, top: last.y - 700, bottom: last.y + 560 };
    expect(currentPageInPairs(slides, end, "p20")).toBe(19);
    expect(currentPageInPairs(slides, end, "p19")).toBe(18);
    expect(currentPageInPairs(slides, end, null)).toBe(16);
    // Scrolled until it is cut off, it is no longer the one being read.
    expect(currentPageInPairs(slides, { ...end, bottom: last.y + 400 }, "p20")).toBe(16);
  });

  it("is a page past either end of the notebook too", () => {
    expect(currentPageInPairs(layout, { ...whole, top: 9000, bottom: 9500 }, null)).toBe(2);
    expect(currentPageInPairs(layout, { ...whole, top: -900, bottom: -400 }, null)).toBe(0);
    expect(currentPageInPairs({ ...layout, boxes: [] }, whole, null)).toBe(0);
  });

  it("is the page still in view once a short one beside it is scrolled past", () => {
    const layout = lay([sheet("p1", 400, 900), sheet("p2", 400, 200), sheet("p3"), sheet("p4")]);
    const [tall, short] = layout.boxes;
    const view = { left: 0, right: layout.width, top: tall.y, bottom: tall.y + 400 };
    expect(currentPageInPairs(layout, view, "p2")).toBe(1);
    const down = short.y + short.height + 50;
    const past = { ...view, top: down, bottom: down + 400 };
    expect(currentPageInPairs(layout, past, "p2")).toBe(0);
    const mirrored = lay([sheet("p1", 400, 200), sheet("p2", 400, 900)]);
    expect(currentPageInPairs(mirrored, past, null)).toBe(1);
  });
});

describe("a step on", () => {
  const next =
    (count: number, step: 1 | -1, skip: number[] = []) =>
    (index: number): number => {
      let to = index + step;
      while (skip.includes(to)) to += step;
      return to < 0 || to >= count ? index : to;
    };

  it("is a row with the row in view, and back lands on the row's first page", () => {
    const layout = lay(sheets(5));
    const view = { left: 0, right: layout.width };
    expect(pairStep(layout, 0, view, next(5, 1))).toBe(2);
    expect(pairStep(layout, 1, view, next(5, 1))).toBe(2);
    expect(pairStep(layout, 4, view, next(5, -1))).toBe(2);
    expect(pairStep(layout, 3, view, next(5, -1))).toBe(0);
  });

  it("stays on the page at either end", () => {
    const layout = lay(sheets(4));
    const view = { left: 0, right: layout.width };
    expect(pairStep(layout, 2, view, next(4, 1))).toBe(2);
    expect(pairStep(layout, 3, view, next(4, 1))).toBe(3);
    expect(pairStep(layout, 1, view, next(4, -1))).toBe(1);
  });

  it("is a page when zoomed in on one", () => {
    const layout = lay(sheets(4));
    const b = layout.boxes[1];
    expect(pairStep(layout, 0, { left: 0, right: 300 }, next(4, 1))).toBe(1);
    expect(pairStep(layout, 1, { left: b.x, right: b.x + 300 }, next(4, 1))).toBe(2);
  });

  it("passes over what the notebook's own step passes over", () => {
    const layout = lay(sheets(6));
    const view = { left: 0, right: layout.width };
    expect(pairStep(layout, 0, view, next(6, 1, [2, 3]))).toBe(4);
    expect(pairStep(layout, 4, view, next(6, -1, [2]))).toBe(3);
  });
});

describe("a jump", () => {
  const layout = lay(sheets(8));

  it("counts the row and the rows beside it as one page away", () => {
    expect(pairJumpFrom(layout, 0, 3)).toBe(2);
    expect(pairJumpFrom(layout, 3, 0)).toBe(1);
    expect(pairJumpFrom(layout, 0, 1)).toBe(0);
    expect(pairJumpFrom(layout, 0, 6)).toBe(0);
    expect(pairJumpFrom(layoutPages(sheets(8), { direction: "vertical" }), 0, 3)).toBe(0);
  });

  it("leaves x alone while the page is in view, and else moves no more than it must", () => {
    const b = layout.boxes[1];
    // Fitted: nothing to move.
    expect(pairScrollX(layout, 0, 1, 0.5, layout.width * 0.5, 0)).toBe(0);
    // Zoomed so one page fits the pane: just far enough to show it.
    const x = pairScrollX(layout, 0, 1, 1, 450, 0);
    expect(x).toBe(b.x + b.width - 450);
    expect(pairScrollX(layout, 1, 3, 1, 450, x)).toBe(x);
  });

  it("shows the same part of a page wider than the pane", () => {
    const [a, b] = layout.boxes;
    const x = (a.x + 100) * 3;
    expect(pairScrollX(layout, 0, 1, 3, 300, x)).toBeCloseTo((b.x + 100) * 3);
    expect(pairScrollX(layout, 0, 2, 3, 300, x)).toBeCloseTo(x);
  });
});

describe("the Zoom box", () => {
  const layout = lay(sheets(4));
  const [a, b, c] = layout.boxes;
  const box = { x: 100, y: 200, w: 80, h: 30 };

  it("is dragged onto the page beside, and straight down onto the row below", () => {
    expect(dragZoomBoxInPairs(layout, box, b.x - a.x, 0, 0)).toEqual({ index: 1, box });
    expect(dragZoomBoxInPairs(layout, box, 0, c.y - a.y, 0)).toEqual({ index: 2, box });
    expect(dragZoomBoxInPairs(layout, box, a.x - b.x, 0, 1)).toEqual({ index: 0, box });
  });

  it("stays whole on a page at the edges", () => {
    const out = dragZoomBoxInPairs(layout, box, -5000, -5000, 0);
    expect(out).toEqual({ index: 0, box: { ...box, x: 0, y: 0 } });
  });
});

describe("the pages beside a page", () => {
  it("are its row, or itself alone", () => {
    expect(pairRowOf(lay(sheets(3)), "p2")).toEqual(["p1", "p2"]);
    expect(pairRowOf(lay(sheets(3)), "p3")).toEqual(["p3"]);
    expect(pairRowOf(lay(sheets(3)), "gone")).toEqual(["gone"]);
    expect(pairRowOf(layoutPages(sheets(3), { direction: "vertical" }), "p2")).toEqual(["p2"]);
  });
});

describe("the lasso over the spine", () => {
  const layout = lay(sheets(4));
  const [a, b, c] = layout.boxes;

  it("takes ink on both pages of a row, and none of the row below", () => {
    const over = { minX: 350, minY: 100, maxX: 500, maxY: 200 };
    expect(pagesUnderLoop(layout.boxes, a, over, false).map((box) => box.index)).toEqual([1]);
    const back = { minX: -100, minY: 100, maxX: 50, maxY: 200 };
    expect(pagesUnderLoop(layout.boxes, b, back, false).map((box) => box.index)).toEqual([0]);
  });

  it("drops a selection sideways on the page beside, and down on the row below", () => {
    expect(dropPageAt(layout.boxes, { x: b.x + 60, y: b.y + 80 })).toBe(1);
    expect(dropPageAt(layout.boxes, { x: c.x + 60, y: c.y + 80 })).toBe(2);
    const ink = { minX: 300, minY: 100, maxX: 340, maxY: 140 };
    expect(crossPageDelta(ink, 200, 0, a, b)).toEqual({ dx: 200, dy: 0 });
    // Dropped half over the spine, it lands whole on the page beside.
    expect(300 + crossPageDelta(ink, 90, 0, a, b).dx).toBe(b.x - a.x);
  });
});
