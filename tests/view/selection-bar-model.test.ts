/**
 * `src/view/selection-bar-model.ts` — what the selection's action bar and
 * its "…" menu show, and where the bar floats.
 */

import { describe, expect, it } from "vitest";
import {
  COMPACT_SWATCHES,
  type SelectionAction,
  actionsKey,
  barItems,
  compactSwatches,
  isEnabled,
  menuLayout,
  placeFloating,
  placePointPill,
} from "../../src/view/selection-bar-model";

function action(id: string, extra: Partial<SelectionAction> = {}): SelectionAction {
  return { id, icon: id, label: id, group: "edit", ...extra };
}

const ids = (items: ReadonlyArray<{ kind: string; action?: SelectionAction }>): string[] =>
  items.map((item) => (item.kind === "action" ? (item.action?.id ?? "?") : item.kind));

describe("barItems", () => {
  it("shows today's bar: Duplicate, Delete, then …", () => {
    const items = barItems([
      action("duplicate", { bar: true }),
      action("delete", { bar: true, destructive: true }),
      action("colour", { group: "style", swatches: { colors: [], current: null, pick: () => {} } }),
    ]);
    expect(ids(items)).toEqual(["duplicate", "delete", "more"]);
  });

  it("puts a divider between groups, in first-seen order, and none around empty groups", () => {
    const items = barItems([
      action("crop", { group: "image", bar: true }),
      action("copy", { group: "clipboard", menu: "row" }),
      action("cut", { group: "edit", bar: true }),
      action("delete", { group: "edit", bar: true }),
      action("front", { group: "order", bar: true, menu: "tile" }),
    ]);
    expect(ids(items)).toEqual(["crop", "divider", "cut", "delete", "divider", "front", "more"]);
  });

  it("leaves out … when nothing goes in the menu", () => {
    expect(ids(barItems([action("delete", { bar: true, menu: "none" })]))).toEqual(["delete"]);
    expect(barItems([])).toEqual([]);
  });

  it("puts colours asked for in the bar there as one disc, and leaves the rest to the menu", () => {
    const swatches = { colors: ["#000"], current: null, pick: () => {} };
    expect(ids(barItems([action("colour", { bar: true, swatches, menu: "none" })]))).toEqual([
      "colour",
    ]);
    expect(ids(barItems([action("note-colour", { swatches })]))).toEqual(["more"]);
  });
});

describe("menuLayout", () => {
  it("puts tiles across the top and rows below, grouped by dividers", () => {
    const swatches = { colors: ["#000"], current: null, pick: () => {} };
    const layout = menuLayout([
      action("cut", { group: "a", menu: "tile" }),
      action("front", { group: "a", menu: "tile" }),
      action("copy", { group: "b" }),
      action("duplicate", { group: "b", bar: true }),
      action("delete", { group: "b", bar: true, menu: "none" }),
      action("colour", { group: "c", swatches }),
      action("lock", { group: "d", enabled: false }),
    ]);
    expect(layout.tiles.map((a) => a.id)).toEqual(["cut", "front"]);
    expect(ids(layout.rows)).toEqual(["copy", "duplicate", "divider", "colour", "divider", "lock"]);
  });

  it("groups a row by its menu group when it has one (a picture's bar and menu)", () => {
    const actions = [
      action("crop", { group: "image", bar: true, menu: "none" }),
      action("cut", { bar: true, menu: "tile" }),
      action("front", { menu: "tile" }),
      action("copy"),
      action("duplicate", { bar: true }),
      action("lock"),
      action("crop-image", { group: "crop" }),
      action("delete", { bar: true, destructive: true, menuGroup: "delete" }),
    ];
    expect(ids(barItems(actions))).toEqual([
      "crop",
      "divider",
      "cut",
      "duplicate",
      "delete",
      "more",
    ]);
    const layout = menuLayout(actions);
    expect(layout.tiles.map((a) => a.id)).toEqual(["cut", "front"]);
    expect(ids(layout.rows)).toEqual([
      "copy",
      "duplicate",
      "lock",
      "divider",
      "crop-image",
      "divider",
      "delete",
    ]);
    const moved = actions.map((a) => (a.id === "delete" ? { ...a, menuGroup: undefined } : a));
    expect(actionsKey(moved)).not.toBe(actionsKey(actions));
  });

  it("keeps swatches out of the tile strip", () => {
    const swatches = { colors: ["#000"], current: null, pick: () => {} };
    expect(menuLayout([action("colour", { menu: "tile", swatches })]).tiles).toEqual([]);
  });

  it("folds a segment's entries into one row where the first of them stands", () => {
    const layout = menuLayout([
      action("copy"),
      action("fill-none", { group: "style", segment: "Fill" }),
      action("line-solid", { group: "style", segment: "Line" }),
      action("fill-soft", { group: "style", segment: "Fill" }),
      action("delete", { group: "delete" }),
    ]);
    expect(
      layout.rows.map((row) =>
        row.kind === "segments"
          ? `${row.label}:${row.actions.map((a) => a.id).join(",")}`
          : row.kind === "action"
            ? row.action.id
            : row.kind,
      ),
    ).toEqual([
      "copy",
      "divider",
      "Fill:fill-none,fill-soft",
      "Line:line-solid",
      "divider",
      "delete",
    ]);
  });

  it("gathers a submenu's entries behind one row, and leaves tiles alone", () => {
    const turn = { label: "Turn into", icon: "wand" };
    const layout = menuLayout([
      action("cut", { menu: "tile" }),
      action("task", { group: "turn", submenu: turn }),
      action("copy-text"),
      action("link", { group: "turn", submenu: turn }),
    ]);
    expect(layout.tiles.map((a) => a.id)).toEqual(["cut"]);
    const sub = layout.rows.find((row) => row.kind === "submenu");
    expect(sub?.kind === "submenu" && sub.actions.map((a) => a.id)).toEqual(["task", "link"]);
    expect(layout.rows.filter((row) => row.kind === "submenu")).toHaveLength(1);
  });

  it("keeps a submenu entry out of the segments, and a swatch row out of both", () => {
    const swatches = { colors: ["#000"], current: null, pick: () => {} };
    const layout = menuLayout([
      action("colour", { swatches, segment: "Colour" }),
      action("task", { segment: "X", submenu: { label: "Turn into", icon: "wand" } }),
    ]);
    expect(layout.rows.map((row) => row.kind)).toEqual(["action", "submenu"]);
  });
});

describe("actionsKey", () => {
  it("changes when anything drawn changes, and only then", () => {
    const run = (): void => {};
    const a = [action("delete", { bar: true, run })];
    expect(actionsKey(a)).toBe(actionsKey([action("delete", { bar: true, run: () => {} })]));
    expect(actionsKey(a)).not.toBe(actionsKey([action("delete", { bar: true, enabled: false })]));
    expect(actionsKey(a)).not.toBe(actionsKey([action("delete", { bar: false })]));
    const pick = (): void => {};
    const red = [action("colour", { swatches: { colors: ["#f00"], current: "#f00", pick } })];
    const none = [action("colour", { swatches: { colors: ["#f00"], current: null, pick } })];
    expect(actionsKey(red)).not.toBe(actionsKey(none));
    // A segment or submenu stays open while it is used: a changed check must redraw it.
    expect(actionsKey([action("a", { checked: true })])).not.toBe(
      actionsKey([action("a", { checked: false })]),
    );
    expect(actionsKey([action("a", { segment: "Fill" })])).not.toBe(actionsKey([action("a")]));
  });

  it("reads enabled as on unless it is false", () => {
    expect(isEnabled(action("a"))).toBe(true);
    expect(isEnabled(action("a", { enabled: true }))).toBe(true);
    expect(isEnabled(action("a", { enabled: false }))).toBe(false);
  });
});

describe("placeFloating", () => {
  const visible = { minX: 0, minY: 0, maxX: 1000, maxY: 800 };
  const size = { w: 200, h: 50 };
  const opts = { gap: 10, margin: 8 };

  it("floats centred above the anchor", () => {
    const at = placeFloating({ minX: 400, minY: 300, maxX: 600, maxY: 400 }, size, visible, opts);
    expect(at).toEqual({ x: 400, y: 240, below: false });
  });

  it("keeps clear of a handle above the anchor", () => {
    const at = placeFloating({ minX: 400, minY: 300, maxX: 600, maxY: 400 }, size, visible, {
      ...opts,
      clearAbove: 60,
    });
    expect(at.y).toBe(180);
  });

  it("flips below when there is no room above", () => {
    const at = placeFloating({ minX: 400, minY: 40, maxX: 600, maxY: 400 }, size, visible, {
      ...opts,
      clearBelow: 5,
    });
    expect(at).toEqual({ x: 400, y: 415, below: true });
  });

  it("pins itself on screen when the anchor fills it", () => {
    const at = placeFloating(
      { minX: -50, minY: -100, maxX: 1200, maxY: 1000 },
      size,
      visible,
      opts,
    );
    expect(at).toEqual({ x: 475, y: 8, below: false });
  });

  it("slides sideways to stay on screen", () => {
    expect(placeFloating({ minX: 0, minY: 300, maxX: 20, maxY: 320 }, size, visible, opts).x).toBe(
      8,
    );
    expect(
      placeFloating({ minX: 980, minY: 300, maxX: 1000, maxY: 320 }, size, visible, opts).x,
    ).toBe(792);
    // Wider than the screen: pinned to the left margin.
    expect(
      placeFloating(
        { minX: 400, minY: 300, maxX: 600, maxY: 320 },
        { w: 2000, h: 50 },
        visible,
        opts,
      ).x,
    ).toBe(8);
  });

  it("can prefer below, as a menu dropping from its button does", () => {
    const anchor = { minX: 480, minY: 100, maxX: 520, maxY: 140 };
    const menu = { w: 240, h: 300 };
    expect(placeFloating(anchor, menu, visible, { ...opts, prefer: "below" })).toEqual({
      x: 380,
      y: 150,
      below: true,
    });
    const low = { minX: 480, minY: 600, maxX: 520, maxY: 640 };
    expect(placeFloating(low, menu, visible, { ...opts, prefer: "below" })).toEqual({
      x: 380,
      y: 290,
      below: false,
    });
    // No room either side: pinned inside, still on the preferred side.
    const tall = { w: 240, h: 700 };
    expect(placeFloating(low, tall, visible, { ...opts, prefer: "below" })).toEqual({
      x: 380,
      y: 92,
      below: true,
    });
  });
});

describe("placePointPill", () => {
  const visible = { minX: 0, minY: 0, maxX: 1000, maxY: 800 };
  const size = { w: 88, h: 48 };
  const opts = { offset: 10, margin: 8 };

  it("places down-right of the pen lift when it fits", () => {
    expect(placePointPill({ x: 300, y: 200 }, size, visible, opts)).toEqual({ x: 310, y: 210 });
  });

  it("flips left and clamps when near the right edge", () => {
    expect(placePointPill({ x: 950, y: 200 }, size, visible, opts)).toEqual({ x: 852, y: 210 });
    expect(placePointPill({ x: 1020, y: 200 }, size, visible, opts)).toEqual({ x: 904, y: 210 });
  });

  it("flips above and clamps when near the bottom edge or corner", () => {
    expect(placePointPill({ x: 960, y: 770 }, size, visible, opts)).toEqual({ x: 862, y: 712 });
    expect(placePointPill({ x: 995, y: 795 }, size, visible, opts)).toEqual({ x: 897, y: 737 });
  });

  it("clamps to the top-left margin when lifted near or past the top-left corner", () => {
    expect(placePointPill({ x: -20, y: -20 }, size, visible, opts)).toEqual({ x: 8, y: 8 });
  });
});

describe("the lasso menu's colour row", () => {
  const colors = [
    "#111",
    "#e03131",
    "#2f9e44",
    "#1971c2",
    "#f08c00",
    "#9c36b5",
    "#ff00aa",
    "#00ccaa",
  ];

  it("shows one line of colours before its chevron", () => {
    const shown = compactSwatches(colors, null);
    expect([...shown]).toEqual(colors.slice(0, COMPACT_SWATCHES));
  });

  it("keeps the selection's own colour in view when it is further along", () => {
    const shown = compactSwatches(colors, "#00CCAA".toLowerCase());
    expect(shown.size).toBe(COMPACT_SWATCHES);
    expect(shown.has("#00ccaa")).toBe(true);
    expect(shown.has(colors[COMPACT_SWATCHES - 1])).toBe(false);
    expect([...compactSwatches(colors, "#e03131")]).toEqual(colors.slice(0, COMPACT_SWATCHES));
    expect([...compactSwatches(["#111"], null)]).toEqual(["#111"]);
  });
});
