import { describe, expect, it } from "vitest";

import {
  STROKE_MS,
  timesInPlace,
  timesOfWords,
} from "../../../src/recognition/writer/stroke-times";

describe("timesInPlace", () => {
  it("starts at the replaced ink's first stroke and gives each new stroke its own time", () => {
    expect(timesInPlace([5000, 5600], [0, 400], 3)).toEqual([
      5000,
      5000 + STROKE_MS,
      5000 + 2 * STROKE_MS,
    ]);
  });

  it("is done before the next word was begun, so the line keeps its order", () => {
    const times = timesInPlace([1000, 1200], [0, 1900, 2500], 9) as number[];
    expect(times[0]).toBe(1000);
    expect(times[1]).toBe(1100);
    expect(times.at(-1)).toBeLessThan(1900);
  });

  it("never gives two strokes one time, however little room there is", () => {
    expect(timesInPlace([1000], [1001], 3)).toEqual([1000, 1001, 1002]);
  });

  it("gives none when a stroke of the line has no time, or nothing is replaced", () => {
    expect(timesInPlace([1000, null], [0], 2)).toBeNull();
    expect(timesInPlace([1000], [undefined], 2)).toBeNull();
    expect(timesInPlace([], [0], 2)).toBeNull();
  });
});

describe("timesOfWords", () => {
  it("paces words side by side as one, whatever the times of the ink they replace", () => {
    // A line an older version wrote, 1 ms apart: written again whole, it gets a pen's pace.
    const old = [
      { own: [1002, 1003], n: 2 },
      { own: [1000, 1001], n: 1 },
    ];
    expect(timesOfWords(old, [])).toEqual([[1400, 1800], [1000]]);
  });

  it("leaves kept ink between two words its place", () => {
    const apart = [
      { own: [1000], n: 2 },
      { own: [3000], n: 1 },
    ];
    expect(timesOfWords(apart, [1500])).toEqual([[1000, 1250], [3000]]);
    expect(timesOfWords(apart, [null])).toBeNull();
    expect(timesOfWords([{ own: [null], n: 1 }], [])).toBeNull();
  });
});
