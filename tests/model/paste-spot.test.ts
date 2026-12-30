/** `src/model/paste-spot.ts`: a paste at the pointer, never hidden on a copy already there (#624). */

import { describe, expect, it } from "vitest";
import { type ClipboardEntry, type Pt, PASTE_OFFSET } from "../../src/model/clipboard";
import { type ImageElement, type Page, type Stroke, blankPage } from "../../src/model/document";
import { clearOf, clearOfPictures, middleOf, nearAt, placePaste } from "../../src/model/paste-spot";

const stroke = (x: number, y: number): Stroke => ({
  id: `s${x}-${y}`,
  color: "#000000",
  size: 2,
  tool: "pen",
  pts: [x, y, 0.5, x + 40, y + 20, 0.5],
});
const image = (id: string, x: number, y: number, w = 200, h = 100): ImageElement => ({
  id,
  path: `${id}.png`,
  x,
  y,
  w,
  h,
});
/** One stroke, 40 x 20, its middle at (120, 110). */
const entry: ClipboardEntry = {
  elements: { strokes: [stroke(100, 100)], images: [], textBoxes: [] },
  bounds: { minX: 100, minY: 100, maxX: 140, maxY: 120 },
};
const ON_SCREEN = { minX: 0, minY: 0, maxX: 700, maxY: 500 };

/** Paste at `at`, put the copy on the page, and say where its middle is. */
function paste(page: Page, at: Pt, scale = 1): Pt {
  const spot = { pageId: page.id, at, near: nearAt(scale) };
  const { dx, dy } = placePaste(entry, page, spot, ON_SCREEN, true);
  page.strokes.push(stroke(100 + dx, 100 + dy));
  return { x: 120 + dx, y: 110 + dy };
}
function closest(points: Pt[]): number {
  let least = Infinity;
  points.forEach((a, i) => {
    for (const b of points.slice(i + 1)) least = Math.min(least, Math.hypot(a.x - b.x, a.y - b.y));
  });
  return least;
}

describe("placePaste", () => {
  it("centres a pointer's paste on the pointer", () => {
    expect(paste(blankPage("p2"), { x: 400, y: 600 })).toEqual({ x: 400, y: 600 });
  });

  it("steps past earlier copies though the hand trembles", () => {
    const page = blankPage("p2");
    const got = [0, 1, 2, 3, 4, 5].map((i) => paste(page, { x: 400 + (i % 3), y: 600 - (i % 2) }));
    expect(got[0]).toEqual({ x: 400, y: 600 });
    expect(closest(got)).toBeGreaterThan(8);
  });

  it("lets two copies stand close together where the zoom shows them apart", () => {
    const page = blankPage("p2");
    paste(page, { x: 400, y: 600 }, 5);
    expect(paste(page, { x: 404, y: 600 }, 5)).toEqual({ x: 404, y: 600 });
  });

  it("keeps copies apart on screen on a board shown at a tenth", () => {
    const page = blankPage("p2");
    page.geometry = { ...page.geometry, width: 9000, height: 9000 };
    const got = [0, 1, 2, 3].map((i) => paste(page, { x: 4000 + 20 * i, y: 4000 }, 0.1));
    expect(closest(got) * 0.1).toBeGreaterThan(8);
  });

  it("is not pushed off the pointer by a stranger's dot", () => {
    const page = blankPage("p2");
    const dot = (x: number, y: number): Stroke => ({ ...stroke(x, y), pts: [x, y, 0.5] });
    const word: ClipboardEntry = {
      elements: { strokes: [stroke(100, 100), dot(120, 90)], images: [], textBoxes: [] },
      bounds: entry.bounds,
    };
    page.strokes.push(dot(405, 583));
    const spot = { pageId: "p2", at: { x: 400, y: 600 }, near: nearAt(1) };
    expect(placePaste(word, page, spot, ON_SCREEN, true)).toEqual({ dx: 280, dy: 490 });
  });

  it("turns back in the page's bottom right corner", () => {
    const page = blankPage("p2");
    const { width, height } = page.geometry;
    const got = [0, 1, 2, 3].map(() => paste(page, { x: width, y: height }));
    expect(got[0]).toEqual({ x: width, y: height });
    expect(closest(got)).toBeGreaterThan(8);
  });

  it("without a pointer keeps the old rules: where it was, or a menu's exact point", () => {
    const page = blankPage("p2");
    expect(placePaste(entry, page, null, ON_SCREEN, true)).toEqual({ dx: 0, dy: 0 });
    const at = { x: 300, y: 300 };
    page.strokes.push(stroke(281, 290));
    const menu = placePaste(entry, page, { pageId: "p2", at }, ON_SCREEN, true);
    expect(menu).toEqual({ dx: 180, dy: 190 });
  });

  it("does not count pictures a surface leaves out", () => {
    const page = blankPage("p2");
    page.images.push(image("i1", 0, 0));
    const both: ClipboardEntry = {
      elements: { strokes: [], images: [image("i1", 0, 0)], textBoxes: [] },
      bounds: { minX: 0, minY: 0, maxX: 200, maxY: 100 },
    };
    expect(placePaste(both, page, null, ON_SCREEN, false)).toEqual({ dx: 0, dy: 0 });
    expect(placePaste(both, page, null, ON_SCREEN, true)).toEqual({
      dx: PASTE_OFFSET,
      dy: PASTE_OFFSET,
    });
  });
});

describe("what comes from another app", () => {
  const free = (p: Pt): Pt => p;

  it("nearAt is a few screen px at any zoom, and never nothing", () => {
    expect(nearAt(2)).toBe(4);
    expect(nearAt(0.1)).toBe(80);
    expect(nearAt(0)).toBe(PASTE_OFFSET / 2);
  });

  it("clearOf takes the point when it is free, else the next step", () => {
    const at = { x: 50, y: 60 };
    expect(clearOf(at, [], 5, free)).toEqual(at);
    expect(clearOf(at, [{ x: 52, y: 58 }], 5, free)).toEqual({ x: 74, y: 84 });
  });

  it("clearOf gives the point itself when nowhere is free", () => {
    const stuck = (): Pt => ({ x: 0, y: 0 });
    expect(clearOf({ x: 9, y: 9 }, [{ x: 0, y: 0 }], 5, stuck)).toEqual({ x: 0, y: 0 });
  });

  it("clearOfPictures steps a picture off one of its size, corner included", () => {
    const page = blankPage("p2").geometry;
    const box = { x: page.width - 200, y: page.height - 100, w: 200, h: 100 };
    const there = [image("a", box.x, box.y)];
    expect(clearOfPictures(box, there, page, 8)).toEqual({ ...box, x: box.x - 24, y: box.y - 24 });
    // Another size shows as another picture, and only a pointer's paste steps.
    expect(clearOfPictures(box, [image("a", box.x, box.y, 90, 90)], page, 8)).toEqual(box);
    expect(clearOfPictures(box, there, page)).toBe(box);
  });

  it("middleOf is the middle", () => {
    expect(middleOf({ minX: 0, minY: 10, maxX: 10, maxY: 30 })).toEqual({ x: 5, y: 20 });
  });
});
