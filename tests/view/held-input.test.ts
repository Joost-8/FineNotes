/** `src/view/held-input.ts`: where a late stroke was held, for the debug overlay (#427). */

import { afterEach, describe, expect, it, vi } from "vitest";
import { ArrivalGaps, HeldInput } from "../../src/view/held-input";

afterEach(() => vi.restoreAllMocks());

describe("ArrivalGaps", () => {
  it("counts a stroke's arrivals and its longest wait, the one before the lift included", () => {
    const gaps = new ArrivalGaps();
    gaps.start(100);
    gaps.add(108);
    gaps.add(130);
    expect(gaps.text()).toBe("2/22ms");
    gaps.close(700);
    expect(gaps.text()).toBe("2/570ms");
    gaps.start(1000);
    expect(gaps.text()).toBe("0/0ms");
  });
});

describe("HeldInput", () => {
  function setup(raw = true) {
    const heard = new Map<string, (event: unknown) => void>();
    let frame: (() => void) | null = null;
    const win = {
      requestAnimationFrame: (fn: () => void) => {
        frame = fn;
        return 1;
      },
      cancelAnimationFrame: () => {
        frame = null;
      },
    };
    const el = {
      ...(raw ? { onpointerrawupdate: null } : {}),
      ownerDocument: { defaultView: win },
      addEventListener: (type: string, fn: (event: unknown) => void) => heard.set(type, fn),
      removeEventListener: (type: string) => heard.delete(type),
    };
    let time = 0;
    vi.spyOn(performance, "now").mockImplementation(() => time);
    const held = new HeldInput(el as unknown as HTMLElement);
    const at = (
      t: number,
      type: string,
      pointerId = 1,
      pointerType = "pen",
      timeStamp = t,
    ): void => {
      time = t;
      if (type === "frame") frame?.();
      else heard.get(type)?.({ pointerId, pointerType, timeStamp });
    };
    return { held, at, heard, el };
  }

  it("tells a stroke held for a frame from one the page never heard of", () => {
    const { held, at } = setup();
    // Raw events all along, no frame before the lift.
    at(0, "pointerdown");
    for (let t = 5; t <= 600; t += 5) at(t, "pointerrawupdate");
    at(600, "pointerup");
    expect(held.line()).toBe("held raw=120/5ms frames=0/600ms late=0ms");
    // Frames all along, nothing raw before the lift.
    at(1000, "pointerdown");
    for (let t = 1016; t <= 1600; t += 16) at(t, "frame");
    at(1600, "pointerrawupdate");
    at(1600, "pointerup");
    expect(held.line()).toBe("held raw=1/600ms frames=37/16ms late=0ms");
  });

  it("shows a stroke held whole before the page by how late it came", () => {
    const { held, at } = setup();
    at(600, "pointerdown", 1, "pen", 0);
    at(601, "pointerrawupdate", 1, "pen", 300);
    at(602, "pointerup", 1, "pen", 598);
    expect(held.line()).toBe("held raw=1/1ms frames=0/2ms late=600ms");
  });

  it("says so where a browser has no raw events, and counts frames in the window it is in", () => {
    const { held, at, el } = setup(false);
    const requestAnimationFrame = vi.fn(() => 1);
    el.ownerDocument = { defaultView: { requestAnimationFrame, cancelAnimationFrame: () => {} } };
    at(0, "pointerdown");
    at(600, "pointerup");
    expect(held.line()).toBe("held raw=- frames=0/600ms late=0ms");
    expect(requestAnimationFrame).toHaveBeenCalledTimes(1);
  });

  it("leaves a finger and another pointer out, and lets go of the page", () => {
    const { held, at, heard } = setup();
    at(0, "pointerdown", 7, "touch");
    at(5, "pointerrawupdate", 7);
    expect(held.line()).toBe("held raw=0/0ms frames=0/0ms late=0ms");
    at(10, "pointerdown");
    at(12, "pointerrawupdate", 7);
    at(15, "pointerup", 7);
    expect(held.line()).toBe("held raw=0/0ms frames=0/0ms late=0ms");
    held.destroy();
    expect(heard.size).toBe(0);
  });
});
