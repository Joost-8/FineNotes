/**
 * A typeset layout in place of the built-in one (`setEquationTypesetter`):
 * used when it gives one, passed over when it declines or fails, and drawn,
 * curves and closes included, by the same painter.
 */

import { afterEach, describe, expect, it } from "vitest";
import {
  equationLayout,
  paintLayout,
  setEquationTypesetter,
} from "../../src/canvas/equation-paint";
import type { MathLayout } from "../../src/canvas/math-layout";

type Measuring = Parameters<typeof equationLayout>[0];

/** A context that only measures: every character 5 px wide. */
const measuring = {
  font: "",
  measureText: (s: string) => ({ width: s.length * 5 }),
  save: () => undefined,
  restore: () => undefined,
} as unknown as Measuring;

const typeset: MathLayout = {
  w: 7,
  a: 8,
  d: 9,
  ops: [{ k: "rule", x: 0, y: -1, w: 7, h: 1 }],
};

afterEach(() => setEquationTypesetter(null));

describe("setting a formula with a typesetter", () => {
  it("uses the typesetter's layout when it gives one", () => {
    setEquationTypesetter(() => typeset);
    expect(equationLayout(measuring, "a+b", 20)).toBe(typeset);
  });

  it("hands it the source and the size", () => {
    const seen: [string, number][] = [];
    setEquationTypesetter((tex, size) => {
      seen.push([tex, size]);
      return typeset;
    });
    equationLayout(measuring, "\\frac{1}{2}", 30);
    expect(seen).toEqual([["\\frac{1}{2}", 30]]);
  });

  it("sets a formula it declines with the built-in layout", () => {
    setEquationTypesetter(() => null);
    const layout = equationLayout(measuring, "c+d", 20);
    expect(layout).not.toBe(typeset);
    expect(layout.ops.length).toBeGreaterThan(0);
    expect(layout.w).toBeGreaterThan(0);
  });

  it("sets a formula with the built-in layout when the typesetter fails", () => {
    setEquationTypesetter(() => {
      throw new Error("no MathJax here");
    });
    expect(equationLayout(measuring, "e+f", 20).ops.length).toBeGreaterThan(0);
  });

  it("keeps a layout it made, and drops the kept ones when the typesetter changes", () => {
    let calls = 0;
    setEquationTypesetter(() => {
      calls++;
      return typeset;
    });
    equationLayout(measuring, "g+h", 20);
    equationLayout(measuring, "g+h", 20);
    expect(calls).toBe(1);
    // The same formula, set the other way now.
    setEquationTypesetter(null);
    expect(equationLayout(measuring, "g+h", 20)).not.toBe(typeset);
  });
});

/** A context that writes down each call made on it. */
function recorder(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get:
        (_target, name) =>
        (...args: unknown[]) =>
          calls.push(`${String(name)}(${args.join(",")})`),
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

describe("drawing a typeset layout", () => {
  it("draws curves and closes as one filled path, and a bar as a rectangle", () => {
    const { ctx, calls } = recorder();
    paintLayout(
      ctx,
      {
        w: 10,
        a: 10,
        d: 0,
        ops: [
          {
            k: "path",
            w: 0,
            fill: true,
            d: [["M", 1, 2], ["C", 3, 4, 5, 6, 7, 8], ["L", 9, 9], ["Q", 1, 1, 2, 2], ["Z"]],
          },
          { k: "rule", x: 0, y: -3, w: 10, h: 1 },
        ],
      },
      "#123456",
    );
    expect(calls.filter((c) => !/^(setLineDash|save|restore)/.test(c))).toEqual([
      "beginPath()",
      "moveTo(1,2)",
      "bezierCurveTo(3,4,5,6,7,8)",
      "lineTo(9,9)",
      "quadraticCurveTo(1,1,2,2)",
      "closePath()",
      "fill()",
      "fillRect(0,-3,10,1)",
    ]);
  });
});
