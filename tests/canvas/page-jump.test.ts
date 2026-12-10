import { describe, expect, it } from "vitest";
import { DISTANT_JUMP_PAGES, NEAR_JUMP_MS, planPageJump } from "../../src/canvas/page-jump";

describe("planPageJump", () => {
  it("returns instant when animate is false or already on the target page", () => {
    expect(planPageJump(10, 500, false)).toEqual({ kind: "instant", direction: 0 });
    expect(planPageJump(10, 10, true)).toEqual({ kind: "instant", direction: 0 });
  });

  it("glides smoothly for nearby pages (within DISTANT_JUMP_PAGES)", () => {
    expect(planPageJump(10, 11, true)).toEqual({
      kind: "glide",
      durationMs: NEAR_JUMP_MS,
      direction: 1,
    });
    expect(planPageJump(10, 10 + DISTANT_JUMP_PAGES, true)).toEqual({
      kind: "glide",
      durationMs: NEAR_JUMP_MS,
      direction: 1,
    });
    expect(planPageJump(10, 10 - DISTANT_JUMP_PAGES, true)).toEqual({
      kind: "glide",
      durationMs: NEAR_JUMP_MS,
      direction: -1,
    });
  });

  it("teleports with direction for distant pages instead of gliding through pages in between", () => {
    expect(planPageJump(10, 10 + DISTANT_JUMP_PAGES + 1, true)).toEqual({
      kind: "jump",
      direction: 1,
    });
    expect(planPageJump(705, 760, true)).toEqual({ kind: "jump", direction: 1 });
    expect(planPageJump(820, 705, true)).toEqual({ kind: "jump", direction: -1 });
  });
});
