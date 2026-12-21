/**
 * An open curve edited by three points (src/ink/arc-edit.ts, FineNotes#556):
 * each end bends its own side, a dot both alike, and the curve can be made
 * the same on both sides.
 */
import { describe, expect, it } from "vitest";
import { arcHandlesAt, dragArc, evenSpot } from "../../src/ink/arc-edit";
import { arcPoints } from "../../src/ink/shape-geometry";
import {
  evenPoint,
  levelAnchor,
  movePoint,
  pointHandles,
  snapsToShapes,
} from "../../src/ink/shape-points";

const flat = (points: { x: number; y: number }[]): number[] =>
  points.flatMap((p) => [p.x, p.y, 0.5]);

/** How far the curve is from its own mirror image across the level line at `y`. */
function unevenness(pts: readonly number[], y: number): number {
  const n = pts.length / 3;
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const j = n - 1 - i;
    worst = Math.max(
      worst,
      Math.hypot(pts[i * 3] - pts[j * 3], pts[i * 3 + 1] - (2 * y - pts[j * 3 + 1])),
    );
  }
  return worst;
}

/** The sharpest turn between neighbouring samples, degrees. */
function sharpest(pts: readonly number[]): number {
  let worst = 0;
  for (let i = 3; i + 3 < pts.length; i += 3) {
    const a = Math.atan2(pts[i + 1] - pts[i - 2], pts[i] - pts[i - 3]);
    const b = Math.atan2(pts[i + 4] - pts[i + 1], pts[i + 3] - pts[i]);
    const d = Math.abs(b - a);
    worst = Math.max(worst, Math.min(d, 2 * Math.PI - d) * (180 / Math.PI));
  }
  return worst;
}

// A C opening to the right, drawn a little crooked: what #556's picture shows.
const crooked = flat(arcPoints(300, 300, 120, Math.PI * 0.45, Math.PI * 1.25));
// One the same on both sides of the level line at 300.
const even = flat(arcPoints(300, 300, 120, Math.PI * 0.4, Math.PI * 1.2));
const half = (pts: readonly number[], side: 0 | 1): number[] => {
  const n = pts.length / 3;
  const middle = Math.floor(n / 2) * 3;
  return side === 0 ? pts.slice(0, middle) : pts.slice(-middle);
};

describe("an open curve's three points", () => {
  it("has a ring on each end and in the middle, and a dot between", () => {
    const at = arcHandlesAt(crooked)!;
    expect(at).toHaveLength(10);
    expect(at.slice(0, 2)).toEqual(crooked.slice(0, 2));
    expect(at[8]).toBeCloseTo(crooked[crooked.length - 3], 6);
    expect(at[9]).toBeCloseTo(crooked[crooked.length - 2], 6);
    expect(arcHandlesAt([0, 0, 0.5, 5, 5, 0.5])).toBeNull();
    expect(arcHandlesAt(crooked.map((v, i) => (i === 0 ? NaN : v)))).toBeNull();
  });

  it("is an arc's own: a piece of another shape bends one stretch at a time", () => {
    expect(pointHandles("cloud", crooked)?.arc).toBeUndefined();
    expect(pointHandles("arc", crooked)?.arc).toBe(true);
  });

  it("the middle is the middle when the samples are even in number", () => {
    const pts = flat([-5, -3, -1, 1, 3, 5].map((y) => ({ x: y * y * 4, y: y * 20 })));
    const at = arcHandlesAt(pts)!;
    expect(at[5]).toBeCloseTo(0, 6);
  });

  it("an end moves its own side only: the middle, the other side and end stay to the digit", () => {
    for (const sweep of [90, 180, 230, 290]) {
      const pts = flat(arcPoints(300, 300, 120, 1, (sweep * Math.PI) / 180));
      const at = arcHandlesAt(pts)!;
      for (const [handle, still] of [
        [0, 1],
        [4, 0],
      ] as const) {
        const to = { x: at[handle * 2] + 90, y: at[handle * 2 + 1] - 40 };
        const next = dragArc(pts, at, handle, to);
        expect(half(next, still), `${sweep}°`).toEqual(half(pts, still));
        const now = arcHandlesAt(next)!;
        expect(now[handle * 2]).toBeCloseTo(to.x, 1);
        expect(now[handle * 2 + 1]).toBeCloseTo(to.y, 1);
        expect(now[4]).toBeCloseTo(at[4], 1);
        expect(now[5]).toBeCloseTo(at[5], 1);
      }
    }
  });

  it("the middle moves alone among the rings", () => {
    const at = arcHandlesAt(crooked)!;
    const next = dragArc(crooked, at, 2, { x: at[4] - 60, y: at[5] + 25 });
    const now = arcHandlesAt(next)!;
    for (const i of [0, 1, 8, 9]) expect(now[i]).toBeCloseTo(at[i], 1);
    expect(now[4]).toBeCloseTo(at[4] - 60, 0);
    expect(now[5]).toBeCloseTo(at[5] + 25, 0);
  });

  it("stays one smooth curve, with no corner at the middle", () => {
    const at = arcHandlesAt(even)!;
    const drawn = sharpest(even);
    for (const [handle, dx, dy] of [
      [0, 120, 60],
      [2, -80, 30],
      [1, -30, 20],
    ] as const) {
      const to = { x: at[handle * 2] + dx, y: at[handle * 2 + 1] + dy };
      expect(sharpest(dragArc(even, at, handle, to)), `handle ${handle}`).toBeLessThan(2.5 * drawn);
    }
  });

  it("makes a crooked curve the same on both sides", () => {
    let pts: number[] = crooked;
    for (const [handle, to] of [
      [0, { x: 420, y: 420 }],
      [4, { x: 420, y: 180 }],
      [2, { x: 200, y: 300 }],
    ] as const) {
      pts = dragArc(pts, arcHandlesAt(pts)!, handle, to);
    }
    const at = arcHandlesAt(pts)!;
    expect([at[0], at[1]]).toEqual([420, 420]);
    expect([at[8], at[9]]).toEqual([420, 180]);
    expect(at[4]).toBeCloseTo(200, 1);
    expect(at[5]).toBeCloseTo(300, 1);
    expect(unevenness(pts, 300)).toBeLessThan(0.05);
  });

  it("an end that settles takes after the other side, which stays to the digit", () => {
    const start = dragArc(crooked, arcHandlesAt(crooked)!, 0, { x: 420, y: 420 });
    const at = arcHandlesAt(start)!;
    const spot = evenSpot(at, 4, { x: at[0] + 3, y: 2 * at[5] - at[1] + 2 }, 1)!;
    const next = dragArc(start, at, 4, spot);
    expect(half(next, 0)).toEqual(half(start, 0));
    expect(unevenness(next, at[5])).toBeLessThan(0.05);
  });

  it("a dot moves both sides alike, the three rings staying, and it is still a curve", () => {
    const at = arcHandlesAt(even)!;
    for (const [handle, across] of [
      [1, 3],
      [3, 1],
    ]) {
      const to = { x: at[handle * 2] - 30, y: at[handle * 2 + 1] + (handle === 1 ? 20 : -20) };
      const next = movePoint("arc", even, pointHandles("arc", even)!, handle, to)!;
      expect(next.kind).toBe("arc");
      const now = arcHandlesAt(next.pts)!;
      expect(now[handle * 2]).toBeCloseTo(to.x, 1);
      expect(now[handle * 2 + 1]).toBeCloseTo(to.y, 1);
      expect(now[across * 2]).toBeCloseTo(to.x, 1);
      expect(now[across * 2 + 1]).toBeCloseTo(600 - to.y, 1);
      for (const i of [0, 1, 4, 5, 8, 9]) expect(now[i]).toBeCloseTo(at[i], 1);
      expect(unevenness(next.pts, 300)).toBeLessThan(0.05);
    }
  });

  it("a dot on an uneven curve moves the other side the mirrored way", () => {
    const at = arcHandlesAt(crooked)!;
    const next = arcHandlesAt(dragArc(crooked, at, 1, { x: at[2] - 30, y: at[3] }))!;
    expect(Math.hypot(next[6] - at[6], next[7] - at[7])).toBeCloseTo(30, 0);
    for (const i of [0, 1, 4, 5, 8, 9]) expect(next[i]).toBeCloseTo(at[i], 1);
  });

  it("goes through flat to the other side", () => {
    const at = arcHandlesAt(even)!;
    const chord = (at[0] + at[8]) / 2;
    const over = arcHandlesAt(dragArc(even, at, 2, { x: chord + 150, y: 300 }))!;
    expect(over[4]).toBeCloseTo(chord + 150, 0);
    expect(over[0]).toBeCloseTo(at[0], 1);
  });

  it("carries a nearly closed curve and a nearly flat one too", () => {
    for (const pts of [
      flat(arcPoints(300, 300, 100, 0.1, Math.PI * 2 - 0.2)),
      flat(Array.from({ length: 21 }, (_, i) => ({ x: i * 10, y: 0 }))),
    ]) {
      const at = arcHandlesAt(pts)!;
      const next = dragArc(pts, at, 4, { x: at[8] + 50, y: at[9] + 50 });
      expect(half(next, 0)).toEqual(half(pts, 0));
      expect(next.every(Number.isFinite)).toBe(true);
    }
  });
});

describe("snapping to even", () => {
  const at = [420, 420, 300, 400, 200, 310, 300, 200, 423, 176];

  it("an end goes straight across from the other", () => {
    const level = [420, 420, 0, 0, 200, 300, 0, 0, 423, 176];
    expect(evenSpot(level, 4, { x: 423, y: 176 }, 1)).toEqual({ x: 420, y: 180 });
    expect(evenSpot(level, 4, { x: 450, y: 176 }, 1)).toBeNull();
  });

  it("the middle goes as far from both ends", () => {
    const spot = evenSpot(at, 2, { x: 200, y: 301 }, 1)!;
    expect(Math.hypot(spot.x - 420, spot.y - 420)).toBeCloseTo(
      Math.hypot(spot.x - 423, spot.y - 176),
      6,
    );
    expect(evenSpot([5, 5, 0, 0, 9, 9, 0, 0, 5, 5], 2, { x: 9, y: 9 }, 1)).toBeNull();
  });

  it("makes both sides mirror images there, however crooked they were", () => {
    const from = arcHandlesAt(crooked)!;
    const spot = evenSpot(from, 4, { x: from[0] + 3, y: 2 * from[5] - from[1] - 3 }, 1)!;
    expect(spot).not.toBeNull();
    const next = dragArc(crooked, from, 4, spot);
    expect(unevenness(next, from[5])).toBeLessThan(0.05);
  });

  it("a dot goes where the pen is", () => {
    expect(evenSpot(at, 1, { x: 300, y: 400 }, 1)).toBeNull();
    const handles = pointHandles("arc", crooked)!;
    expect(snapsToShapes(handles, 1)).toBe(false);
    expect(snapsToShapes(handles, 2)).toBe(true);
    expect(levelAnchor(handles, 0)).toBeNull();
    expect(evenPoint(handles, 1, { x: 0, y: 0 }, 1)).toBeNull();
    const rect = pointHandles(
      "rect",
      flat([
        { x: 0, y: 0 },
        { x: 9, y: 0 },
        { x: 9, y: 9 },
        { x: 0, y: 9 },
        { x: 0, y: 0 },
      ]),
    )!;
    expect(evenPoint(rect, 1, { x: 0, y: 0 }, 1)).toBeNull();
  });
});
