import { describe, expect, it } from "vitest";
import {
  type FillPanelRoom,
  barLeft,
  chooseFillPanel,
  placeFillPanel,
} from "../../src/view/table-fill-place";

const SWATCHES = { height: 150, give: 0 };
const MIXER = { height: 440, give: 108 };
const at = (room: Partial<FillPanelRoom>): FillPanelRoom => ({
  top: 100,
  end: 800,
  barTop: 300,
  barHeight: 36,
  foot: 150,
  ...SWATCHES,
  ...room,
});
const shown = (room: FillPanelRoom): { from: number; to: number } => {
  const spot = placeFillPanel(room);
  const from = room.barTop + spot.top;
  return { from, to: from + room.height - spot.less };
};

describe("placeFillPanel", () => {
  it("goes above the bar where it fits", () => {
    expect(placeFillPanel(at({}))).toEqual({
      top: -156,
      less: 0,
      underTable: false,
      covers: false,
    });
  });

  it("goes below the table when there is no room above", () => {
    expect(placeFillPanel(at({ barTop: 180 }))).toEqual({
      top: 156,
      less: 0,
      underTable: true,
      covers: false,
    });
  });

  it("goes under the bar when the table fills the view, or the bar is under the cell", () => {
    expect(placeFillPanel(at({ barTop: 180, foot: 900 })).top).toBe(42);
    expect(placeFillPanel(at({ barTop: 180, foot: 0 }))).toEqual({
      top: 42,
      less: 0,
      underTable: false,
      covers: false,
    });
  });

  it("does not go where the keyboard is", () => {
    // The view ends at 800 without the keyboard: below the table would do.
    expect(placeFillPanel(at({ barTop: 180, end: 420 })).underTable).toBe(false);
    expect(shown(at({ barTop: 180, end: 420 })).to).toBeLessThanOrEqual(420);
  });

  it("lowers the colour square to fit rather than cover the bar", () => {
    const spot = placeFillPanel(at({ ...MIXER, barTop: 480 }));
    expect(spot).toEqual({ top: -374, less: 72, underTable: false, covers: false });
  });

  it("keeps the whole custom colour in sight at every place of the bar", () => {
    for (let barTop = 100; barTop <= 760; barTop += 20) {
      for (const foot of [0, 60, 150, 400]) {
        const { from, to } = shown(at({ ...MIXER, barTop, foot }));
        expect(from).toBeGreaterThanOrEqual(100);
        expect(to).toBeLessThanOrEqual(800);
      }
    }
  });

  it("keeps the foot in sight where not even the lowest one fits", () => {
    const room = at({ ...MIXER, end: 380 });
    expect(shown(room).to).toBe(374);
    expect(placeFillPanel(room).less).toBe(108);
  });
});

describe("chooseFillPanel", () => {
  // Measured on an iPad in landscape with its keyboard up (PR 629).
  const ipad = at({ ...MIXER, top: 149, end: 398, barTop: 197, foot: 130 });

  it("takes the low layout under the bar over an iPad's keyboard", () => {
    const spot = chooseFillPanel(ipad, () => 150);
    expect(spot).toEqual({ top: 42, less: 0, underTable: false, covers: false, low: true });
  });

  it("keeps the low layout whole in sight where it must cover the bar", () => {
    const spot = chooseFillPanel(ipad, () => 200);
    expect(spot).toMatchObject({ covers: true, low: true });
    expect(ipad.barTop + spot.top).toBeGreaterThanOrEqual(ipad.top);
    expect(ipad.barTop + spot.top + 200).toBeLessThanOrEqual(ipad.end);
  });

  it("does not ask for the low layout where the usual one has room", () => {
    const low = (): number => {
      throw new Error("measured for nothing");
    };
    expect(chooseFillPanel(at({}), low).low).toBe(false);
  });

  it("stays as it is where the view is too narrow", () => {
    expect(chooseFillPanel(ipad, () => null)).toMatchObject({ covers: true, low: false });
  });
});

describe("barLeft", () => {
  it("starts at the table, but keeps the bar's last button in sight", () => {
    expect(barLeft(200, 820, 457)).toBe(200);
    expect(barLeft(600, 820, 457)).toBe(355);
    expect(barLeft(-40, 820, 457)).toBe(0);
    expect(barLeft(200, 375, 457)).toBe(0);
  });

  it("goes with a table panned out of sight", () => {
    expect(barLeft(900, 820, 457)).toBe(900);
  });
});
