/** The Cover tape tool's hold: a closed shape is filled, anything else stays freehand tape. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Stroke } from "../../src/model/document";
import type { SnapMode } from "../../src/settings-data";
import { TapeTool } from "../../src/view/tape-tool";

type Pt = { x: number; y: number };

function setUp(snapMode: SnapMode = "hold", tapeMode = "freehand") {
  const laid: Stroke[][] = [];
  const drawn: (readonly Stroke[])[] = [];
  const taps: Pt[] = [];
  const tool = new TapeTool<string>({
    settings: () => ({ tapeMode, tapeHeight: 40, tapeColor: "#e6d3a3", snapMode, curvature: 0.5 }),
    textAt: () => null,
    atFitZoom: (px) => px,
    zoom: () => 1,
    textSlop: 8,
    levelRise: 6,
    cancelFloor: 250,
    draw: (_, tapes) => drawn.push(tapes),
    lay: (_, tapes) => laid.push([...tapes]),
    tap: (_, at) => taps.push(at),
    now: () => Date.now(),
  });
  return { tool, laid, drawn, taps };
}

const circle = (r: number, part = 1): Pt[] =>
  Array.from({ length: 61 }, (_, i) => {
    const t = (i / 60) * 2 * Math.PI * part;
    return { x: 300 + r * Math.cos(t), y: 300 + r * Math.sin(t) };
  });
const last = (pts: Pt[]): Pt => pts[pts.length - 1];

function draw(tool: TapeTool<string>, pts: Pt[]): void {
  tool.down("p", pts[0]);
  for (const p of pts.slice(1)) {
    vi.advanceTimersByTime(8);
    tool.move("p", [p]);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a loop drawn with freehand tape", () => {
  it("is filled while the pen rests at its end, before it lifts", () => {
    const { tool, laid, drawn } = setUp();
    const pts = circle(100);
    draw(tool, pts);
    expect(last(drawn as never)).toMatchObject([{ size: 40 }]);
    vi.advanceTimersByTime(1000);
    expect((drawn[drawn.length - 1][0] as Stroke).size).toBeGreaterThan(100);
    tool.up("p", last(pts));
    expect(laid).toHaveLength(1);
    expect(laid[0]).toHaveLength(1);
    expect(laid[0][0].size).toBeGreaterThan(100);
    expect(laid[0][0].shape).toBeUndefined();
  });

  it("stays freehand tape when it is not held, not closed, or shapes are off", () => {
    const quick = setUp();
    draw(quick.tool, circle(100));
    quick.tool.up("p", last(circle(100)));
    const open = setUp();
    draw(open.tool, circle(100, 0.6));
    vi.advanceTimersByTime(3000);
    open.tool.up("p", last(circle(100, 0.6)));
    const off = setUp("disabled");
    draw(off.tool, circle(100));
    vi.advanceTimersByTime(3000);
    off.tool.up("p", last(circle(100)));
    for (const { laid } of [quick, open, off]) expect(laid[0][0].size).toBe(40);
  });

  it("is filled on lift where the pen makes shapes on lift", () => {
    const { tool, laid } = setUp("auto");
    draw(tool, circle(100));
    tool.up("p", last(circle(100)));
    expect(laid[0][0].size).toBeGreaterThan(100);
  });

  it("is filled when iOS cancels the still pen before the hold is up", () => {
    const { tool, laid } = setUp();
    draw(tool, circle(100));
    vi.advanceTimersByTime(300);
    tool.up("p", null);
    expect(laid[0][0].size).toBeGreaterThan(100);
  });

  it("grows with the pen while it is still held", () => {
    const { tool, laid } = setUp();
    draw(tool, circle(100));
    vi.advanceTimersByTime(1000);
    tool.move("p", [{ x: 500, y: 300 }]);
    tool.up("p", { x: 500, y: 300 });
    const xs = laid[0][0].pts.filter((_, i) => i % 3 === 0);
    expect(Math.max(...xs) + laid[0][0].size / 2).toBeCloseTo(520, -1);
  });
});

describe("rubbing to and fro", () => {
  it("is never read as a shape, held or not", () => {
    const pts: Pt[] = [];
    for (let row = 0; row < 5; row++) {
      for (let i = 0; i <= 20; i++) {
        pts.push({ x: 100 + (row % 2 ? 20 - i : i) * 15, y: 100 + row * 26 });
      }
    }
    const { tool, laid } = setUp();
    draw(tool, pts);
    vi.advanceTimersByTime(1500);
    tool.up("p", last(pts));
    expect(laid[0][0].size).toBe(40);
  });
});

describe("the tool's other ways out", () => {
  it("lays a straight strip however long the pen rests, and taps where it hardly moved", () => {
    const { tool, laid, taps } = setUp("hold", "straight");
    draw(tool, [
      { x: 100, y: 100 },
      { x: 300, y: 101 },
    ]);
    vi.advanceTimersByTime(2000);
    tool.up("p", { x: 300, y: 101 });
    expect(laid[0][0].pts).toHaveLength(6);
    tool.down("p", { x: 50, y: 50 });
    tool.up("p", { x: 51, y: 50 });
    expect(taps).toEqual([{ x: 50, y: 50 }]);
  });

  it("forgets a drag, its timer included", () => {
    const { tool, laid, drawn } = setUp();
    draw(tool, circle(100));
    tool.reset();
    const before = drawn.length;
    vi.advanceTimersByTime(3000);
    tool.up("p", { x: 1, y: 1 });
    expect(drawn).toHaveLength(before);
    expect(laid).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
