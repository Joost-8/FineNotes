import { describe, expect, it } from "vitest";
import { syncedPens, usableSettings } from "../../src/model/synced-pens";

describe("syncedPens (#353)", () => {
  it("gives the pen in hand its own row from the synced inks", () => {
    const synced = syncedPens(
      {
        penInks: {
          ball: { color: "#123456", colors: ["#123456", "#abcdef"] },
          highlighter: { color: "#ffd43b" },
        },
        penColors: ["#000000"],
        recentColors: ["#abcdef"],
      },
      "ball",
    );
    expect(synced.penColors).toEqual(["#123456", "#abcdef"]);
    expect(synced.penInks.ball?.colors).toEqual(["#123456", "#abcdef"]);
    expect(synced.recentColors).toEqual(["#abcdef"]);
  });

  it("falls back to the shared row for a pen type without one", () => {
    const synced = syncedPens({ penInks: {}, penColors: ["#e03131", 7] }, "fountain");
    expect(synced.penColors).toEqual(["#e03131"]);
  });

  it("leaves the row to the palette when nothing was picked anywhere", () => {
    const synced = syncedPens({}, "fountain");
    expect(synced.penColors).toBeUndefined();
    expect(synced.penInks).toEqual({});
    expect(synced.recentColors).toEqual([]);
  });

  it("hands the bar a copy, not the settings' own array", () => {
    const colors = ["#123456"];
    const synced = syncedPens({ penInks: { ball: { color: "#123456", colors } } }, "ball");
    expect(synced.penColors).not.toBe(colors);
  });
});

describe("usableSettings", () => {
  it("takes a settings object", () => {
    expect(usableSettings({ defaultColor: "#1a1a1a" })).toBe(true);
  });

  it("skips what a half-written or empty file reads as", () => {
    expect(usableSettings(null)).toBe(false);
    expect(usableSettings(undefined)).toBe(false);
    expect(usableSettings({})).toBe(false);
    expect(usableSettings([])).toBe(false);
    expect(usableSettings("{")).toBe(false);
  });
});
