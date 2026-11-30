/** `src/model/saved-laser.ts` — a laser pointer kept as a saved pen (FineNotes#374). */

import { describe, expect, it } from "vitest";
import { LASER_WIDTH_PX } from "../../src/canvas/laser-trail";
import {
  LASER_DEFAULT_WIDTH,
  LASER_WIDTHS,
  isLaserPen,
  isLaserWidth,
  laserDraft,
  laserHolds,
  laserLook,
  laserWidthStop,
  savedLaserLabel,
} from "../../src/model/saved-laser";
import {
  type SavedPen,
  inkPenOf,
  newPenDraft,
  putSavedPen,
  samePen,
  savedPenLabel,
  savedPenOf,
  savedPensOf,
  withPenIds,
  withPenType,
} from "../../src/model/saved-pens";

const red: SavedPen = { type: "laser", color: "#ff3b30", size: 2.4, hold: true, id: "las1" };

describe("a saved laser in the saved pens' list", () => {
  it("reads back as it was saved, id and hold included", () => {
    expect(savedPenOf(JSON.parse(JSON.stringify(red)))).toEqual(red);
    const fades = { ...red, hold: false };
    expect(savedPenOf(fades)).toEqual(fades);
  });

  it("holds when saved without the flag", () => {
    const read = savedPenOf({ type: "laser", color: "#0A84FF", size: 3.6 });
    expect(read).toEqual({ type: "laser", color: "#0a84ff", size: 3.6, hold: true });
  });

  it("is refused with a width it cannot have, or a colour that is not one", () => {
    expect(savedPenOf({ ...red, size: 2 })).toBeNull();
    expect(savedPenOf({ ...red, size: "2.4" })).toBeNull();
    expect(savedPenOf({ ...red, color: "red" })).toBeNull();
  });

  it("keeps its place among the pens, and its id through withPenIds", () => {
    const pens = savedPensOf([{ type: "ball", color: "#1971c2", size: 2, id: "pen1" }, red]);
    expect(pens).toHaveLength(2);
    expect(withPenIds(pens)[1].id).toBe("las1");
  });

  it("is not the pen last written with", () => {
    expect(inkPenOf(red)).toBeNull();
    expect(inkPenOf({ type: "ball", color: "#1971c2", size: 2 })?.type).toBe("ball");
    expect(newPenDraft(red).type).toBe("laser");
  });
});

describe("telling lasers apart", () => {
  it("is the same laser only with the same hold", () => {
    expect(samePen(red, { ...red, id: "other" })).toBe(true);
    expect(samePen(red, { ...red, hold: false })).toBe(false);
    expect(samePen(red, { ...red, size: 3.6 })).toBe(false);
  });

  it("is never the same as a pen of the same colour and width", () => {
    expect(samePen(red, { type: "ball", color: red.color, size: red.size })).toBe(false);
  });

  it("is refused as a second copy of a saved laser", () => {
    expect(putSavedPen([red], { ...red, id: undefined }, null)).toBeNull();
    expect(putSavedPen([red], { ...red, hold: false }, null)).toHaveLength(2);
  });
});

describe("switching the dialog's type", () => {
  it("gives a pen made a laser the laser's default width, holding", () => {
    const pen = withPenType({ type: "ball", color: "#2f9e44", size: 0.8 }, "laser");
    expect(pen).toEqual({ type: "laser", color: "#2f9e44", size: LASER_DEFAULT_WIDTH, hold: true });
  });

  it("gives a laser made a pen the new pen's width and drops hold", () => {
    const pen = withPenType(red, "fountain");
    expect(pen).toEqual({ type: "fountain", color: red.color, size: 2, id: "las1" });
    expect("hold" in pen).toBe(false);
  });

  it("keeps a laser's own width and hold", () => {
    expect(withPenType({ ...red, size: 5.2, hold: false }, "laser")).toMatchObject({
      size: 5.2,
      hold: false,
    });
  });
});

describe("how a laser draws and is named", () => {
  const defaults = { color: "#ff3b30", width: LASER_DEFAULT_WIDTH, hold: true };

  it("draws the default laser with the settings' look", () => {
    expect(laserLook(null, defaults)).toBe(defaults);
    expect(laserLook(undefined, defaults)).toBe(defaults);
  });

  it("draws a saved laser with its own colour, width and hold", () => {
    const blue = { type: "laser" as const, color: "#0a84ff", size: 5.2, hold: false };
    expect(laserLook(blue, defaults)).toEqual({ color: "#0a84ff", width: 5.2, hold: false });
  });

  it("has the default laser's width among its widths, the same the page draws", () => {
    expect(LASER_DEFAULT_WIDTH).toBe(LASER_WIDTH_PX);
    expect(LASER_WIDTHS).toContain(LASER_DEFAULT_WIDTH);
    expect([...LASER_WIDTHS].sort((a, b) => a - b)).toEqual(LASER_WIDTHS);
    for (const w of LASER_WIDTHS) expect(isLaserWidth(w)).toBe(true);
    expect(isLaserWidth(2)).toBe(false);
  });

  it("finds the nearest width stop", () => {
    expect(laserWidthStop(1)).toBe(0);
    expect(laserWidthStop(2.5)).toBe(1);
    expect(laserWidthStop(9)).toBe(LASER_WIDTHS.length - 1);
  });

  it("is named by what its trail does", () => {
    expect(savedLaserLabel({ hold: true })).toBe("Laser pointer, holds");
    expect(savedPenLabel({ ...red, hold: false })).toBe("Laser pointer, fades");
  });

  it("starts a new saved laser from the default laser", () => {
    const draft = laserDraft("#34c759", false);
    expect(isLaserPen(draft)).toBe(true);
    expect(laserHolds(draft)).toBe(false);
    expect(draft.size).toBe(LASER_DEFAULT_WIDTH);
    expect(isLaserPen({ type: "ball" })).toBe(false);
    expect(isLaserPen(null)).toBe(false);
  });
});
