/** Where Copy link stands in a selection's menu (src/view/copy-link-action.ts, discussion #571). */
import { describe, expect, it } from "vitest";
import { boundsContain, boundsUnion, padBounds, rectsBounds } from "../../src/canvas/bounds";
import { withCopyLink } from "../../src/view/copy-link-action";
import { type SelectionAction, barItems, menuLayout } from "../../src/view/selection-bar-model";

const action = (
  id: string,
  group: string,
  more: Partial<SelectionAction> = {},
): SelectionAction => ({
  id,
  icon: id,
  label: id,
  group,
  ...more,
});
const into = { label: "Turn into", icon: "shapes" };
const flip = action("flip-h", "flip", { segment: "Flip" });

/** The menu's rows top to bottom: ids, a segmented row's label, "-" for a divider. */
const rows = (actions: SelectionAction[]): string[] =>
  menuLayout(withCopyLink(actions, "Copy link", () => undefined)).rows.map((row) =>
    row.kind === "divider" ? "-" : row.kind === "action" ? row.action.id : row.label,
  );

describe("Copy link", () => {
  it("is the last plain row, above Flip", () => {
    const lasso = [
      action("cut", "edit", { menu: "tile" }),
      action("text", "turn", { submenu: into, menuGroup: "edit" }),
      action("correct", "edit"),
      action("beautify", "edit"),
      flip,
      action("delete", "edit", { bar: true, menu: "none" }),
      action("layer", "layer", {
        submenu: { label: "Move to layer", icon: "l" },
        menuGroup: "edit",
      }),
    ];
    expect(rows(lasso)).toEqual([
      "Turn into",
      "correct",
      "beautify",
      "Move to layer",
      "copy-link",
      "-",
      "Flip",
    ]);
  });

  it("comes after a link's own rows", () => {
    const linked = [
      action("correct", "edit"),
      action("open", "link"),
      action("unlink", "link"),
      flip,
    ];
    expect(rows(linked)).toEqual(["correct", "-", "open", "unlink", "copy-link", "-", "Flip"]);
  });

  it("is last under PDF text's menu, and not in the bar", () => {
    const text = [
      action("copy", "press", { bar: true, menu: "none" }),
      action("paste", "press"),
      action("text-here", "press-text"),
      action("comment-here", "press-text"),
    ];
    expect(rows(text)).toEqual(["paste", "-", "text-here", "comment-here", "copy-link"]);
    const bar = barItems(withCopyLink(text, "Copy link", () => undefined));
    expect(bar.map((item) => item.kind)).toEqual(["action", "more"]);
  });

  it("stands alone at the end of a menu of styles", () => {
    expect(rows([action("arrow", "style"), flip])).toEqual([
      "arrow",
      "-",
      "Flip",
      "-",
      "copy-link",
    ]);
  });
});

describe("boxes", () => {
  const a = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
  const b = { minX: 2, minY: 3, maxX: 4, maxY: 12 };

  it("hold, join, grow and gather", () => {
    expect(boundsContain(a, b)).toBe(false);
    expect(boundsContain(boundsUnion(a, b), b)).toBe(true);
    expect(padBounds(a, 2)).toEqual({ minX: -2, minY: -2, maxX: 12, maxY: 12 });
    expect(rectsBounds([])).toBeNull();
    expect(
      rectsBounds([
        { x: 1, y: 2, w: 3, h: 4 },
        { x: 0, y: 5, w: 1, h: 9 },
      ]),
    ).toEqual({ minX: 0, minY: 2, maxX: 4, maxY: 14 });
  });
});
