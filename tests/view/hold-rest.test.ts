import { describe, expect, it } from "vitest";
import { HoldRest, PICK_MS, REST_SLOP_PX } from "../../src/view/hold-rest";
import { HOLD_MS } from "../../src/view/page-drag-model";

describe("HoldRest", () => {
  it("picks only well after the lift, so a hold can lift and drag first", () => {
    expect(PICK_MS).toBeGreaterThan(HOLD_MS + 400);
  });

  it("is due PICK_MS after the press, counted from when it went down", () => {
    const rest = new HoldRest();
    rest.start(100, 100, 1000);
    expect(rest.dueIn(1000)).toBe(PICK_MS);
    expect(rest.dueIn(1000 + HOLD_MS)).toBe(PICK_MS - HOLD_MS);
    expect(rest.dueIn(1000 + PICK_MS + 50)).toBe(0);
  });

  it("allows a finger's tremble, and a real move makes it a drag for good", () => {
    const rest = new HoldRest();
    rest.start(100, 100, 0);
    rest.move(100 + REST_SLOP_PX, 100);
    expect(rest.resting).toBe(true);
    rest.move(100 + REST_SLOP_PX + 1, 100);
    expect(rest.resting).toBe(false);
    expect(rest.dueIn(10)).toBeNull();
    // Back where it started is still a drag.
    rest.move(100, 100);
    expect(rest.resting).toBe(false);
  });

  it("is nothing once stopped", () => {
    const rest = new HoldRest();
    rest.start(0, 0, 0);
    rest.stop();
    expect(rest.dueIn(0)).toBeNull();
  });
});
