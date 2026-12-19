import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => ({
  Menu: class {},
  Notice: class {},
  loadPrism: () => Promise.resolve(null),
}));

import { FOLD_ORDER, foldCount } from "../../src/view/note-bar-fold";
import { CODE_HIGHLIGHTS } from "../../src/view/note-code";

describe("the bar in a narrow pane", () => {
  it("puts away as few buttons as will do", () => {
    expect(foldCount(5, () => true)).toBe(0);
    expect(foldCount(5, (gone) => gone >= 3)).toBe(3);
    expect(foldCount(5, () => false)).toBe(5);
  });

  it("never puts away undo, the styles or the pen", () => {
    const folds: readonly string[] = FOLD_ORDER;
    for (const id of ["undo", "styles", "draw", "list", "more"]) expect(folds).not.toContain(id);
  });
});

describe("a code block's colours", () => {
  it("has a rule in the stylesheet for each", () => {
    const css = readFileSync("styles.css", "utf8");
    for (const name of CODE_HIGHLIGHTS) expect(css).toContain(`::highlight(${name})`);
  });
});
