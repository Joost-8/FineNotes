import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LassoPath } from "../../src/canvas/lasso";
import {
  type LassoDraft,
  LassoRejoinGate,
  REJOIN_MS,
  REJOIN_PX,
  canDeferLassoLift,
  rejoinsLassoLift,
} from "../../src/input/lasso-rejoin";

function draftOf(overrides: Partial<LassoDraft> = {}): LassoDraft {
  const box = { index: 0, id: "p1", x: 0, y: 0, width: 800, height: 1000 };
  const path = new LassoPath(box, 2);
  path.add({ x: 20, y: 20 });
  return {
    box,
    mode: "freehand",
    path,
    origin: { x: 20, y: 20 },
    to: { x: 100, y: 60 },
    held: false,
    pointerType: "pen",
    lines: [],
    space: null,
    boardSpace: null,
    ...overrides,
  };
}

describe("canDeferLassoLift", () => {
  it("defers pen lifts for freehand, rect, and lines when not held or inserting space", () => {
    for (const mode of ["freehand", "rect", "lines"] as const) {
      expect(
        canDeferLassoLift({
          pointerType: "pen",
          mode,
          held: false,
          hasSpace: false,
          hasBoardSpace: false,
        }),
      ).toBe(true);
    }
  });

  it("commits immediately for mouse, touch, unknown pointer, single, held, or space-insert", () => {
    expect(
      canDeferLassoLift({
        pointerType: "mouse",
        mode: "freehand",
        held: false,
        hasSpace: false,
        hasBoardSpace: false,
      }),
    ).toBe(false);
    expect(
      canDeferLassoLift({
        pointerType: "touch",
        mode: "freehand",
        held: false,
        hasSpace: false,
        hasBoardSpace: false,
      }),
    ).toBe(false);
    expect(
      canDeferLassoLift({
        mode: "freehand",
        held: false,
        hasSpace: false,
        hasBoardSpace: false,
      }),
    ).toBe(false);
    expect(
      canDeferLassoLift({
        pointerType: "pen",
        mode: "single",
        held: false,
        hasSpace: false,
        hasBoardSpace: false,
      }),
    ).toBe(false);
    expect(
      canDeferLassoLift({
        pointerType: "pen",
        mode: "freehand",
        held: true,
        hasSpace: false,
        hasBoardSpace: false,
      }),
    ).toBe(false);
    expect(
      canDeferLassoLift({
        pointerType: "pen",
        mode: "lines",
        held: false,
        hasSpace: true,
        hasBoardSpace: false,
      }),
    ).toBe(false);
    expect(
      canDeferLassoLift({
        pointerType: "pen",
        mode: "lines",
        held: false,
        hasSpace: false,
        hasBoardSpace: true,
      }),
    ).toBe(false);
  });
});

describe("rejoinsLassoLift", () => {
  const base = { t: 1000, boxIndex: 0, pageId: "p1", mode: "freehand" as const, x: 50, y: 60 };

  it("rejoins within REJOIN_MS and REJOIN_PX on the same page and mode", () => {
    expect(rejoinsLassoLift(base, { ...base, t: 1012, x: 54, y: 63 }, REJOIN_PX)).toBe(true);
    expect(rejoinsLassoLift(base, { ...base, t: 1000 + REJOIN_MS }, REJOIN_PX)).toBe(true);
  });

  it("rejects lifts past REJOIN_MS, past maxDistance, or on a different page/mode", () => {
    expect(rejoinsLassoLift(base, { ...base, t: 1000 + REJOIN_MS + 1 }, REJOIN_PX)).toBe(false);
    expect(rejoinsLassoLift(base, { ...base, t: 1010, x: 50 + REJOIN_PX + 1 }, REJOIN_PX)).toBe(
      false,
    );
    expect(rejoinsLassoLift(base, { ...base, t: 1010, boxIndex: 1 }, REJOIN_PX)).toBe(false);
    expect(rejoinsLassoLift(base, { ...base, t: 1010, pageId: "p2" }, REJOIN_PX)).toBe(false);
    expect(rejoinsLassoLift(base, { ...base, t: 1010, mode: "rect" }, REJOIN_PX)).toBe(false);
    expect(rejoinsLassoLift(base, { ...base, t: 990 }, REJOIN_PX)).toBe(false);
  });

  it("respects zoom-scaled maxDistance", () => {
    // At 4x zoom, 16 screen px = 4 page px.
    expect(rejoinsLassoLift(base, { ...base, t: 1010, x: 53 }, REJOIN_PX / 4)).toBe(true);
    expect(rejoinsLassoLift(base, { ...base, t: 1010, x: 56 }, REJOIN_PX / 4)).toBe(false);
  });
});

describe("LassoRejoinGate", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("commits a deferred pen lasso when REJOIN_MS expires without another pen-down", () => {
    let clock = 100;
    const gate = new LassoRejoinGate<LassoDraft>(undefined, undefined, () => clock);
    const expired: LassoDraft[] = [];
    const draft = draftOf();
    expect(gate.deferIfEligible(draft, "pen", "p1", (d) => expired.push(d))).toBe(true);
    expect(gate.hasPending).toBe(true);
    expect(expired).toEqual([]);
    clock += REJOIN_MS;
    vi.advanceTimersByTime(REJOIN_MS);
    expect(gate.hasPending).toBe(false);
    expect(expired).toEqual([draft]);
  });

  it("resumes a flickering pen lift and appends the new point without expiring", () => {
    let clock = 100;
    const gate = new LassoRejoinGate<LassoDraft>(undefined, undefined, () => clock);
    const expired: LassoDraft[] = [];
    const resumed: LassoDraft[] = [];
    const draft = draftOf();
    gate.deferIfEligible(draft, "pen", "p1", (d) => expired.push(d));
    clock = 115;
    const didRejoin = gate.tryRejoin(
      0,
      "p1",
      "freehand",
      "pen",
      { x: 104, y: 63 },
      REJOIN_PX,
      (d) => resumed.push(d),
      (d) => expired.push(d),
    );
    expect(didRejoin).toBe(true);
    expect(resumed).toEqual([draft]);
    expect(draft.to).toEqual({ x: 104, y: 63 });
    expect(draft.path.points.slice(-2)).toEqual([104, 63]);
    vi.advanceTimersByTime(REJOIN_MS * 2);
    expect(expired).toEqual([]);
  });

  it("expires the held draft immediately if the next pen-down lands too far away", () => {
    let clock = 100;
    const gate = new LassoRejoinGate<LassoDraft>(undefined, undefined, () => clock);
    const expired: LassoDraft[] = [];
    const draft = draftOf();
    gate.deferIfEligible(draft, "pen", "p1", (d) => expired.push(d));
    clock = 110;
    const didRejoin = gate.tryRejoin(
      0,
      "p1",
      "freehand",
      "pen",
      { x: 300, y: 300 },
      REJOIN_PX,
      () => undefined,
      (d) => expired.push(d),
    );
    expect(didRejoin).toBe(false);
    expect(expired).toEqual([draft]);
    expect(gate.hasPending).toBe(false);
  });

  it("expires the held draft instead of rejoining when the next pointer is mouse or touch", () => {
    let clock = 100;
    const gate = new LassoRejoinGate<LassoDraft>(undefined, undefined, () => clock);
    for (const nextPointer of ["mouse", "touch", undefined] as const) {
      const expired: LassoDraft[] = [];
      const resumed: LassoDraft[] = [];
      const draft = draftOf();
      gate.deferIfEligible(draft, "pen", "p1", (d) => expired.push(d));
      clock += 10;
      const didRejoin = gate.tryRejoin(
        0,
        "p1",
        "freehand",
        nextPointer,
        { x: 101, y: 61 },
        REJOIN_PX,
        (d) => resumed.push(d),
        (d) => expired.push(d),
      );
      expect(didRejoin).toBe(false);
      expect(resumed).toEqual([]);
      expect(expired).toEqual([draft]);
      expect(gate.hasPending).toBe(false);
    }
  });

  it("flushes or clears pending lifts and coalesces rAF draws", () => {
    const gate = new LassoRejoinGate<LassoDraft>();
    const expired: LassoDraft[] = [];
    const draft = draftOf();
    gate.deferIfEligible(draft, "pen", "p1", (d) => expired.push(d));
    gate.flush((d) => expired.push(d));
    expect(expired).toEqual([draft]);
    expect(gate.hasPending).toBe(false);

    // Coalesces multiple scheduleDraw calls into one rAF callback.
    const win = {
      requestAnimationFrame: vi.fn((_cb: () => void) => 7),
      cancelAnimationFrame: vi.fn(),
    };
    const draws = vi.fn();
    gate.scheduleDraw(win, draws);
    gate.scheduleDraw(win, draws);
    expect(win.requestAnimationFrame).toHaveBeenCalledTimes(1);
    expect(draws).not.toHaveBeenCalled();
    win.requestAnimationFrame.mock.calls[0]?.[0]?.();
    expect(draws).toHaveBeenCalledTimes(1);

    // cancelDraw and flushDraw handle queued frames.
    gate.scheduleDraw(win, draws);
    gate.cancelDraw(win);
    expect(win.cancelAnimationFrame).toHaveBeenCalledWith(7);
    expect(draws).toHaveBeenCalledTimes(1);

    gate.scheduleDraw(win, draws);
    gate.flushDraw(win, draws);
    expect(draws).toHaveBeenCalledTimes(2);

    // Falls back to synchronous draw when requestAnimationFrame is unavailable.
    gate.scheduleDraw(null, draws);
    expect(draws).toHaveBeenCalledTimes(3);

    // clear() cancels timer and queued draw without expiring.
    gate.deferIfEligible(draft, "pen", "p1", (d) => expired.push(d));
    gate.scheduleDraw(win, draws);
    expect(gate.clear(win)).toBe(true);
    expect(gate.clear(win)).toBe(false);
    vi.advanceTimersByTime(REJOIN_MS * 2);
    expect(expired).toHaveLength(1);
  });
});
