import { describe, expect, it } from "vitest";
import { pinchDryTransform } from "../../src/canvas/dry-pinch";

const SCREEN = { width: 1000, height: 800 };
const OVERSCAN = { x: 150, y: 120 };

/** Painted dry view matching `planDry`'s convention: `originX + mx`, `scrollY - my / scale`. */
function painted(originX: number, scrollY: number, scale: number) {
  return {
    originX: originX + OVERSCAN.x,
    scrollY: scrollY - OVERSCAN.y / scale,
    scale,
  };
}

describe("pinchDryTransform", () => {
  it("maps layout points to exact screen pixels when zooming in about an anchor", () => {
    const s0 = 1;
    const shown = painted(0, 100, s0);
    // Zoom 2x about screen anchor (500, 400): layout point (500, 500) stays at (500, 400).
    const s1 = 2;
    const now = { originX: 500 - 500 * s1, scrollY: 500 - 400 / s1, scale: s1 };
    const t = pinchDryTransform(shown, now, SCREEN, OVERSCAN);
    expect(t).not.toBeNull();
    expect(t!.scale).toBeCloseTo(2, 6);
    // Verify layout point (500, 500) maps to screen (500, 400).
    const cx = 500 * shown.scale + shown.originX;
    const cy = (500 - shown.scrollY) * shown.scale;
    expect(-OVERSCAN.x + t!.x + cx * t!.scale).toBeCloseTo(500, 4);
    expect(-OVERSCAN.y + t!.y + cy * t!.scale).toBeCloseTo(400, 4);
  });

  it("allows pinching out while overscan still covers the viewport, then returns null at the edge", () => {
    const shown = painted(0, 500, 2);
    // Slight pinch-out about center (500, 400): overscan (150px / 120px) covers ~20% zoom-out.
    const sSmall = 1.75;
    const anchorLx = 500 / 2;
    const anchorLy = 500 + 400 / 2;
    const smallOut = {
      originX: 500 - anchorLx * sSmall,
      scrollY: anchorLy - 400 / sSmall,
      scale: sSmall,
    };
    expect(pinchDryTransform(shown, smallOut, SCREEN, OVERSCAN)).not.toBeNull();

    // Large pinch-out (2x -> 1x): scaled dry canvas is half size, cannot cover viewport.
    const sBig = 1.0;
    const bigOut = {
      originX: 500 - anchorLx * sBig,
      scrollY: anchorLy - 400 / sBig,
      scale: sBig,
    };
    expect(pinchDryTransform(shown, bigOut, SCREEN, OVERSCAN)).toBeNull();
  });

  it("returns null on invalid scales or empty screens", () => {
    const shown = painted(0, 0, 1);
    expect(
      pinchDryTransform(
        { ...shown, scale: 0 },
        { originX: 0, scrollY: 0, scale: 1 },
        SCREEN,
        OVERSCAN,
      ),
    ).toBeNull();
    expect(
      pinchDryTransform(shown, { originX: 0, scrollY: 0, scale: 0 }, SCREEN, OVERSCAN),
    ).toBeNull();
    expect(
      pinchDryTransform(
        shown,
        { originX: 0, scrollY: 0, scale: 1 },
        { width: 0, height: 800 },
        OVERSCAN,
      ),
    ).toBeNull();
  });
});
