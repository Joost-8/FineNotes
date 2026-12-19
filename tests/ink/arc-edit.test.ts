/**
 * An open curve edited by three points (src/ink/arc-edit.ts, FineNotes#556):
 * its rings carry the whole curve, so it can be made the same on both sides.
 */
import { describe, expect, it } from "vitest";
import { arcHandlesAt, dragArc, evenSpot } from "../../src/ink/arc-edit";
import { connectorHandles } from "../../src/ink/connector-edit";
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

// A C opening to the right, drawn a little crooked: what #556's picture shows.
const crooked = flat(arcPoints(300, 300, 120, Math.PI * 0.45, Math.PI * 1.25));

describe("an open curve's three points", () => {
  it("has a ring on each end and in the middle, and a dot between", () => {
    const at = arcHandlesAt(crooked)!;
    expect(at).toHaveLength(10);
    expect(at.slice(0, 2)).toEqual(crooked.slice(0, 2));
    expect(at[8]).toBeCloseTo(crooked[crooked.length - 3], 6);
    expect(at[9]).toBeCloseTo(crooked[crooked.length - 2], 6);
  });

  it("leaves a nearly closed curve, and pieces of other shapes, to the bend of one stretch", () => {
    const ring = flat(arcPoints(300, 300, 100, 0.1, Math.PI * 2 - 0.2));
    expect(arcHandlesAt(ring)).toBeNull();
    expect(pointHandles("arc", ring)?.curve).toBeDefined();
    expect(pointHandles("cloud", crooked)?.arc).toBeUndefined();
    expect(pointHandles("arc", crooked)?.arc).toBe(true);
    // The longest arc the recogniser makes is still carried whole.
    expect(arcHandlesAt(flat(arcPoints(300, 300, 100, 0, (Math.PI * 5) / 3)))).not.toBeNull();
  });

  it("the middle is the middle when the samples are even in number", () => {
    const pts = flat([-5, -3, -1, 1, 3, 5].map((y) => ({ x: y * y * 4, y: y * 20 })));
    const at = arcHandlesAt(pts)!;
    expect(at[5]).toBeCloseTo(0, 6);
  });

  it("makes a crooked curve the same on both sides", () => {
    let pts = crooked;
    for (const [handle, to] of [
      [0, { x: 420, y: 420 }],
      [4, { x: 420, y: 180 }],
      [2, { x: 200, y: 300 }],
    ] as const) {
      pts = dragArc(pts, arcHandlesAt(pts)!, handle, to)!.pts;
    }
    const at = arcHandlesAt(pts)!;
    expect([at[0], at[1]]).toEqual([420, 420]);
    expect([at[8], at[9]]).toEqual([420, 180]);
    expect(at[4]).toBeCloseTo(200, 1);
    expect(at[5]).toBeCloseTo(300, 1);
    expect(unevenness(pts, 300)).toBeLessThan(0.1);
  });

  it("keeps the other two rings where they are", () => {
    const at = arcHandlesAt(crooked)!;
    const next = arcHandlesAt(dragArc(crooked, at, 4, { x: 500, y: 90 })!.pts)!;
    for (const i of [0, 1, 4, 5]) expect(next[i]).toBeCloseTo(at[i], 1);
    expect(next[8]).toBeCloseTo(500, 1);
    expect(next[9]).toBeCloseTo(90, 1);
  });

  it("goes through flat to the other side, never stops there", () => {
    const at = arcHandlesAt(crooked)!;
    const onChord = { x: (at[0] + at[8]) / 2, y: (at[1] + at[9]) / 2 };
    expect(dragArc(crooked, at, 2, onChord)).toBeNull();
    expect(dragArc(crooked, at, 2, { x: onChord.x + 150, y: onChord.y })).not.toBeNull();
  });

  it("a dot gives it a bend of its own: a path through five points, barely moved", () => {
    const at = arcHandlesAt(crooked)!;
    const same = dragArc(crooked, at, 1, { x: at[2], y: at[3] })!;
    expect(same.bent).toBe(true);
    let off = 0;
    for (let i = 0; i < same.pts.length; i += 3) {
      off = Math.max(off, Math.abs(Math.hypot(same.pts[i] - 300, same.pts[i + 1] - 300) - 120));
    }
    expect(off).toBeLessThan(3); // 2% of its radius, over 225 degrees in four runs
    const bent = movePoint("arc", crooked, pointHandles("arc", crooked)!, 1, {
      x: at[2] + 40,
      y: at[3] + 30,
    })!;
    expect(bent.kind).toBe("path");
    expect(connectorHandles("path", bent.pts)!.knots).toHaveLength(5);
  });

  it("a curve too flat to carry keeps its evenly spaced handles", () => {
    const flatArc = flat(arcPoints(0, 10000, 10000, -Math.PI / 2, 0.02));
    expect(arcHandlesAt(flatArc)).toBeNull();
    expect(arcHandlesAt([0, 0, 0.5, 5, 5, 0.5])).toBeNull();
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
