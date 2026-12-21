/** `src/model/width-scale.ts` — widths as numbers from 1 to 10 (FineNotes#586). */

import { describe, expect, it } from "vitest";
import { ERASER_SIZES, SIZES } from "../../src/constants";
import { ERASER_MAX_SIZE, ERASER_MIN_SIZE } from "../../src/model/eraser-sizes";
import { FINE_PEN_MIN, MAX_PEN_WIDTH } from "../../src/model/pen-widths";
import { DEFAULT_SAVED_PENS, SAVED_PEN_SCALE } from "../../src/model/saved-pens";
import {
  ERASER_SCALE,
  HIGHLIGHTER_SCALE,
  PEN_SCALE,
  inkScaleOf,
  scaleFor,
  stepsWith,
  typedWidth,
  widthFromNumber,
  widthNumber,
} from "../../src/model/width-scale";

const SCALES = { PEN_SCALE, HIGHLIGHTER_SCALE, ERASER_SCALE };

describe("the steps", () => {
  it.each(Object.entries(SCALES))("%s: ten, each thicker than the one before", (_, scale) => {
    expect(scale.steps).toHaveLength(10);
    for (let i = 1; i < 10; i++) expect(scale.steps[i]).toBeGreaterThan(scale.steps[i - 1]);
    expect(scale.top.width).toBeGreaterThanOrEqual(scale.steps[9]);
  });

  it("run between each tool's ends", () => {
    expect(PEN_SCALE.steps[0]).toBe(FINE_PEN_MIN);
    expect(HIGHLIGHTER_SCALE.steps[0]).toBe(Math.min(...SIZES));
    expect(PEN_SCALE.steps[9]).toBe(Math.max(...SIZES));
    expect(HIGHLIGHTER_SCALE.steps[9]).toBe(Math.max(...SIZES));
    expect(ERASER_SCALE.steps[0]).toBe(ERASER_MIN_SIZE);
    expect(ERASER_SCALE.steps[9]).toBe(ERASER_MAX_SIZE);
  });

  it("hold every preset and default pen, so a fresh install reads whole numbers", () => {
    for (const size of SIZES) {
      expect(PEN_SCALE.steps).toContain(size);
      expect(HIGHLIGHTER_SCALE.steps).toContain(size);
    }
    for (const size of ERASER_SIZES) expect(ERASER_SCALE.steps).toContain(size);
    for (const pen of DEFAULT_SAVED_PENS) expect(scaleFor(pen.type).steps).toContain(pen.size);
  });

  it("are closest together at the thin end of the pens", () => {
    const gaps = PEN_SCALE.steps.slice(1).map((width, i) => width - PEN_SCALE.steps[i]);
    expect(Math.max(...gaps.slice(0, 5))).toBeLessThan(0.6);
    expect(Math.min(...gaps.slice(5))).toBeGreaterThanOrEqual(1);
  });
});

describe("widthNumber", () => {
  it.each(Object.entries(SCALES))("%s: a step is its whole number", (_, scale) => {
    expect(scale.steps.map((width) => widthNumber(scale, width))).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
    ]);
  });

  it("gives a width between two steps, or past them, one decimal", () => {
    expect(widthNumber(PEN_SCALE, 2.2)).toBe("4.4");
    expect(widthNumber(PEN_SCALE, 3.5)).toBe("6.5");
    expect(widthNumber(PEN_SCALE, MAX_PEN_WIDTH)).toBe("13");
    // Ink of another app may be thinner or wider than any pen here.
    expect(widthNumber(PEN_SCALE, FINE_PEN_MIN / 2)).toBe("0.5");
    expect(Number(widthNumber(PEN_SCALE, 60))).toBeGreaterThan(13);
  });

  it("is 0 for no width", () => {
    for (const width of [0, -1, Number.NaN, Infinity])
      expect(widthNumber(PEN_SCALE, width)).toBe("0");
  });
});

describe("widthFromNumber", () => {
  it.each(Object.entries(SCALES))("%s: a whole number is exactly its step", (_, scale) => {
    scale.steps.forEach((width, i) => expect(widthFromNumber(scale, String(i + 1))).toBe(width));
  });

  it("reads a decimal, with a point or a comma, between its two steps", () => {
    expect(widthFromNumber(PEN_SCALE, "4.5")).toBe(2.25);
    expect(widthFromNumber(PEN_SCALE, " 4,5 ")).toBe(2.25);
    expect(widthFromNumber(PEN_SCALE, "13")).toBe(MAX_PEN_WIDTH);
  });

  it("reads every number it shows back as that number", () => {
    for (let n = 10; n <= 130; n++) {
      const width = widthFromNumber(PEN_SCALE, String(n / 10));
      expect(width).not.toBeNull();
      expect(widthNumber(PEN_SCALE, width ?? 0)).toBe(String(n / 10));
    }
  });

  it("refuses what is not a number from 1 to the top, rather than clamping it", () => {
    for (const text of ["", "abc", "-1", "0", "0.9", "13.1", "1.2.3", "4 mm"]) {
      expect(widthFromNumber(PEN_SCALE, text)).toBeNull();
    }
    expect(widthFromNumber(ERASER_SCALE, "11")).toBeNull();
  });
});

describe("a width from before the steps", () => {
  it("stays as it is while the field still shows its number", () => {
    // 2.21 reads 4.4, which typed anew would be 2.2.
    expect(typedWidth(PEN_SCALE, "4.4", 2.21)).toBe(2.21);
    expect(typedWidth(PEN_SCALE, "5", 2.21)).toBe(2.5);
    expect(typedWidth(PEN_SCALE, "x", 2.21)).toBeNull();
  });

  it("is a stop of its own, so the knob rests on it", () => {
    expect(stepsWith(PEN_SCALE, 2.2).slice(3, 6)).toEqual([2, 2.2, 2.5]);
    expect(stepsWith(PEN_SCALE, 20)[10]).toBe(20);
    expect(stepsWith(PEN_SCALE, 3)).toEqual([...PEN_SCALE.steps]);
  });
});

describe("scales by tool", () => {
  it("gives every pen and shape outline the pens' scale, a laser its four", () => {
    for (const type of ["ball", "fountain", "brush", "calligraphy", "shape"]) {
      expect(scaleFor(type)).toBe(PEN_SCALE);
    }
    expect(scaleFor("laser").steps).toHaveLength(4);
  });

  it("reads highlighter ink on the page as the pen that wrote it", () => {
    const marker = [{ tool: "highlighter" }];
    const ink = 5 * SAVED_PEN_SCALE.highlighter;
    expect(widthNumber(inkScaleOf(marker), ink)).toBe(widthNumber(HIGHLIGHTER_SCALE, 5));
    expect(inkScaleOf([...marker, { tool: "pen" }])).toBe(PEN_SCALE);
    expect(inkScaleOf([])).toBe(PEN_SCALE);
  });
});
