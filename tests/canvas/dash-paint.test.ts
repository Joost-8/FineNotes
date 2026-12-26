/** `src/canvas/dash-paint.ts`: dashed runs on a canvas, whole and in parts. */

import { describe, expect, it } from "vitest";
import { strokeDashed, strokeDashedStretches } from "../../src/canvas/dash-paint";
import type { InkRun } from "../../src/ink/freehand";

interface Drawn {
  dash: number[];
  offset: number;
  path: number[][];
}

function recorder(scale = 10): {
  ctx: Parameters<typeof strokeDashed>[0];
  drawn: Drawn[];
  dash(): number[];
} {
  const drawn: Drawn[] = [];
  let dash: number[] = [];
  let path: number[][] = [];
  const ctx = {
    lineDashOffset: 0,
    getTransform: () => ({ a: scale, b: 0 }),
    setLineDash: (d: number[]) => void (dash = d),
    beginPath: () => void (path = []),
    moveTo: (x: number, y: number) => void path.push([x, y]),
    lineTo: (x: number, y: number) => void path.push([x, y]),
    stroke: () => void drawn.push({ dash, offset: ctx.lineDashOffset, path }),
  };
  return { ctx: ctx as unknown as Parameters<typeof strokeDashed>[0], drawn, dash: () => dash };
}

const run: InkRun = {
  width: 2,
  pts: [0, 0, 10, 0, 20, 0, 30, 0, 40, 0],
  dash: { pattern: [4, 6], offset: 3 },
};
const path = {} as Path2D;

describe("dashed runs on a canvas", () => {
  it("strokes a run from where it is in the pattern, and leaves the canvas solid", () => {
    const { ctx, drawn, dash } = recorder();
    strokeDashed(ctx, run, path);
    expect(drawn).toEqual([{ dash: [4, 6], offset: 3, path: [] }]);
    expect(dash()).toEqual([]);
    expect(ctx.lineDashOffset).toBe(0);
  });

  it("strokes each stretch from its own place", () => {
    const { ctx, drawn, dash } = recorder();
    strokeDashedStretches(ctx, run, [0, 1, 3, 4]);
    expect(drawn.map((d) => d.offset)).toEqual([3, 33]);
    expect(drawn[1].path).toEqual([
      [30, 0],
      [40, 0],
    ]);
    expect(dash()).toEqual([]);
  });

  it("draws a lone point as a solid dot where a dash is, and not in a gap", () => {
    const { ctx, drawn } = recorder();
    const dot = (offset: number): InkRun => ({
      width: 2,
      pts: [5, 5],
      dash: { pattern: [4, 6], offset },
    });
    strokeDashed(ctx, dot(0), path);
    strokeDashed(ctx, dot(5), path);
    strokeDashedStretches(ctx, dot(1), [0, 0]);
    strokeDashedStretches(ctx, dot(5), [0, 0]);
    expect(drawn).toHaveLength(2);
    expect(drawn.every((d) => d.dash.length === 0)).toBe(true);
  });

  it("keeps a dot in sight where the line is thinner than a pixel, in the same places", () => {
    const dots: InkRun = { width: 2, pts: run.pts, dash: { pattern: [0.1, 4.3], offset: 3 } };
    const patternAt = (scale: number): number[] => {
      const { ctx, drawn } = recorder(scale);
      strokeDashed(ctx, dots, path);
      expect(drawn[0].offset).toBe(3);
      return drawn[0].dash;
    };
    expect(patternAt(20)).toEqual([0.1, 4.3]);
    expect(patternAt(1)[0]).toBe(1);
    // A thumbnail: a pixel is longer than the pattern.
    expect(patternAt(0.1)[0]).toBeCloseTo(2.2);
    expect(patternAt(0.1)[0] + patternAt(0.1)[1]).toBeCloseTo(4.4);
  });

  it("does nothing with a solid run", () => {
    const { ctx, drawn } = recorder();
    strokeDashed(ctx, { width: 2, pts: [0, 0, 1, 1] }, path);
    strokeDashedStretches(ctx, { width: 2, pts: [0, 0, 1, 1] }, [0, 1]);
    expect(drawn).toEqual([]);
  });
});
