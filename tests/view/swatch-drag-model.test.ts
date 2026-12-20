import { describe, expect, it } from "vitest";
import {
  EDGE_SCROLL_PX,
  OFF_BAR_PX,
  edgeScroll,
  hiddenEnds,
  nearestSlot,
  offBar,
  pageScroll,
  scrollToShow,
} from "../../src/view/swatch-drag-model";

describe("a swatch dragged off the pen pill", () => {
  const bar = { left: 100, top: 50, right: 500, bottom: 94 };

  it("stays when let go on the pill or just beside it", () => {
    expect(offBar(bar, 300, 70)).toBe(false);
    expect(offBar(bar, 300, 94 + OFF_BAR_PX)).toBe(false);
    expect(offBar(bar, 100 - OFF_BAR_PX, 70)).toBe(false);
  });

  it("leaves the row once let go clear of the pill, in any direction", () => {
    expect(offBar(bar, 300, 94 + OFF_BAR_PX + 1)).toBe(true);
    expect(offBar(bar, 300, 50 - OFF_BAR_PX - 1)).toBe(true);
    expect(offBar(bar, 99 - OFF_BAR_PX, 70)).toBe(true);
    expect(offBar(bar, 501 + OFF_BAR_PX, 70)).toBe(true);
  });
});

describe("a swatch dragged along its row (#523)", () => {
  const row = [0, 1, 2, 3].map((i) => ({ x: 20 + i * 40, y: 20 }));

  it("is over the nearest place, past either end too", () => {
    expect(nearestSlot(row, 65, 30)).toBe(1);
    expect(nearestSlot(row, 85, 0)).toBe(2);
    expect(nearestSlot(row, -50, 20)).toBe(0);
    expect(nearestSlot(row, 900, 20)).toBe(3);
    expect(nearestSlot([], 0, 0)).toBe(-1);
  });

  it("finds its place in the upright pill's grid", () => {
    const grid = [...row, ...row.map(({ x }) => ({ x, y: 60 }))];
    expect(nearestSlot(grid, 62, 55)).toBe(5);
    expect(nearestSlot(grid, 62, 35)).toBe(1);
  });

  it("scrolls the row only when held at one of its ends", () => {
    expect(edgeScroll(100 + EDGE_SCROLL_PX - 1, 100, 400)).toBeLessThan(0);
    expect(edgeScroll(400 - EDGE_SCROLL_PX + 1, 100, 400)).toBeGreaterThan(0);
    expect(edgeScroll(250, 100, 400)).toBe(0);
    expect(edgeScroll(101, 100, 150)).toBe(0);
  });
});

describe("the colour row's faded ends", () => {
  it("fades only the ends that hide colours", () => {
    expect(hiddenEnds(0, 180, 180)).toEqual({ start: false, end: false });
    expect(hiddenEnds(0, 180, 400)).toEqual({ start: false, end: true });
    expect(hiddenEnds(100, 180, 400)).toEqual({ start: true, end: true });
    expect(hiddenEnds(220, 180, 400)).toEqual({ start: true, end: false });
  });

  it("reads half a pixel of rounding as no more", () => {
    expect(hiddenEnds(0.4, 180, 180.4)).toEqual({ start: false, end: false });
  });
});

describe("scrolling the row to a swatch", () => {
  it("leaves the row alone when the swatch shows", () => {
    expect(scrollToShow(50, 180, 100, 36)).toBe(50);
  });

  it("moves as little as it can, clear of the faded edge", () => {
    expect(scrollToShow(0, 180, 300, 36)).toBe(156);
    expect(scrollToShow(0, 180, 300, 36, 12)).toBe(168);
    expect(scrollToShow(200, 180, 120, 36, 12)).toBe(108);
    expect(scrollToShow(200, 180, 4, 36, 12)).toBe(0);
  });
});

describe("pageScroll", () => {
  it("moves by what shows less the two fades, and stops at either end", () => {
    expect(pageScroll(0, 200, 600, 1, 14)).toBe(172);
    expect(pageScroll(172, 200, 600, -1, 14)).toBe(0);
    expect(pageScroll(350, 200, 600, 1, 14)).toBe(400);
    expect(pageScroll(30, 200, 600, -1, 14)).toBe(0);
  });

  it("stays put in a row with nothing hidden", () => {
    expect(pageScroll(0, 200, 180, 1, 14)).toBe(0);
  });

  it("reaches every 36 px swatch in a narrow 5-colour row when arrows sit beside it", () => {
    const swatch = 36;
    const total = swatch * 6; // 5 swatches + add button
    for (const startWidth of [84, 108, 144, 180]) {
      const seen = new Set<number>();
      let scroll = 0;
      for (let step = 0; step < 6; step++) {
        const ends = hiddenEnds(scroll, step === 0 ? startWidth : startWidth - 24, total);
        const width = startWidth - (ends.start ? 24 : 0) + (ends.end ? 0 : 24);
        for (let i = 0; i < 5; i++) {
          const center = i * swatch + swatch / 2;
          if (center > scroll && center < scroll + width) seen.add(i);
        }
        if (!ends.end) break;
        scroll = pageScroll(scroll, width, total, 1, 14);
      }
      expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
    }
  });
});
