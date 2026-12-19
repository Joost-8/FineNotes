/**
 * `src/ink/drawn-stroke.ts` — the stroke a pen lift stores.
 */

import { describe, expect, it } from "vitest";
import { drawnStroke } from "../../src/ink/drawn-stroke";

const pts = [0, 0, 0.5, 10, 0, 0.5];
const style = { color: "#123456", size: 3, tool: "pen" as const, nib: 30 };

describe("drawnStroke", () => {
  it("keeps the style it was drawn with, nib included", () => {
    expect(drawnStroke("s1", style, pts)).toEqual({
      id: "s1",
      color: "#123456",
      size: 3,
      tool: "pen",
      pts,
      nib: 30,
    });
  });

  it("keeps recorded samples", () => {
    const samples = [0, 0, 0.5, 0] as unknown as NonNullable<
      Parameters<typeof drawnStroke>[3]
    >["samples"];
    expect(drawnStroke("s1", style, pts, { samples }).samples).toBe(samples);
  });

  it("keeps tilt only where it widened the brush, and only when it matches the points", () => {
    // Altitudes in degrees above the screen; under 45 the brush widens.
    expect(drawnStroke("s1", style, pts, { tilt: [30, 30] }).tilt).toEqual([30, 30]);
    expect(drawnStroke("s1", style, pts, { tilt: [80, 80] }).tilt).toBeUndefined();
    expect(drawnStroke("s1", style, pts, { tilt: [30] }).tilt).toBeUndefined();
  });

  it("a straight line keeps the highlighter's flat tip (#544)", () => {
    const flat = { ...style, tip: "chisel" } as const;
    expect(drawnStroke("s1", flat, pts, {}, { shape: "line" }).tip).toBe("chisel");
  });

  it("a shape keeps no nib, tip or tilt", () => {
    const s = drawnStroke(
      "s1",
      { ...style, tip: "chisel" },
      pts,
      { tilt: [30, 30] },
      { shape: "rect" },
    );
    expect(s.shape).toBe("rect");
    expect(s.nib).toBeUndefined();
    expect(s.tip).toBeUndefined();
    expect(s.tilt).toBeUndefined();
  });
});
