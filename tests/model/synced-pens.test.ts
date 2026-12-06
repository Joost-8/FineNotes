import { describe, expect, it } from "vitest";
import {
  penSaveKeysOf,
  refillSettings,
  syncedPens,
  syncToolState,
  usableSettings,
} from "../../src/model/synced-pens";

describe("refillSettings", () => {
  it("keeps the same object, holding exactly the synced settings", () => {
    const held = { a: 1, gone: true, list: [1] } as Record<string, unknown>;
    const out = refillSettings(held, { a: 2, list: [2, 3], added: "x" } as Record<string, unknown>);
    expect(out).toBe(held);
    expect(held).toEqual({ a: 2, list: [2, 3], added: "x" });
  });

  it("refills a nested record in place, for whoever holds it (the API keys)", () => {
    const keys: Record<string, string> = { openai: "old", gone: "y" };
    const held = { apiKeys: keys };
    refillSettings(held, { apiKeys: { openai: "new" } });
    expect(held.apiKeys).toBe(keys);
    expect(keys).toEqual({ openai: "new" });
  });

  it("puts this device's waiting pen change over the synced file", () => {
    const held = { penColors: ["#111111"], lookStyle: "old" } as Record<string, unknown>;
    const local = penSaveKeysOf(held);
    refillSettings(held, { penColors: ["#ff00ff"], lookStyle: "synced" }, local);
    expect(held).toEqual({ penColors: ["#111111"], lookStyle: "synced" });
  });
});

describe("penSaveKeysOf", () => {
  it("takes only what the pen's save timer writes", () => {
    expect(
      penSaveKeysOf({ penInks: {}, widthPresets: { ball: [1] }, lastPen: null, lookStyle: "x" }),
    ).toEqual({ penInks: {}, widthPresets: { ball: [1] }, lastPen: null });
  });
});

describe("syncToolState", () => {
  const settings = { penInks: { ball: { color: "#123456", colors: ["#123456"] } } };

  it("brings the bar's whole-saved copies and colour rows up to the synced settings", () => {
    const state = {
      tool: "pen",
      widthPresets: { ball: [1] },
      penTypeOrder: ["ball"],
      color: "#000",
    };
    const fresh = {
      tool: "eraser",
      widthPresets: { ball: [2] },
      penTypeOrder: ["fountain", "ball"],
    };
    expect(syncToolState(state, fresh as typeof state, settings, "ball")).toBe(true);
    expect(state.widthPresets).toEqual({ ball: [2] });
    expect(state.penTypeOrder).toEqual(["fountain", "ball"]);
    expect((state as Record<string, unknown>).penColors).toEqual(["#123456"]);
    // What the user is doing here stays: the tool and the colour in hand.
    expect(state.tool).toBe("pen");
    expect(state.color).toBe("#000");
  });

  it("takes the pens put away on another device, so the next save keeps them (#403)", () => {
    const state = { tool: "pen", penTypesHidden: ["brush"] };
    const fresh = { tool: "pen", penTypesHidden: ["brush", "calligraphy"] };
    expect(syncToolState(state, fresh, settings, "ball")).toBe(true);
    expect(state.penTypesHidden).toEqual(["brush", "calligraphy"]);
  });

  it("leaves a bar alone when nothing it holds changed", () => {
    const state = { tool: "pen", widthPresets: { ball: [2] } };
    syncToolState(state, { ...state }, settings, "ball");
    expect(syncToolState(state, { ...state }, settings, "ball")).toBe(false);
  });
});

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
