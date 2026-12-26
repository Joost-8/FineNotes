/** `src/input/finger-tap-action.ts`: what taps with two and three fingers do (discussion #522). */

import { describe, expect, it } from "vitest";
import {
  type FingerTaps,
  fingerTapActionOf,
  oneFingerTapActionOf,
  oneFingerTapCounts,
  storedDoubleTap,
  tapActionOf,
  tapModeOf,
  tapsToUndo,
  tapTool,
} from "../../src/input/finger-tap-action";

const taps = (once: FingerTaps["once"], twice: FingerTaps["twice"]): FingerTaps => ({
  once,
  twice,
});

describe("finger tap actions", () => {
  it("waits for a second tap only where it would do something else", () => {
    expect(tapModeOf(taps("none", "undo"), 2)).toBe("double");
    expect(tapModeOf(taps("undo", "undo"), 2)).toBe("single");
    expect(tapModeOf(taps("eraser", "none"), 2)).toBe("single");
    expect(tapModeOf(taps("eraser", "undo"), 2)).toBe("both");
  });

  it("redoes with three fingers, with as many taps as undo takes", () => {
    expect(tapModeOf(taps("undo", "eraser"), 3)).toBe("single");
    expect(tapModeOf(taps("eraser", "undo"), 3)).toBe("double");
    expect(tapActionOf(taps("eraser", "undo"), 3, 2)).toBe("redo");
    expect(tapActionOf(taps("none", "none"), 3, 2)).toBe("none");
    expect(tapActionOf(taps("eraser", "undo"), 2, 1)).toBe("eraser");
    expect(tapActionOf(taps("eraser", "undo"), 2, 2)).toBe("undo");
    expect(tapsToUndo(taps("eraser", "undo"))).toBe(2);
    expect(tapsToUndo(taps("undo", "undo"))).toBe(1);
    expect(tapsToUndo(taps("pen", "eraser"))).toBe(0);
  });

  it("takes a tool in hand, and the same tap goes back", () => {
    expect(tapTool("eraser", "text", "pen", "pen")).toBe("eraser");
    expect(tapTool("eraser", "eraser", "text", "pen")).toBe("text");
    expect(tapTool("eraser", "eraser", null, "highlighter")).toBe("highlighter");
    expect(tapTool("last", "select", "pen", "pen")).toBe("pen");
    expect(tapTool("last", "pen", null, "pen")).toBe("pen");
  });

  it("reads the old switch, and refuses what it does not know", () => {
    expect(storedDoubleTap({})).toBe("undo");
    expect(storedDoubleTap({ fingerTapUndo: false })).toBe("none");
    expect(storedDoubleTap({ fingerTapUndo: false, twoFingerDoubleTap: "eraser" })).toBe("eraser");
    expect(fingerTapActionOf("spin", "none")).toBe("none");
  });

  it("fits the page on a one-finger double tap unless told otherwise", () => {
    expect(oneFingerTapActionOf(undefined)).toBe("fit");
    expect(oneFingerTapActionOf("spin")).toBe("fit");
    expect(oneFingerTapActionOf("stylus")).toBe("stylus");
    expect(oneFingerTapActionOf("eraser")).toBe("eraser");
    // Two fingers never switch Stylus only: a writing hand comes down as two touches.
    expect(fingerTapActionOf("stylus", "none")).toBe("none");
  });

  it("takes no one-finger double tap but a fit from a hand settling after the pen", () => {
    const tap = (t: number, contact = 30) => ({ x: 0, y: 0, t, contact });
    const counts = (
      action: Parameters<typeof oneFingerTapCounts>[0],
      touch: number | null,
      seen = touch,
      wide = 30,
    ): boolean => oneFingerTapCounts(action, tap(5000), tap(5200, wide), { touch, seen });
    expect(counts("fit", 4900, 4900, 200)).toBe(true);
    expect(counts("undo", null)).toBe(true);
    expect(counts("eraser", 4900)).toBe(false);
    expect(counts("eraser", 5100)).toBe(false);
    expect(counts("eraser", 4400, 4900)).toBe(true);
    expect(counts("undo", null, null, 120)).toBe(false);
    // Stylus only waits for a hovering pen too, and longer.
    expect(counts("stylus", 3000, 4400)).toBe(false);
    expect(counts("stylus", 3000, 3400)).toBe(true);
  });
});
