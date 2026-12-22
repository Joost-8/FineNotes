/** `src/model/pen-widths.ts` — the pens' thinnest and widest, and the slider's nearest stop. */

import { describe, expect, it } from "vitest";
import {
  FINE_PEN_MIN,
  FINE_PEN_MIN_MM,
  MAX_PEN_MM,
  MAX_PEN_WIDTH,
  chosenWidth,
  nearestStop,
} from "../../src/model/pen-widths";
import { pageToMm } from "../../src/model/units";

describe("the pens' ends", () => {
  it("are 0.2 mm and 5 mm", () => {
    expect(pageToMm(FINE_PEN_MIN)).toBeCloseTo(FINE_PEN_MIN_MM, 2);
    expect(pageToMm(MAX_PEN_WIDTH)).toBeCloseTo(MAX_PEN_MM, 2);
  });
});

describe("nearestStop", () => {
  const stops = [FINE_PEN_MIN, 2, 2.5, 5, 12];
  it("finds a stop, or the closest one to a width set elsewhere", () => {
    expect(stops[nearestStop(stops, 5)]).toBe(5);
    expect(stops[nearestStop(stops, 0.5)]).toBe(FINE_PEN_MIN);
    expect(stops[nearestStop(stops, 40)]).toBe(12);
    expect(stops[nearestStop(stops, 2.6)]).toBe(2.5);
  });
});

describe("chosenWidth", () => {
  it("keeps the highlighter at its thinnest preset when the pen went thinner", () => {
    expect(chosenWidth(FINE_PEN_MIN, 2)).toBe(2);
    expect(chosenWidth(5, 2)).toBe(5);
    expect(chosenWidth(FINE_PEN_MIN, 0)).toBe(FINE_PEN_MIN);
  });
});
