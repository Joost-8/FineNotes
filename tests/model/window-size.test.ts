import { describe, expect, it } from "vitest";
import { CALC_WINDOW_MIN } from "../../src/model/calculator-store";
import { rubber, settledPlace, sizingPlace } from "../../src/model/window-size";

const VIEW = { w: 1180, h: 740 };
const START = { x: 16, y: 64, w: 360, h: 660 };
const AUTO = { w: 360, h: 660 };

const size = (dx: number, dy: number) => sizingPlace(START, dx, dy, VIEW, CALC_WINDOW_MIN);
const settle = (place: typeof START) => settledPlace(place, AUTO, VIEW, CALC_WINDOW_MIN);

describe("a window sized by its corner", () => {
  it("is under the hand within its limits", () => {
    expect(size(40, -20)).toEqual({ x: 16, y: 64, w: 400, h: 640 });
  });

  it("gives way by a quarter past them, and settles within", () => {
    // 300 is the least width: 100 past it gives 25. The foot stops 8 above the view's.
    expect(size(-160, 80)).toEqual({ x: 16, y: 64, w: 275, h: 686 });
    expect(settle(size(-160, 80))).toEqual({ x: 16, y: 64, w: 300, h: 668 });
    expect(settle(size(60, -20))).toEqual({ x: 16, y: 64, w: 420, h: 640 });
  });

  it("takes the automatic size when near it", () => {
    expect(settle(size(12, -10))).toEqual(START);
  });

  it("never moves its top left", () => {
    const right = { x: 800, y: 40, w: 360, h: 600 };
    const wide = sizingPlace(right, 200, 0, VIEW, CALC_WINDOW_MIN);
    const rest = settledPlace(wide, AUTO, VIEW, CALC_WINDOW_MIN);
    expect([rest.x, rest.y, rest.w]).toEqual([800, 40, 372]);
  });

  it("keeps a minimised window's mark", () => {
    expect(settledPlace({ ...START, minimised: true }, AUTO, VIEW, CALC_WINDOW_MIN).minimised).toBe(
      true,
    );
  });

  it("gives way the same both ways", () => {
    expect([rubber(80, 100, 200), rubber(150, 100, 200), rubber(240, 100, 200)]).toEqual([
      95, 150, 210,
    ]);
  });
});
