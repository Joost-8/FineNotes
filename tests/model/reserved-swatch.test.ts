import { describe, expect, it } from "vitest";
import { PALETTE } from "../../src/constants";
import { penColorRow, pickPenColor, reservedPenColors } from "../../src/model/colors";
import { reservedSwatchSwap } from "../../src/model/reserved-swatch";

const fill = PALETTE.filter((c) => c !== "#ffffff");
/** The reporter's row (#353): never edited, the default colour reserved. */
const defined = ["#1a1a1a"];
const reserved = reservedPenColors(defined);
const row = penColorRow(reserved, undefined, fill);

/** The row the bar shows after a swap. */
function shown(swap: { defined: string[]; picked: string[] }): string[] {
  return penColorRow(reservedPenColors(swap.defined), swap.picked, fill);
}

describe("reserved swatches (#353)", () => {
  it("were not replaceable: a pick over black joined the end and black stayed", () => {
    expect(row).toEqual(["#1a1a1a", "#e03131", "#1971c2", "#2f9e44", "#f08c00"]);
    const picked = pickPenColor(row, reserved.length, "#ff00ff", "#1a1a1a");
    expect([...reserved, ...picked]).toEqual([
      "#1a1a1a",
      "#e03131",
      "#1971c2",
      "#2f9e44",
      "#f08c00",
      "#ff00ff",
    ]);
  });

  it("are now: a pick over black becomes the default colour, in black's slot", () => {
    const swap = reservedSwatchSwap(row, defined, "#FF00FF", "#1a1a1a");
    expect(swap).toEqual({
      defined: ["#ff00ff"],
      picked: ["#e03131", "#1971c2", "#2f9e44", "#f08c00"],
    });
    expect(shown(swap!)).toEqual(["#ff00ff", "#e03131", "#1971c2", "#2f9e44", "#f08c00"]);
  });

  it("does not show a colour twice when the pick was already in the row", () => {
    const swap = reservedSwatchSwap(row, defined, "#e03131", "#1a1a1a");
    expect(shown(swap!)).toEqual(["#e03131", "#1971c2", "#2f9e44", "#f08c00"]);
  });

  it("replaces a custom colour in its own slot, the default colour kept", () => {
    const withCustom = ["#1a1a1a", "#00ff00", "#0000ff"];
    const custom = penColorRow(reservedPenColors(withCustom), undefined, fill);
    const swap = reservedSwatchSwap(custom, withCustom, "#ff00ff", "#00ff00");
    expect(swap?.defined).toEqual(["#1a1a1a", "#ff00ff", "#0000ff"]);
    expect(shown(swap!).slice(0, 3)).toEqual(["#1a1a1a", "#ff00ff", "#0000ff"]);
    expect(shown(swap!)).not.toContain("#00ff00");
  });

  it("drops the other slot when the pick is another reserved colour", () => {
    const withCustom = ["#1a1a1a", "#00ff00"];
    const custom = penColorRow(reservedPenColors(withCustom), undefined, fill);
    expect(reservedSwatchSwap(custom, withCustom, "#00ff00", "#1a1a1a")?.defined).toEqual([
      "#00ff00",
    ]);
  });

  it("keeps custom colours past what the row shows", () => {
    const many = ["#1a1a1a", "#000001", "#000002", "#000003", "#000004", "#000005"];
    const r = penColorRow(reservedPenColors(many), undefined, fill);
    expect(reservedSwatchSwap(r, many, "#ff00ff", "#000002")?.defined).toEqual([
      "#1a1a1a",
      "#000001",
      "#ff00ff",
      "#000003",
      "#000004",
      "#000005",
    ]);
  });

  it("leaves the row's own swatches, the same colour and bad input alone", () => {
    expect(reservedSwatchSwap(row, defined, "#ff00ff", "#e03131")).toBeNull();
    expect(reservedSwatchSwap(row, defined, "#ff00ff")).toBeNull();
    expect(reservedSwatchSwap(row, undefined, "#ff00ff", "#1a1a1a")).toBeNull();
    expect(reservedSwatchSwap(row, defined, "#1A1A1A", "#1a1a1a")).toBeNull();
    expect(reservedSwatchSwap(row, defined, "not a colour", "#1a1a1a")).toBeNull();
  });
});
