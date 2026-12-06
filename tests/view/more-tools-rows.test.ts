import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));

import { ROW_CARET_STRIP_PX, onRowCaret } from "../../src/view/more-tools-rows";

// A More tools row as the gallery draws it: 196 px wide from x 832.
const left = 832;
const right = 1028;

describe("onRowCaret", () => {
  it("is the finger-wide strip at the row's end", () => {
    expect(onRowCaret(left, right, right - 2)).toBe(true);
    expect(onRowCaret(left, right, right - ROW_CARET_STRIP_PX)).toBe(true);
    expect(onRowCaret(left, right, right - ROW_CARET_STRIP_PX - 1)).toBe(false);
    expect(onRowCaret(left, right, left + 20)).toBe(false);
  });

  it("is at the left end when the row runs right to left", () => {
    expect(onRowCaret(left, right, left + 10, true)).toBe(true);
    expect(onRowCaret(left, right, right - 10, true)).toBe(false);
  });

  it("never takes more than half of a narrow row", () => {
    expect(onRowCaret(0, 60, 25)).toBe(false);
    expect(onRowCaret(0, 60, 35)).toBe(true);
  });

  it("is nothing outside the row", () => {
    expect(onRowCaret(left, right, right + 4)).toBe(false);
    expect(onRowCaret(left, right, left - 4, true)).toBe(false);
  });
});
