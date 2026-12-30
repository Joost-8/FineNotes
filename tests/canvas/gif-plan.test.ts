import { describe, expect, it } from "vitest";
import {
  areaPixels,
  PLAY_BUDGET,
  choosePlaying,
  drawnCost,
  holds,
  meet,
  playCost,
  playLoad,
  playedArea,
  playedScale,
  plays,
} from "../../src/canvas/gif-plan";

const box = (minX: number, minY: number, maxX: number, maxY: number) => ({
  minX,
  minY,
  maxX,
  maxY,
});

describe("plays", () => {
  const normal = { setting: true, lessMotion: false, eink: false };
  it("follows the setting and the system until the reader says otherwise", () => {
    expect(plays(undefined, normal)).toBe(true);
    expect(plays(undefined, { ...normal, setting: false })).toBe(false);
    expect(plays(undefined, { ...normal, lessMotion: true })).toBe(false);
    expect(plays("pause", normal)).toBe(false);
    expect(plays("play", { ...normal, setting: false, lessMotion: true })).toBe(true);
  });
  it("never plays on e-ink", () => {
    expect(plays("play", { ...normal, eink: true })).toBe(false);
  });
});

describe("areas", () => {
  const page = { width: 800, height: 1000 };
  it("meet where both are, or not at all", () => {
    expect(meet(box(0, 0, 10, 10), box(5, 6, 20, 20))).toEqual(box(5, 6, 10, 10));
    expect(meet(box(0, 0, 10, 10), box(10, 0, 20, 10))).toBeNull();
  });
  it("hold one another", () => {
    expect(holds(box(0, 0, 10, 10), box(0, 1, 10, 9))).toBe(true);
    expect(holds(box(0, 0, 10, 10), box(0, 1, 10.1, 9))).toBe(false);
  });
  it("stay on the page and near the view", () => {
    expect(playedArea(box(-50, 0, 700, 5000), page, box(0, 100, 400, 500))).toEqual(
      box(0, 0, 500, 600),
    );
    expect(playedArea(box(0, 900, 100, 1000), page, box(0, 0, 400, 400))).toBeNull();
  });
  it("is all of a picture no larger than the view, so a scroll never makes it again", () => {
    expect(playedArea(box(0, 300, 300, 800), page, box(0, 0, 400, 400))).toEqual(
      box(0, 300, 300, 800),
    );
  });
  it("become the whole px they touch", () => {
    expect(areaPixels(box(1.2, 2, 3.1, 4), 2)).toEqual({ x: 2, y: 4, w: 5, h: 4 });
    // 0.1 * 30 is a hair over 3.
    expect(areaPixels(box(0, 0, 0.1, 0.1), 30)).toEqual({ x: 0, y: 0, w: 3, h: 3 });
  });
});

describe("playedScale", () => {
  const small = { width: 100, height: 50 };
  it("goes no finer than the picture's own pixels, unless ink lies over it", () => {
    expect(playedScale(3, small, { w: 200, h: 100 }, false)).toBe(0.5);
    expect(playedScale(3, small, { w: 200, h: 100 }, true)).toBe(3);
    expect(playedScale(0.25, small, { w: 200, h: 100 }, false)).toBe(0.25);
  });
});

describe("choosePlaying", () => {
  const at = (key: string, cost: number, asked = false, playing = false, drawn = 0) => ({
    key,
    path: key,
    cost,
    drawn,
    asked,
    playing,
  });
  it("keeps within the budget: asked for first, then those playing, then in order", () => {
    const all = [at("a", 50), at("b", 50, false, true), at("c", 40, true), at("d", 10)];
    expect([...choosePlaying(all, 100).keys]).toEqual(["c", "b", "d"]);
  });
  it("leaves out one too large, and plays the rest", () => {
    expect([...choosePlaying([at("big", 500, true), at("a", 5)], 100).keys]).toEqual(["a"]);
  });
  it("counts a file once for all its copies", () => {
    const copy = (key: string) => ({ ...at(key, 60, true), path: "one.gif" });
    expect(choosePlaying([copy("a"), copy("b"), at("c", 60)], 100).keys).toEqual(
      new Set(["a", "b"]),
    );
  });
  it("draws coarser, in steps, sooner than it stops", () => {
    const zoomed = (drawn: number) => choosePlaying([at("a", 20, false, true, drawn)], 100);
    expect(zoomed(80).detail).toBe(1);
    const { keys, detail } = zoomed(120);
    expect([keys.size, detail]).toEqual([1, 0.75]);
    expect(20 + 120 * detail * detail).toBeLessThanOrEqual(100);
    expect(zoomed(320)).toEqual({ keys: new Set(["a"]), detail: 0.5 });
    expect(zoomed(400).keys.size).toBe(0);
  });
  it("plays a page-wide GIF at 2x and 5x zoom on a 13-inch iPad", () => {
    for (const zoom of [2, 5]) {
      const scale = 2.6 * zoom;
      const page = { width: 1000, height: 1400 };
      const view = box(100, 100, 100 + 2732 / scale, 100 + 2048 / scale);
      const area = playedArea(box(0, 0, 1000, 563), page, view);
      const drawn = drawnCost(areaPixels(area!, scale), true);
      const one = { key: "a", path: "a", cost: playCost({ width: 800, height: 450 }, 5e6), drawn };
      const { keys, detail } = choosePlaying(
        [{ ...one, asked: false, playing: true }],
        PLAY_BUDGET,
      );
      expect(keys.size).toBe(1);
      expect(detail).toBeGreaterThan(0.6);
    }
  });
  it("counts the frames, the file and the canvases", () => {
    expect(playCost({ width: 10, height: 10 }, 7)).toBe(2000 + 7);
    expect([drawnCost({ w: 5, h: 2 }, false), drawnCost({ w: 5, h: 2 }, true)]).toEqual([40, 120]);
  });
});

describe("playLoad", () => {
  it("counts the script and a late timer, and forgets slowly", () => {
    expect(playLoad(0, 2, 20)).toBe(2);
    expect(playLoad(0, 2, 95)).toBe(72);
    expect(playLoad(72, 2, 0)).toBeCloseTo(64.8);
    expect(playLoad(0, 1400, 0)).toBe(100);
  });
});
