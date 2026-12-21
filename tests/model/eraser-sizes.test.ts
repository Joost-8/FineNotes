import { describe, expect, it } from "vitest";
import { DEFAULT_ERASER_SIZE } from "../../src/constants";
import { clampEraserSize, ERASER_MAX_SIZE, ERASER_MIN_SIZE } from "../../src/model/eraser-sizes";

describe("clampEraserSize", () => {
  it("keeps a size inside the range unchanged", () => {
    expect(clampEraserSize(37)).toBe(37);
    expect(clampEraserSize(ERASER_MIN_SIZE)).toBe(ERASER_MIN_SIZE);
    expect(clampEraserSize(ERASER_MAX_SIZE)).toBe(ERASER_MAX_SIZE);
  });

  it("pulls a size outside the range to its nearest end", () => {
    expect(clampEraserSize(1)).toBe(ERASER_MIN_SIZE);
    expect(clampEraserSize(500)).toBe(ERASER_MAX_SIZE);
  });

  it("treats a missing or nonsense size as the default, not as the smallest", () => {
    expect(clampEraserSize(Number.NaN)).toBe(DEFAULT_ERASER_SIZE);
    expect(clampEraserSize(Infinity)).toBe(DEFAULT_ERASER_SIZE);
    expect(clampEraserSize(0)).toBe(DEFAULT_ERASER_SIZE);
    expect(clampEraserSize(-5)).toBe(DEFAULT_ERASER_SIZE);
  });
});
