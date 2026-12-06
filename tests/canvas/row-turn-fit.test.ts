import { describe, expect, it } from "vitest";
import { ROW_TURN_FIT_EPSILON, rowTurnFit } from "../../src/canvas/row-turn-fit";

describe("rowTurnFit", () => {
  it("at the floor, a page of another shape eases to its own fit", () => {
    expect(rowTurnFit({ zoom: 0.8, floor: 0.8, targetFloor: 0.5 })).toEqual({
      to: 0.5,
      holdFloor: 0.8,
      slotFloor: 0.5,
    });
    expect(rowTurnFit({ zoom: 0.5, floor: 0.5, targetFloor: 0.8 })).toEqual({
      to: 0.8,
      holdFloor: 0.8,
      slotFloor: 0.5,
    });
  });

  it("a page that fits at the same zoom needs no motion", () => {
    expect(rowTurnFit({ zoom: 0.8, floor: 0.8, targetFloor: 0.8 })).toBeNull();
    const near = 0.8 * (1 + ROW_TURN_FIT_EPSILON / 2);
    expect(rowTurnFit({ zoom: 0.8, floor: 0.8, targetFloor: near })).toBeNull();
  });

  it("zoomed in, a turn keeps the zoom", () => {
    expect(rowTurnFit({ zoom: 1.2, floor: 0.8, targetFloor: 0.5 })).toBeNull();
  });

  it("the zoom never rises above the floor the row holds while it moves", () => {
    for (const [floor, target] of [
      [0.8, 0.3],
      [0.3, 0.8],
      [1, 0.99],
    ]) {
      const fit = rowTurnFit({ zoom: floor, floor, targetFloor: target });
      if (!fit) throw new Error("no fit");
      expect(Math.max(floor, fit.to)).toBeLessThanOrEqual(fit.holdFloor);
      expect(Math.min(floor, fit.to)).toBeGreaterThanOrEqual(fit.slotFloor);
    }
  });

  it("a swipe during a turn eases on from where the zoom is, even to the same fit", () => {
    // A4 (0.8) to a slide (0.5), swiped on to the next A4 page at 0.6.
    expect(rowTurnFit({ zoom: 0.6, floor: 0.8, targetFloor: 0.8, turning: true })).toEqual({
      to: 0.8,
      holdFloor: 0.8,
      slotFloor: 0.6,
    });
    // Swiped on to another slide: the zoom still arrives at 0.5 by easing.
    expect(rowTurnFit({ zoom: 0.6, floor: 0.8, targetFloor: 0.5, turning: true })).toEqual({
      to: 0.5,
      holdFloor: 0.6,
      slotFloor: 0.5,
    });
  });

  it("nonsense in, nothing out", () => {
    expect(rowTurnFit({ zoom: Number.NaN, floor: 0.8, targetFloor: 0.5 })).toBeNull();
    expect(rowTurnFit({ zoom: 0.8, floor: 0, targetFloor: 0.5 })).toBeNull();
    expect(rowTurnFit({ zoom: 0.8, floor: 0.8, targetFloor: Infinity })).toBeNull();
  });
});
