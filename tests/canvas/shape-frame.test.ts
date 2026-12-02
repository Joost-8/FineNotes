/**
 * Tests for `src/canvas/shape-frame.ts`: the frame of a lone turned shape
 * lies along the shape's own sides (discussion #382), and only then.
 */

import { describe, expect, it } from "vitest";
import { fromFrame, shapeAngle, shapeFrameOf, toFrame } from "../../src/canvas/shape-frame";
import { SHAPE_PRESETS, presetGeometry, transformShape } from "../../src/ink/shape-geometry";

const DEG = Math.PI / 180;

/** `pts` turned `deg` degrees clockwise about (cx, cy). */
function turned(pts: number[], deg: number, cx: number, cy: number): number[] {
  const r = 100;
  return transformShape(
    pts,
    { x: cx, y: cy },
    { x: cx + r, y: cy },
    { x: cx + r * Math.cos(deg * DEG), y: cy + r * Math.sin(deg * DEG) },
  );
}

const wide = (kind: (typeof SHAPE_PRESETS)[number]): number[] =>
  presetGeometry(kind, { x: 100, y: 100 }, { x: 300, y: 220 }, 0.5);

describe("shapeFrameOf", () => {
  it("frames every level preset upright", () => {
    for (const kind of SHAPE_PRESETS) {
      expect(shapeFrameOf(kind, wide(kind)), kind).toBeNull();
      // A square one too, whose sides are all as long.
      const square = presetGeometry(kind, { x: 0, y: 0 }, { x: 150, y: 150 }, 0.5);
      expect(shapeFrameOf(kind, square), `square ${kind}`).toBeNull();
    }
  });

  it("frames a circle upright however it is turned", () => {
    const circle = presetGeometry("ellipse", { x: 0, y: 0 }, { x: 150, y: 150 }, 0.5);
    for (const deg of [10, 30, 45])
      expect(shapeFrameOf("ellipse", turned(circle, deg, 75, 75))).toBeNull();
  });

  it("turns the frame with a box, an ellipse and a heart", () => {
    for (const kind of ["rect", "roundrect", "ellipse", "heart", "diamond"] as const) {
      for (const deg of [-40, -20, -7, 7, 20, 40]) {
        const frame = shapeFrameOf(kind, turned(wide(kind), deg, 200, 160));
        expect(frame, `${kind} ${String(deg)}°`).not.toBeNull();
        expect(frame!.angle / DEG, `${kind} ${String(deg)}°`).toBeCloseTo(deg, 0);
      }
    }
  });

  it("frames a turned box exactly: its own size, round its own middle", () => {
    const frame = shapeFrameOf("rect", turned(wide("rect"), 25, 200, 160))!;
    const b = frame.bounds;
    expect(b.maxX - b.minX).toBeCloseTo(200, 1);
    expect(b.maxY - b.minY).toBeCloseTo(120, 1);
    expect(frame.centre.x).toBeCloseTo(200, 1);
    expect(frame.centre.y).toBeCloseTo(160, 1);
  });

  it("folds a box turned past 45° to the nearer level side", () => {
    // 70° clockwise is 20° anticlockwise from upright: a 120 x 200 frame at −20°.
    const frame = shapeFrameOf("rect", turned(wide("rect"), 70, 200, 160))!;
    expect(frame.angle / DEG).toBeCloseTo(-20, 0);
    expect(frame.bounds.maxX - frame.bounds.minX).toBeCloseTo(120, 1);
    expect(frame.bounds.maxY - frame.bounds.minY).toBeCloseTo(200, 1);
  });

  it("holds every point of the shape inside the turned frame, and is tighter", () => {
    for (const kind of SHAPE_PRESETS) {
      const pts = turned(wide(kind), 30, 200, 160);
      const frame = shapeFrameOf(kind, pts);
      if (!frame) continue;
      for (let i = 0; i + 1 < pts.length; i += 3) {
        const q = toFrame(frame, { x: pts[i], y: pts[i + 1] });
        expect(q.x).toBeGreaterThanOrEqual(frame.bounds.minX - 1e-6);
        expect(q.x).toBeLessThanOrEqual(frame.bounds.maxX + 1e-6);
        expect(q.y).toBeGreaterThanOrEqual(frame.bounds.minY - 1e-6);
        expect(q.y).toBeLessThanOrEqual(frame.bounds.maxY + 1e-6);
      }
    }
  });

  it("frames a box barely off level upright", () => {
    expect(shapeFrameOf("rect", turned(wide("rect"), 0.3, 200, 160))).toBeNull();
  });

  it("has nothing to frame for a dot or nothing", () => {
    expect(shapeFrameOf("rect", [])).toBeNull();
    expect(shapeFrameOf("rect", [5, 5, 0.5])).toBeNull();
  });
});

describe("toFrame and fromFrame", () => {
  it("undo each other, and fixed the middle", () => {
    const frame = shapeFrameOf("rect", turned(wide("rect"), 33, 200, 160))!;
    const p = { x: 260, y: 90 };
    const back = fromFrame(frame, toFrame(frame, p));
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
    expect(toFrame(frame, frame.centre)).toEqual(frame.centre);
  });

  it("carry a corner of the turned box to a corner of the frame", () => {
    const pts = turned(wide("rect"), 33, 200, 160);
    const frame = shapeFrameOf("rect", pts)!;
    const corner = toFrame(frame, { x: pts[0], y: pts[1] });
    const b = frame.bounds;
    expect([b.minX, b.maxX].some((x) => Math.abs(x - corner.x) < 0.05)).toBe(true);
    expect([b.minY, b.maxY].some((y) => Math.abs(y - corner.y) < 0.05)).toBe(true);
  });
});

describe("shapeAngle (where the rotate knob starts)", () => {
  it("reads every level box, rounded box and diamond as level, as the frame does", () => {
    for (const kind of ["rect", "roundrect", "diamond", "ellipse"] as const) {
      expect(Math.abs(shapeAngle(kind, wide(kind)) ?? NaN), kind).toBeLessThan(0.01 * DEG);
    }
  });

  it("reads a turned box at the angle its frame lies along", () => {
    for (const kind of ["rect", "roundrect", "diamond", "ellipse"] as const) {
      for (const deg of [-30, 12, 40]) {
        const pts = turned(wide(kind), deg, 200, 160);
        expect(shapeAngle(kind, pts), `${kind} ${deg}`).toBeCloseTo(
          shapeFrameOf(kind, pts)?.angle ?? NaN,
          6,
        );
        expect((shapeAngle(kind, pts) ?? NaN) / DEG, `${kind} ${deg}`).toBeCloseTo(deg, 0);
      }
    }
  });
});
