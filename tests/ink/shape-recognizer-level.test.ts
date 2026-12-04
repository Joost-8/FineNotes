/**
 * A box sketched nearly level snaps level (discussion #382). The real Pencil
 * rectangles of the first iPad recording already lean about 4° the clockwise
 * way round; turned a few degrees more or back, they must still come out with
 * level and upright sides. Turned well past that they keep the angle they
 * were drawn at, since a box drawn at a slant is drawn so on purpose.
 *
 * Before the fix (a 6° band) these rectangles turned 4° back, so 8° off,
 * snapped at 8.1° and 7.7°: the crooked box of the discussion.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recognizeShape } from "../../src/ink/shape-recognizer";
import { inkFrom, rotate, type Pt } from "./ink-synth";

interface Traced {
  id: number;
  expect: string;
  points: Array<[number, number]>;
}

/** The recording's lean, degrees: the turn that makes its rectangles level. */
const LEAN = 4;

function realRects(): Array<{ name: string; poly: Pt[] }> {
  const data = JSON.parse(readFileSync("tests/ink/fixtures/real-pencil-ipad.json", "utf8")) as {
    strokes: Traced[];
  };
  return data.strokes
    .filter((s) => s.expect === "rect")
    .map((s) => ({
      name: `real-pencil-ipad ${String(s.id)}`,
      poly: s.points.map(([x, y]) => ({ x, y })),
    }));
}

/** The emitted box's tilt, degrees within (−45, 45]: its first side's direction. */
function tiltOf(pts: number[]): number {
  const deg = (Math.atan2(pts[4] - pts[1], pts[3] - pts[0]) * 180) / Math.PI;
  return ((((deg + 45) % 90) + 90) % 90) - 45;
}

/** `poly` as drawn `tilt`° off level (clockwise on screen), from its own lean. */
function drawnAt(poly: readonly Pt[], tilt: number): Pt[] {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return rotate(poly, tilt + LEAN, cx, cy);
}

describe("a nearly level box snaps level (discussion #382)", () => {
  const rects = realRects();

  it("has the recording's rectangles to test with", () => {
    expect(rects.length).toBe(2);
  });

  for (const tilt of [-12, -8, -4, 0, 4, 8, 12]) {
    it(`levels every real rectangle drawn ${String(tilt)}° off`, () => {
      for (const { name, poly } of rects) {
        for (const seed of [1, 2, 3]) {
          const ink = inkFrom(drawnAt(poly, tilt), seed, { amplitude: 0.6 });
          const result = recognizeShape(ink, { held: true });
          expect(result?.kind, name).toBe("rect");
          expect(Math.abs(tiltOf(result!.pts)), `${name} seed ${String(seed)}`).toBeLessThan(0.01);
        }
      }
    });
  }

  for (const tilt of [-30, -20, 20, 30]) {
    it(`keeps a real rectangle drawn ${String(tilt)}° off at its angle`, () => {
      for (const { name, poly } of rects) {
        const result = recognizeShape(inkFrom(drawnAt(poly, tilt), 1, { amplitude: 0.6 }), {
          held: true,
        });
        expect(result?.kind, name).toBe("rect");
        expect(Math.abs(tiltOf(result!.pts) - tilt), name).toBeLessThan(1.5);
      }
    });
  }
});
