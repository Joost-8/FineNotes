import { describe, expect, it } from "vitest";
import { boxDistance, gapBreaksLines, nearestBox } from "../../src/view/bar-drop";

// Customize toolbar on an upright iPad (820 px): the start and the tools on
// one line, the end on the next, as measured in the gallery.
const start = { left: 10, top: 58, right: 359, bottom: 120 };
const middle = { left: 363, top: 58, right: 765, bottom: 120 };
const end = { left: 566, top: 128, right: 810, bottom: 190 };
const zones = [start, middle, end];

describe("nearestBox", () => {
  it("takes the zone on the pointer's line, not one above or below it", () => {
    expect(nearestBox(zones, 700, 90)).toBe(1);
    expect(nearestBox(zones, 700, 160)).toBe(2);
    expect(nearestBox(zones, 100, 90)).toBe(0);
  });

  it("tells the tools from the end when both stand on the second line", () => {
    const wrapped = [start, { left: 10, top: 128, right: 460, bottom: 190 }, end];
    expect(nearestBox(wrapped, 300, 150)).toBe(1);
    expect(nearestBox(wrapped, 700, 150)).toBe(2);
  });

  it("takes the nearest of zones on one line", () => {
    const line = [start, middle, { left: 926, top: 58, right: 1170, bottom: 120 }];
    expect(nearestBox(line, 800, 140)).toBe(1);
    expect(nearestBox(line, 900, 140)).toBe(2);
    expect(nearestBox([], 0, 0)).toBe(-1);
  });
});

describe("boxDistance", () => {
  it("is 0 inside and straight-line outside", () => {
    expect(boxDistance(start, 20, 60)).toBe(0);
    expect(boxDistance(start, 362, 124)).toBe(5);
  });
});

describe("gapBreaksLines", () => {
  it("is false while every zone keeps its line and its room", () => {
    expect(gapBreaksLines(zones, zones, 820)).toBe(false);
  });

  it("is true when a zone changes line, leaves the bar or meets the next one", () => {
    const moved = [start, { left: 10, top: 128, right: 460, bottom: 190 }, end];
    expect(gapBreaksLines(zones, moved, 820)).toBe(true);
    expect(gapBreaksLines(zones, [start, { ...middle, right: 823 }, end], 820)).toBe(true);
    expect(gapBreaksLines(zones, [{ ...start, right: 407 }, middle, end], 820)).toBe(true);
  });
});
