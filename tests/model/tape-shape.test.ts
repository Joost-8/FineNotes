/** A circle, oval or box drawn with freehand tape becomes one tape over all of it (discussion #612). */

import { describe, expect, it } from "vitest";
import { recognizeShape } from "../../src/ink/shape-recognizer";
import { isFreehandTape, tapeBounds, tapeContains } from "../../src/model/cover-tape";
import { filledTape } from "../../src/model/tape-shape";
import { tapeOutline } from "../../src/model/tape-union";

const flat = (points: number[][]): number[] => points.flatMap(([x, y]) => [x, y, 0.5]);
const oval = (cx: number, cy: number, a: number, b: number, turn = 0, n = 48): number[] =>
  flat(
    Array.from({ length: n + 1 }, (_, i) => {
      const t = (i / n) * 2 * Math.PI;
      const x = a * Math.cos(t);
      const y = b * Math.sin(t);
      return [
        cx + x * Math.cos(turn) - y * Math.sin(turn),
        cy + x * Math.sin(turn) + y * Math.cos(turn),
      ];
    }),
  );

describe("filledTape", () => {
  it("covers a box out to the drawn tape's outer edge, as a straight tape", () => {
    const box = flat([
      [100, 100],
      [100, 250],
      [400, 250],
      [400, 100],
      [100, 100],
    ]);
    const filled = filledTape("rect", box, 40);
    expect(filled).toEqual({ pts: [80, 175, 0.5, 420, 175, 0.5], size: 190 });
  });

  it("covers a tall box, a turned box and one drawn the other way round", () => {
    const tall = filledTape(
      "rect",
      flat([
        [0, 0],
        [50, 0],
        [50, 300],
        [0, 300],
        [0, 0],
      ]),
      20,
    );
    expect(tall).toEqual({ pts: [-10, 150, 0.5, 60, 150, 0.5], size: 320 });
    const turned = filledTape(
      "rect",
      flat([
        [100, 0],
        [200, 100],
        [100, 200],
        [0, 100],
        [100, 0],
      ]),
      0,
    );
    if (!turned) throw new Error("not filled");
    expect(tapeContains(turned, 100, 100)).toBe(true);
    expect(tapeContains(turned, 100, 3)).toBe(true);
    expect(tapeContains(turned, 20, 20)).toBe(false);
  });

  it.each([
    ["a circle", 120, 120, 0],
    ["a small circle", 14, 14, 0],
    ["an oval", 200, 90, 0],
    ["a long turned oval", 300, 50, 0.6],
  ])("covers all of %s, its middle too, and little more", (_, a, b, turn) => {
    const size = 30;
    const filled = filledTape("ellipse", oval(500, 400, a, b, turn), size);
    if (!filled) throw new Error("not filled");
    expect(isFreehandTape(filled.pts)).toBe(true);
    const A = a + size / 2;
    const B = b + size / 2;
    for (let r = 0; r <= 1.3; r += 0.02) {
      for (let i = 0; i < 90; i++) {
        const t = (i / 90) * 2 * Math.PI;
        const x = r * A * Math.cos(t);
        const y = r * B * Math.sin(t);
        const on = tapeContains(
          filled,
          500 + x * Math.cos(turn) - y * Math.sin(turn),
          400 + x * Math.sin(turn) + y * Math.cos(turn),
        );
        if (r <= 0.98) expect(on).toBe(true);
        if (r >= 1.2) expect(on).toBe(false);
      }
    }
    // One piece: no pinhole in the middle, no seam where the ring closes.
    expect(tapeOutline([filled])).toHaveLength(1);
  });

  it("covers at least what the freehand tape it stands for covered", () => {
    const drawn = Array.from({ length: 80 }, (_, i) => {
      const t = (i / 79) * 2 * Math.PI;
      const k = 1 + 0.015 * Math.sin(3 * t);
      return [300 + 130 * k * Math.cos(t), 300 + 130 * k * Math.sin(t)];
    });
    const found = recognizeShape(flat(drawn), { held: true });
    expect(found?.kind).toBe("circle");
    const filled = found && filledTape(found.kind, found.pts, 40);
    const box = filled && tapeBounds(filled.pts, filled.size);
    expect(box?.minX).toBeLessThan(153);
    expect(box?.maxX).toBeGreaterThan(447);
  });

  it("leaves every other shape, and a slanted box, freehand", () => {
    const slanted = flat([
      [0, 0],
      [100, 0],
      [140, 80],
      [40, 80],
      [0, 0],
    ]);
    expect(filledTape("rect", slanted, 20)).toBeNull();
    expect(
      filledTape(
        "triangle",
        flat([
          [0, 0],
          [100, 0],
          [50, 80],
          [0, 0],
        ]),
        20,
      ),
    ).toBeNull();
    expect(
      filledTape(
        "line",
        flat([
          [0, 0],
          [100, 0],
        ]),
        20,
      ),
    ).toBeNull();
    expect(filledTape("circle", [], 20)).toBeNull();
    expect(
      filledTape(
        "rect",
        flat([
          [0, 0],
          [0, 0],
          [10, 0],
          [10, 0],
          [0, 0],
        ]),
        20,
      ),
    ).toBeNull();
    expect(filledTape("rect", [Number.NaN, 0, 0.5], 20)).toBeNull();
  });
});
