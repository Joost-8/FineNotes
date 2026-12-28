import { describe, expect, it } from "vitest";
import {
  areaPixels,
  choosePlaying,
  holds,
  meet,
  playCost,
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
  it("meet where both are, or not at all", () => {
    expect(meet(box(0, 0, 10, 10), box(5, 6, 20, 20))).toEqual(box(5, 6, 10, 10));
    expect(meet(box(0, 0, 10, 10), box(10, 0, 20, 10))).toBeNull();
  });
  it("hold one another", () => {
    expect(holds(box(0, 0, 10, 10), box(0, 1, 10, 9))).toBe(true);
    expect(holds(box(0, 0, 10, 10), box(0, 1, 10.1, 9))).toBe(false);
  });
  it("stay on the page and near the view", () => {
    const page = { width: 800, height: 1000 };
    expect(playedArea(box(-50, 0, 700, 5000), page, box(0, 100, 400, 500))).toEqual(
      box(0, 0, 500, 600),
    );
    expect(playedArea(box(0, 900, 100, 1000), page, box(0, 0, 400, 400))).toBeNull();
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
  const at = (key: string, cost: number, asked = false, playing = false) => ({
    key,
    cost,
    asked,
    playing,
  });
  it("keeps within the budget: asked for first, then those playing, then in order", () => {
    const all = [at("a", 50), at("b", 50, false, true), at("c", 40, true), at("d", 10)];
    expect([...choosePlaying(all, 100)]).toEqual(["c", "b", "d"]);
  });
  it("leaves out one too large, and plays the rest", () => {
    expect([...choosePlaying([at("big", 500, true), at("a", 5)], 100)]).toEqual(["a"]);
  });
  it("counts the frames, the canvas and the file", () => {
    expect(playCost({ width: 10, height: 10 }, { w: 5, h: 2 }, 7)).toBe(2000 + 120 + 7);
  });
});
