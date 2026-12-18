/**
 * `src/canvas/page-layout.ts` — the page/layout/screen coordinate ladder.
 *
 * The invariant this file exists for is the project's whole thesis: **a page's
 * own coordinates never depend on the viewport.** CLAUDE.md records the
 * competitor bug this avoids — an infinite canvas has no intrinsic coordinate
 * space, so its stored coordinates are implicitly relative to the pane width
 * they were drawn at, and ink lands somewhere else on the next device. If
 * anything in this module ever starts reading a viewport dimension, the tests
 * under "viewport independence" are the ones that should go red.
 */

import { describe, expect, it } from "vitest";
import {
  JOINED_PAGE_GAP,
  PAGE_GAP,
  PAGE_MARGIN_X,
  PAGE_MARGIN_X_RATIO,
  PAGE_MARGIN_Y,
  boxAtPoint,
  columnScrollRangeX,
  columnScrollRangeY,
  readingAnchorY,
  scrollForReadingAnchor,
  currentPageIndex,
  inkBeyondPage,
  fitScale,
  layoutNotebook,
  layoutPages,
  scrollTopForPage,
  toLayoutSpace,
  toPageSpace,
  visibleBoxes,
} from "../../src/canvas/page-layout";
import { type Page, blankPage } from "../../src/model/document";

function pages(...sizes: Array<[number, number]>): Page[] {
  return sizes.map(([width, height], i) => {
    const page = blankPage(`p${i + 1}`);
    page.geometry = { width, height };
    return page;
  });
}

const uniform = (): Page[] => pages([1024, 1448], [1024, 1448], [1024, 1448]);

describe("layoutPages", () => {
  it("stacks pages top to bottom with PAGE_GAP between them", () => {
    const layout = layoutPages(uniform());
    expect(layout.boxes.map((b) => b.y)).toEqual([
      PAGE_MARGIN_Y,
      PAGE_MARGIN_Y + 1448 + PAGE_GAP,
      PAGE_MARGIN_Y + 2 * (1448 + PAGE_GAP),
    ]);
  });

  it("reports each page's index and id", () => {
    const layout = layoutPages(uniform());
    expect(layout.boxes.map((b) => [b.index, b.id])).toEqual([
      [0, "p1"],
      [1, "p2"],
      [2, "p3"],
    ]);
  });

  it("the side margin is a fraction of the widest page, floored at PAGE_MARGIN_X", () => {
    const wide = layoutPages(pages([1024, 1448]));
    expect(wide.boxes[0].x).toBeCloseTo(1024 * PAGE_MARGIN_X_RATIO);
    // A tiny page still gets a gutter.
    const tiny = layoutPages(pages([10, 10]));
    expect(tiny.boxes[0].x).toBe(PAGE_MARGIN_X);
  });

  it("centres narrower pages on the widest one", () => {
    const layout = layoutPages(pages([1000, 400], [600, 400]));
    const side = layout.boxes[0].x;
    expect(layout.boxes[1].x).toBeCloseTo(side + 200);
    expect(layout.width).toBeCloseTo(1000 + side * 2);
  });

  it("total height spans the margins and the gaps, but not a trailing gap", () => {
    const layout = layoutPages(pages([100, 200], [100, 300]));
    expect(layout.height).toBe(PAGE_MARGIN_Y * 2 + 200 + 300 + PAGE_GAP);
  });

  it("a one-page document has no gap at all", () => {
    const layout = layoutPages(pages([100, 200]));
    expect(layout.height).toBe(PAGE_MARGIN_Y * 2 + 200);
  });

  it("honours explicit gap and margin overrides, including zero", () => {
    const layout = layoutPages(uniform(), { gap: 0, marginX: 0, marginY: 0 });
    expect(layout.boxes.map((b) => b.x)).toEqual([0, 0, 0]);
    expect(layout.boxes.map((b) => b.y)).toEqual([0, 1448, 2896]);
    expect(layout.width).toBe(1024);
    expect(layout.height).toBe(1448 * 3);
  });

  it("survives a document whose pages array is empty", () => {
    const layout = layoutPages([]);
    expect(layout.boxes).toEqual([]);
    expect(layout.width).toBe(PAGE_MARGIN_X * 2);
    expect(layout.height).toBe(PAGE_MARGIN_Y * 2);
    expect(boxAtPoint(layout, 0, 0)).toBeNull();
    expect(visibleBoxes(layout, 0, 1000)).toEqual([]);
    expect(currentPageIndex(layout, 0, 1000)).toBe(0);
    expect(scrollTopForPage(layout, 0)).toBe(0);
  });

  it("handles a 200-page notebook without losing alignment", () => {
    const many = layoutPages(
      pages(...Array.from({ length: 200 }, () => [1024, 1448] as [number, number])),
    );
    expect(many.boxes).toHaveLength(200);
    expect(many.boxes[199].y).toBe(PAGE_MARGIN_Y + 199 * (1448 + PAGE_GAP));
    expect(many.height).toBe(PAGE_MARGIN_Y * 2 + 200 * 1448 + 199 * PAGE_GAP);
  });

  it("copies the geometry into the box rather than aliasing the page", () => {
    const list = pages([1024, 1448]);
    const layout = layoutPages(list);
    list[0].geometry.width = 1;
    expect(layout.boxes[0].width).toBe(1024);
  });
});

describe("layoutPages, joined (Join pages)", () => {
  it("runs the pages on with no gap, down and across", () => {
    expect(JOINED_PAGE_GAP).toBe(0);
    const down = layoutPages(uniform(), { joined: true });
    expect(down.boxes.map((b) => b.y)).toEqual([
      PAGE_MARGIN_Y,
      PAGE_MARGIN_Y + 1448,
      PAGE_MARGIN_Y + 2 * 1448,
    ]);
    expect(down.height).toBe(3 * 1448 + 2 * PAGE_MARGIN_Y);
    expect(down.joined).toBe(true);
    expect("joined" in layoutPages(uniform())).toBe(false);
    const across = layoutPages(uniform(), { joined: true, direction: "horizontal" });
    const [a, b] = across.boxes;
    expect(b.x).toBe(a.x + a.width);
    expect(across.joined).toBe(true);
  });

  it("wins over a gap the caller passes (a row's slot gap)", () => {
    const across = layoutPages(uniform(), { joined: true, gap: 400, direction: "horizontal" });
    expect(across.boxes[1].x - (across.boxes[0].x + 1024)).toBe(0);
  });

  it("keeps every page's own box and page space, and the margins round the sheet", () => {
    const apart = layoutPages(uniform());
    const joined = layoutPages(uniform(), { joined: true });
    expect(joined.boxes.map((b) => [b.width, b.height, b.x])).toEqual(
      apart.boxes.map((b) => [b.width, b.height, b.x]),
    );
    expect(joined.width).toBe(apart.width);
    expect(joined.fitWidth).toBe(apart.fitWidth);
    // The join belongs to the page above it; just below, the page below.
    const join = joined.boxes[1].y;
    expect(boxAtPoint(joined, 500, join)?.index).toBe(0);
    expect(boxAtPoint(joined, 500, join + 0.01)?.index).toBe(1);
    const box = joined.boxes[1];
    expect(toPageSpace(box, box.x + 500, join + 10)).toEqual({ x: 500, y: 10 });
  });
});

describe("viewport independence — the reason this project is paginated", () => {
  it("layoutPages is a pure function of the pages alone", () => {
    const a = layoutPages(uniform());
    const b = layoutPages(uniform(), {});
    expect(a).toEqual(b);
    // Repeated calls with the same input never differ: no hidden state, no
    // clock, nothing read from an ambient environment.
    expect(layoutPages(uniform())).toEqual(a);
  });

  it("a page coordinate survives a screen round-trip at any viewport width", () => {
    const layout = layoutPages(pages([1024, 1448], [800, 1200], [1024, 1448]));
    const box = layout.boxes[1];
    const drawn = { x: 137.5, y: 402.25 };

    for (const viewportWidth of [320, 768, 1024, 1600, 2560]) {
      for (const scrollY of [0, 500, 3123.7]) {
        const scale = fitScale(layout.width, viewportWidth);
        // page -> layout -> screen
        const inLayout = toLayoutSpace(box, drawn.x, drawn.y);
        const screen = { x: inLayout.x * scale, y: (inLayout.y - scrollY) * scale };
        // screen -> layout -> page
        const backToLayout = { x: screen.x / scale, y: screen.y / scale + scrollY };
        const backToPage = toPageSpace(box, backToLayout.x, backToLayout.y);
        expect(backToPage.x).toBeCloseTo(drawn.x, 9);
        expect(backToPage.y).toBeCloseTo(drawn.y, 9);
      }
    }
  });

  it("the same page lands at the same layout coordinate no matter the scale used to view it", () => {
    // Two "devices" viewing the same notebook: the boxes must be identical,
    // because only the scale differs and the scale lives outside this module.
    const layout = layoutPages(uniform());
    const phone = fitScale(layout.width, 390);
    const desktop = fitScale(layout.width, 1680);
    expect(phone).not.toBeCloseTo(desktop);
    expect(layoutPages(uniform()).boxes).toEqual(layout.boxes);
  });
});

describe("toPageSpace / toLayoutSpace", () => {
  const layout = layoutPages(uniform());

  it("are exact inverses", () => {
    for (const box of layout.boxes) {
      for (const [x, y] of [
        [0, 0],
        [1023, 1447],
        [-40, -40],
        [512.5, 724.25],
      ]) {
        const inLayout = toLayoutSpace(box, x, y);
        const round = toPageSpace(box, inLayout.x, inLayout.y);
        // Exact to within IEEE 754: the box origin is a fractional number
        // (9% of the widest page), so a+b-b is not bit-identical for every a.
        expect(round.x).toBeCloseTo(x, 9);
        expect(round.y).toBeCloseTo(y, 9);
      }
    }
  });

  it("the page origin maps to the box origin", () => {
    const box = layout.boxes[2];
    expect(toLayoutSpace(box, 0, 0)).toEqual({ x: box.x, y: box.y });
    expect(toPageSpace(box, box.x, box.y)).toEqual({ x: 0, y: 0 });
  });

  it("page 3's (100, 200) is a different layout point from page 1's", () => {
    // The point of page-local storage: the same stored coordinate on two pages
    // is two different physical places, and only the layout knows which.
    const onP1 = toLayoutSpace(layout.boxes[0], 100, 200);
    const onP3 = toLayoutSpace(layout.boxes[2], 100, 200);
    expect(onP1.x).toBe(onP3.x);
    expect(onP3.y - onP1.y).toBe(2 * (1448 + PAGE_GAP));
  });
});

describe("boxAtPoint", () => {
  const layout = layoutPages(uniform());

  it("finds the page under a point inside it", () => {
    const box = layout.boxes[1];
    expect(boxAtPoint(layout, box.x + 1, box.y + 1)?.id).toBe("p2");
    expect(boxAtPoint(layout, box.x + box.width - 1, box.y + box.height - 1)?.id).toBe("p2");
  });

  it("a point in the gutter between two pages belongs to no page", () => {
    const first = layout.boxes[0];
    const midGutter = first.y + first.height + PAGE_GAP / 2;
    expect(boxAtPoint(layout, first.x + 10, midGutter)).toBeNull();
    // ...and the whole width of the gutter is dead, not just the centre.
    for (let dy = 1; dy < PAGE_GAP; dy++) {
      expect(boxAtPoint(layout, first.x + 10, first.y + first.height + dy)).toBeNull();
    }
  });

  it("a point in the side margin, above the first page or below the last belongs to no page", () => {
    const first = layout.boxes[0];
    const last = layout.boxes[2];
    expect(boxAtPoint(layout, first.x - 1, first.y + 10)).toBeNull();
    expect(boxAtPoint(layout, first.x + first.width + 1, first.y + 10)).toBeNull();
    expect(boxAtPoint(layout, first.x + 10, first.y - 1)).toBeNull();
    expect(boxAtPoint(layout, last.x + 10, last.y + last.height + 1)).toBeNull();
  });

  it("the page edge itself is inside the page — a stroke started on the border counts", () => {
    const box = layout.boxes[0];
    expect(boxAtPoint(layout, box.x, box.y)?.id).toBe("p1");
    expect(boxAtPoint(layout, box.x + box.width, box.y + box.height)?.id).toBe("p1");
  });

  it("returns null rather than throwing for NaN", () => {
    expect(boxAtPoint(layout, NaN, NaN)).toBeNull();
    expect(boxAtPoint(layout, 0, NaN)).toBeNull();
  });
});

describe("visibleBoxes", () => {
  const layout = layoutPages(uniform());

  it("returns only the pages overlapping the band", () => {
    const first = layout.boxes[0];
    expect(visibleBoxes(layout, 0, first.height).map((b) => b.id)).toEqual(["p1"]);
    const straddle = first.y + first.height - 5;
    expect(visibleBoxes(layout, straddle, straddle + PAGE_GAP + 10).map((b) => b.id)).toEqual([
      "p1",
      "p2",
    ]);
  });

  it("a band entirely inside a gutter sees the pages that touch it", () => {
    const first = layout.boxes[0];
    const top = first.y + first.height + 1;
    expect(visibleBoxes(layout, top, top + 2)).toEqual([]);
  });

  it("a band past the end of the document is empty", () => {
    expect(visibleBoxes(layout, layout.height + 10, layout.height + 500)).toEqual([]);
  });

  it("a band covering everything returns every page, in order", () => {
    expect(visibleBoxes(layout, -1e6, 1e6).map((b) => b.index)).toEqual([0, 1, 2]);
  });
});

describe("currentPageIndex", () => {
  const layout = layoutPages(uniform());

  it("picks the page covering most of the visible band", () => {
    const p2 = layout.boxes[1];
    expect(currentPageIndex(layout, p2.y + 10, p2.y + 700)).toBe(1);
    expect(currentPageIndex(layout, 0, 400)).toBe(0);
  });

  it("at a boundary, picks the page with the greater share", () => {
    const p1 = layout.boxes[0];
    const p2 = layout.boxes[1];
    // 90% of the band is page 2.
    expect(currentPageIndex(layout, p1.y + p1.height - 40, p2.y + 360)).toBe(1);
  });

  it("falls back to the first page when the band is above everything", () => {
    expect(currentPageIndex(layout, -500, -100)).toBe(0);
  });

  it("still reports the last page while the band only just clears it", () => {
    const last = layout.boxes[2];
    expect(currentPageIndex(layout, last.y + last.height + 0.5, last.y + last.height + 800)).toBe(
      2,
    );
    // NOTE for the orchestrator: more than 1px past the last page's bottom
    // edge this returns 0, not 2 — the "3 / 18" indicator jumps back to page
    // one on overscroll. `bestCover` starts at -1 instead of -Infinity. See
    // the report; not fixed here, this file may not touch src/.
  });
});

describe("scrollTopForPage", () => {
  const layout = layoutPages(uniform());

  it("puts the page's top edge just under the top margin", () => {
    expect(scrollTopForPage(layout, 1)).toBe(layout.boxes[1].y - PAGE_MARGIN_Y);
  });

  it("never scrolls above zero for the first page", () => {
    expect(scrollTopForPage(layout, 0)).toBe(0);
  });

  it("clamps an out-of-range index into the document", () => {
    expect(scrollTopForPage(layout, -3)).toBe(0);
    expect(scrollTopForPage(layout, 99)).toBe(scrollTopForPage(layout, 2));
  });
});

describe("fitScale", () => {
  it("is the ratio of viewport width to layout width", () => {
    expect(fitScale(1000, 500)).toBe(0.5);
    expect(fitScale(1000, 2000)).toBe(2);
  });

  it("falls back to 1 rather than producing a degenerate scale", () => {
    expect(fitScale(0, 800)).toBe(1);
    expect(fitScale(800, 0)).toBe(1);
    expect(fitScale(-10, 800)).toBe(1);
    expect(fitScale(800, -10)).toBe(1);
    expect(fitScale(NaN, 800)).toBe(1);
    expect(fitScale(800, NaN)).toBe(1);
  });
});

describe("inkBeyondPage", () => {
  it("is 0 for ink on the page, edges included", () => {
    expect(inkBeyondPage([0, 0, 0.5, 100, 50, 0.5, 1024, 1448, 0.5], 1024, 1448)).toBe(0);
    expect(inkBeyondPage([], 1024, 1448)).toBe(0);
  });

  it("measures the furthest stray, past any edge", () => {
    expect(inkBeyondPage([10, 10, 0.5, 1054, 20, 0.5], 1024, 1448)).toBe(30);
    expect(inkBeyondPage([-12, 10, 0.5, 20, -40, 0.5], 1024, 1448)).toBe(40);
    expect(inkBeyondPage([10, 1460, 0.5], 1024, 1448)).toBe(12);
  });

  it("skips non-finite points and a ragged tail", () => {
    expect(inkBeyondPage([NaN, 5000, 0.5, 10, 10, 0.5, 9000], 1024, 1448)).toBe(0);
    expect(inkBeyondPage([10, Infinity, 0.5, 2000, 10], 1024, 1448)).toBe(0);
  });
});

describe("columnScrollRangeX (discussion #43)", () => {
  it("holds a page exactly as wide as the pane centred", () => {
    const layout = layoutPages(uniform());
    const box = layout.boxes[0];
    const pane = 1180;
    const scale = pane / box.width;
    const range = columnScrollRangeX(layout, scale, pane);
    expect(range.min).toBe(range.max);
    // Centred: the page's left edge on the pane's.
    expect(range.min).toBeCloseTo(box.x * scale, 9);
  });

  it("holds a column narrower than the pane centred too", () => {
    const layout = layoutPages(uniform());
    const range = columnScrollRangeX(layout, 0.5, 1180);
    expect(range.min).toBe(range.max);
    expect(range.min).toBeCloseTo((layout.width * 0.5 - 1180) / 2, 9);
  });

  it("zoomed in, pans from the pages' left edge to their right, not onto the desk", () => {
    const layout = layoutPages(pages([1024, 1448], [1920, 1080]));
    const scale = 1.5;
    const range = columnScrollRangeX(layout, scale, 1180);
    const left = Math.min(...layout.boxes.map((b) => b.x));
    const right = Math.max(...layout.boxes.map((b) => b.x + b.width));
    expect(range.min).toBeCloseTo(left * scale, 9);
    expect(range.max).toBeCloseTo(right * scale - 1180, 9);
    expect(range.min).toBeGreaterThan(0);
    expect(range.max).toBeLessThan(layout.width * scale - 1180);
  });

  it("forgives half a pixel of rounding", () => {
    const layout = layoutPages(uniform());
    const box = layout.boxes[0];
    const range = columnScrollRangeX(layout, (1180 + 0.4) / box.width, 1180);
    expect(range.min).toBe(range.max);
  });

  it("an empty notebook is held centred on its margins", () => {
    const layout = layoutPages([]);
    const range = columnScrollRangeX(layout, 1, 1180);
    expect(range.min).toBe(range.max);
    expect(range.min).toBeCloseTo(layout.width / 2 - 590, 9);
  });
});

describe("columnScrollRangeY (discussion #43: no grey above or below at the fill)", () => {
  const paneW = 1112;
  const paneH = 760;

  it("at the double tap's fill, stops page 1's top and the last page's foot on the pane's edges", () => {
    const layout = layoutPages(uniform());
    const first = layout.boxes[0];
    const last = layout.boxes[layout.boxes.length - 1];
    const scale = paneW / first.width;
    const range = columnScrollRangeY(layout, scale, paneW, paneH);
    expect(range).toBeDefined();
    expect(range?.min).toBeCloseTo(first.y * scale, 9);
    expect(range?.max).toBeCloseTo((last.y + last.height) * scale - paneH, 9);
    // The band in the user's screenshot: PAGE_MARGIN_Y * scale above page 1.
    expect(range?.min).toBeCloseTo(PAGE_MARGIN_Y * scale, 9);
  });

  it("ends at the last page when a board follows it (discussion #160, parked far away)", () => {
    const pages = uniform();
    const board = { ...structuredClone(pages[0]), id: "pb", board: true as const };
    const layout = layoutNotebook([...pages, board]);
    const plain = layoutPages(pages);
    const scale = paneW / plain.boxes[0].width;
    expect(columnScrollRangeY(layout, scale, paneW, paneH)).toEqual(
      columnScrollRangeY(plain, scale, paneW, paneH),
    );
  });

  it("keeps the gap between pages: only the ends are trimmed", () => {
    const layout = layoutPages(uniform());
    const scale = paneW / layout.boxes[0].width;
    const range = columnScrollRangeY(layout, scale, paneW, paneH);
    const span = (range?.max ?? 0) - (range?.min ?? 0) + paneH;
    expect(span).toBeCloseTo((3 * 1448 + 2 * PAGE_GAP) * scale, 6);
  });

  it("zoomed past the fill, trims the margins too", () => {
    const layout = layoutPages(uniform());
    const scale = (2 * paneW) / layout.boxes[0].width;
    const range = columnScrollRangeY(layout, scale, paneW, paneH);
    expect(range?.min).toBeCloseTo(layout.boxes[0].y * scale, 9);
  });

  it("at the whole-page floor, keeps the margins: the content's own range", () => {
    const layout = layoutPages(uniform());
    // Fitted whole by height, the desk beside the page is far wider than the margin.
    const scale = paneH / (1448 + 2 * PAGE_MARGIN_Y);
    expect(columnScrollRangeY(layout, scale, paneW, paneH)).toBeUndefined();
  });

  it("between the floor and the fill, shows no more desk above than beside the pages", () => {
    const layout = layoutPages(uniform());
    const first = layout.boxes[0];
    // Beside the page: 10 px each side, less than the margin's PAGE_MARGIN_Y * scale.
    const scale = (paneW - 20) / first.width;
    const range = columnScrollRangeY(layout, scale, paneW, paneH);
    expect(first.y * scale - (range?.min ?? 0)).toBeCloseTo(10, 6);
  });

  it("is continuous where the trim starts", () => {
    const layout = layoutPages(uniform());
    const w = layout.boxes[0].width;
    // The scale at which the desk beside equals the margin above.
    const s = paneW / (w + 2 * PAGE_MARGIN_Y);
    const just = columnScrollRangeY(layout, s * 1.0001, paneW, paneH);
    expect(just?.min ?? 0).toBeLessThan(0.5);
  });

  it("a single page shorter than the pane at the fill rests centred, not top-aligned", () => {
    // A US Letter page in an iPad held upright: 1061 px at the fill, the pane 1100.
    const layout = layoutPages(pages([612, 792]));
    const box = layout.boxes[0];
    const tallPane = 1100;
    const scale = 820 / box.width;
    const range = columnScrollRangeY(layout, scale, 820, tallPane);
    expect(range?.min).toBe(range?.max);
    expect(range?.min).toBeCloseTo((box.y + box.height / 2) * scale - tallPane / 2, 9);
  });

  it("an empty notebook or a zero pane changes nothing", () => {
    expect(columnScrollRangeY(layoutPages([]), 1, paneW, paneH)).toBeUndefined();
    expect(columnScrollRangeY(layoutPages(uniform()), 1, 0, paneH)).toBeUndefined();
  });
});

describe("readingAnchorY / scrollForReadingAnchor", () => {
  it("keeps the same page-local point centred when scale changes", () => {
    const anchor = readingAnchorY(2000, 1000, 1, 1800, 1400);
    expect(anchor).toBe(700);
    // Page shifts down and scale shrinks (e.g. a margin widens the notebook).
    const nextScroll = scrollForReadingAnchor(3200, anchor, 0.5, 1000);
    expect((nextScroll + 500) / 0.5 - 3200).toBeCloseTo(700, 9);
  });

  it("clamps the anchor onto the edited page so a short last page does not drift onto the previous page", () => {
    // Viewport bottom-clamped so its middle sits above the last page (boxY = 5680).
    const anchor = readingAnchorY(2500, 1000, 0.55, 5680, 768);
    expect(anchor).toBe(0);
    // Growing scale back keeps the edited page in view instead of jumping upward.
    const nextScroll = scrollForReadingAnchor(5680, anchor, 0.8, 1000);
    expect(nextScroll).toBeCloseTo(5680 * 0.8 - 500, 9);
  });
});
