/**
 * MathJax's own output, read: the cases the hand-made SVGs in
 * svg-layout.test.ts cannot vouch for, as they follow our reading of it.
 */

import { describe, expect, it } from "vitest";
import { createMathJaxTypesetter } from "../../src/canvas/mathjax-typesetter";
import type { MathLayout } from "../../src/canvas/math-layout";

const typeset = createMathJaxTypesetter();
const rules = (layout: MathLayout | null) => layout?.ops.filter((op) => op.k === "rule") ?? [];

describe("MathJax's output, read", () => {
  it("sets a fraction: outlines and one bar", () => {
    const layout = typeset("\\frac{a}{b}", 20);
    expect(layout).not.toBeNull();
    expect(rules(layout)).toHaveLength(1);
    expect(layout?.ops.some((op) => op.k === "path")).toBe(true);
  });

  it("draws a frame as its outline, never as a block over the formula", () => {
    for (const tex of ["\\boxed{x}", "\\fbox{x}"]) {
      const layout = typeset(tex, 20);
      const bars = rules(layout);
      expect([tex, bars.length]).toEqual([tex, 4]);
      // Each bar is thin one way: a side of the frame, not its inside.
      for (const bar of bars) expect(Math.min(bar.w, bar.h)).toBeLessThan(3);
    }
  });

  it("leaves a coloured ground to the built-in layout", () => {
    expect(typeset("\\colorbox{yellow}{x}", 20)).toBeNull();
  });

  it("keeps a macro from one formula out of the next", () => {
    typeset("\\newcommand{\\qq}{7}\\qq", 20);
    typeset("\\def\\qq{7}\\qq", 20);
    expect(typeset("\\qq", 20)).toBeNull();
  });

  it("gives a formula it cannot read to the built-in layout", () => {
    expect(typeset("\\frac{a", 20)).toBeNull();
    expect(typeset("\\nosuchcommand", 20)).toBeNull();
  });
});
