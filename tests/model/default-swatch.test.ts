import { describe, expect, it } from "vitest";
import { PALETTE } from "../../src/constants";
import { penColorRow, pickPenColor, reservedPenColors } from "../../src/model/colors";
import {
  defaultSwatchSwap,
  newDefaultColor,
  pickedAfterNewDefault,
  withDefaultColor,
} from "../../src/model/default-swatch";

/** The reporter's row (#353): never edited, the default colour reserved. */
const reserved = reservedPenColors(["#1a1a1a"]);
const fill = PALETTE.filter((c) => c !== "#ffffff");
const row = penColorRow(reserved, undefined, fill);

describe("the default colour's swatch (#353)", () => {
  it("was not replaceable: a pick over black joined the end and black stayed", () => {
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

  it("is now: a pick over it becomes the default colour, in black's slot", () => {
    const fresh = newDefaultColor(reserved, "#FF00FF", "#1a1a1a");
    expect(fresh).toBe("#ff00ff");
    const now = withDefaultColor(reserved, fresh!);
    const kept = pickedAfterNewDefault(row, reserved.length, fresh!);
    const shown = penColorRow(now, kept, fill);
    expect(shown).toEqual(["#ff00ff", "#e03131", "#1971c2", "#2f9e44", "#f08c00"]);
  });

  it("does not bring a colour back twice when the pick was already in the row", () => {
    const kept = pickedAfterNewDefault(row, reserved.length, "#e03131");
    expect(penColorRow(withDefaultColor(reserved, "#e03131"), kept, fill)).toEqual([
      "#e03131",
      "#1971c2",
      "#2f9e44",
      "#f08c00",
    ]);
  });

  it("gives the bar the whole swap: the new default, its defined colours, its row", () => {
    expect(defaultSwatchSwap(row, ["#1a1a1a"], "#ff00ff", "#1a1a1a")).toEqual({
      color: "#ff00ff",
      defined: ["#ff00ff"],
      picked: ["#e03131", "#1971c2", "#2f9e44", "#f08c00"],
    });
    // With a custom colour, it keeps its slot after the new default.
    const withCustom = penColorRow(reservedPenColors(["#1a1a1a", "#00ff00"]), undefined, fill);
    expect(defaultSwatchSwap(withCustom, ["#1a1a1a", "#00ff00"], "#ff00ff", "#1a1a1a")).toEqual({
      color: "#ff00ff",
      defined: ["#ff00ff", "#00ff00"],
      picked: ["#e03131", "#1971c2", "#2f9e44"],
    });
    expect(defaultSwatchSwap(row, ["#1a1a1a"], "#ff00ff", "#e03131")).toBeNull();
    expect(defaultSwatchSwap(row, undefined, "#ff00ff", "#1a1a1a")).toBeNull();
  });

  it("leaves every other swatch to the row", () => {
    expect(newDefaultColor(reserved, "#ff00ff", "#e03131")).toBeNull();
    expect(newDefaultColor(reserved, "#ff00ff")).toBeNull();
    expect(newDefaultColor([], "#ff00ff", "#1a1a1a")).toBeNull();
  });

  it("changes nothing when the same colour is picked again, or no colour", () => {
    expect(newDefaultColor(reserved, "#1A1A1A", "#1a1a1a")).toBeNull();
    expect(newDefaultColor(reserved, "not a colour", "#1a1a1a")).toBeNull();
  });

  it("keeps the custom colours after it, once each", () => {
    expect(withDefaultColor(["#1a1a1a", "#ff00ff", "#00ff00"], "#ff00ff")).toEqual([
      "#ff00ff",
      "#00ff00",
    ]);
  });
});
