import { describe, expect, it } from "vitest";

import {
  DRAWN_SYMBOLS,
  SIZED_LINES,
  SIZE_SPREAD,
  drawnSymbol,
  finishedWords,
  lineSizes,
  sizeToward,
  spliceWords,
  wrongWords,
} from "../../../src/recognition/writer/known-fix";
import { type WrittenWord, wordsOfLines } from "../../../src/recognition/writer/known-layout";
import type { WrittenStroke } from "../../../src/recognition/writer/rows";
import { H, writtenLine, xs, ys } from "./fixture";

const heightOf = (w: WrittenWord): number => -Math.min(...w.strokes.flatMap(ys));
/** A written line with its letters `k` times as tall (model units, y up). */
const scaled = (line: WrittenStroke[], k: number): WrittenStroke[] =>
  line.map((s) => ({ ...s, pts: s.pts.map((v, i) => (i % 2 === 1 ? v * k : v)) }));

describe("lineSizes", () => {
  it("brings each line to the page's median by its measure", () => {
    expect(lineSizes([0.2, 0.4, 0.4, 0.8])).toEqual([2, 1, 1, 0.5]);
  });

  it("goes no further than SIZE_SPREAD either way", () => {
    expect(lineSizes([0.05, 0.4, 0.4, 3])).toEqual([SIZE_SPREAD, 1, 1, 1 / SIZE_SPREAD]);
  });

  it("keeps a line it could not measure, and every line of a text measured on few lines", () => {
    const out = lineSizes([0.2, null, 0.4, 0.4, 0.8]);
    expect(out.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([2, 1, 1, 1, 0.5]);
    // Two lines written small stay at the calibration's fit, not at their own median.
    expect(lineSizes([0.3, 0.3])).toEqual([1, 1]);
    expect(lineSizes(Array(SIZED_LINES - 1).fill(0.3))).toEqual(Array(SIZED_LINES - 1).fill(1));
    expect(lineSizes([null, null])).toEqual([1, 1]);
  });

  it("sizeToward is the same factor, held within the spread", () => {
    expect(sizeToward(0.4, 0.5)).toBeCloseTo(0.8, 9);
    expect(sizeToward(0.4, 0.01)).toBe(SIZE_SPREAD);
  });
});

describe("wrongWords", () => {
  it("names the words the reading does not hold, in order", () => {
    expect(wrongWords("in flight. The limit is the", "Im Tlight. The limit is the")).toEqual([
      0, 1,
    ]);
    expect(wrongWords("cwnd = threshold + 3.", "cwnd = thresholn + 3.")).toEqual([2]);
    expect(wrongWords("all read right", "all read right")).toEqual([]);
  });
});

describe("spliceWords", () => {
  it("swaps the numbered words and keeps the rest", () => {
    const a: WrittenWord = { strokes: [[0, 0, 0.5]], width: 10, index: 0 };
    const b: WrittenWord = { strokes: [[0, 0, 0.5]], width: 20, index: 1 };
    const loose: WrittenWord = { strokes: [], width: 5 };
    const fresh: WrittenWord = { strokes: [[1, 1, 0.5]], width: 30 };
    const out = spliceWords([a, b, loose], new Map([[1, fresh]]));
    expect(out[0]).toBe(a);
    expect(out[1]).toEqual({ ...fresh, index: 1 });
    expect(out[2]).toBe(loose);
  });
});

describe("drawnSymbol", () => {
  it("draws each lone mark from x 0 on the baseline, and nothing else", () => {
    for (const mark of DRAWN_SYMBOLS) {
      const w = drawnSymbol(mark, H, 3) as WrittenWord;
      const x = w.strokes.flatMap(xs);
      expect(Math.min(...x)).toBeCloseTo(0, 9);
      expect(Math.max(...x)).toBeCloseTo(w.width, 9);
      // Within the band a handwritten mark takes: never below the line by more than a wobble, never two x-heights up.
      const y = w.strokes.flatMap(ys);
      expect(Math.max(...y)).toBeLessThan(0.2 * H);
      expect(Math.min(...y)).toBeGreaterThan(-2 * H);
    }
    expect(drawnSymbol("cwnd/2", H, 3)).toBeNull();
    expect(drawnSymbol("=", H, 3)).toBeNull();
  });

  it("gives a plus two strokes, an arrow three, a slash one", () => {
    expect(drawnSymbol("+", H, 1)?.strokes).toHaveLength(2);
    expect(drawnSymbol("->", H, 1)?.strokes).toHaveLength(3);
    expect(drawnSymbol("/", H, 1)?.strokes).toHaveLength(1);
  });

  it("is the same for the same seed and differs for another", () => {
    expect(drawnSymbol("/", H, 7)).toEqual(drawnSymbol("/", H, 7));
    expect(drawnSymbol("/", H, 7)).not.toEqual(drawnSymbol("/", H, 8));
  });
});

describe("wordsOfLines numbering", () => {
  it("numbers each word by its place in the text", () => {
    const [words] = wordsOfLines([writtenLine(3, 3)], H);
    expect(words.map((w) => w.index)).toEqual([0, 1, 2]);
  });

  it("numbers nothing in a line written without its letters' alignment", () => {
    const loose = writtenLine(2, 2).map((s) => ({ ...s, word: -1 }));
    const [words] = wordsOfLines([loose], H);
    expect(words.every((w) => w.index === undefined)).toBe(true);
  });
});

describe("finishedWords", () => {
  it("writes a line measured half as tall at the page's size", () => {
    const lines = [
      writtenLine(3, 3),
      scaled(writtenLine(3, 3), 0.5),
      writtenLine(3, 3),
      writtenLine(3, 3),
    ];
    const texts = Array(4).fill("aaa aaa aaa");
    const out = finishedWords(texts, lines, [0.4, 0.2, 0.4, 0.4], [], H);
    expect(heightOf(out[1][0])).toBeCloseTo(heightOf(out[0][0]), 6);
    // Without the measures (main's way) the short line stays within its own fit's 30 %.
    const before = wordsOfLines(lines, H);
    expect(heightOf(before[1][0])).toBeLessThan(0.7 * heightOf(before[0][0]));
  });

  it("puts a word written again in its place, at the model's size on its own foot", () => {
    // Four lines measured alike: each at the page's size, factor 1.
    const lines = Array.from({ length: SIZED_LINES }, () => writtenLine(3, 3));
    const texts = lines.map(() => "aaa bbb ccc");
    // Written alone and standing 0.2 above the model's line (y up): its foot says so.
    const lifted = writtenLine(1, 5).map((s) => ({
      ...s,
      pts: s.pts.map((v, i) => (i % 2 === 1 ? v + 0.2 : v)),
    }));
    const again = { strokes: lifted, foot: 0.2 };
    const measured = lines.map(() => 0.4);
    const out = finishedWords(texts, lines, measured, [new Map(), new Map([[1, again]])], H);
    expect(out[1]).toHaveLength(3);
    expect(out[1][1].index).toBe(1);
    // Five letters now, not three, as tall as the line's other words, and on the baseline.
    expect(out[1][1].width).toBeGreaterThan(1.4 * out[1][0].width);
    expect(heightOf(out[1][1])).toBeCloseTo(heightOf(out[1][0]), 6);
    expect(Math.max(...out[1][1].strokes.flatMap(ys))).toBeCloseTo(0, 6);
    expect(out[0][1]).toEqual(wordsOfLines([lines[0]], H, undefined, [1])[0][1]);
  });

  it("measures only lines of several words", () => {
    // A two-word line measured half as tall keeps its own fit; the three-word lines are sized.
    const full = writtenLine(3, 3);
    const lines = [full, scaled(writtenLine(2, 3), 0.5), full, full, full];
    const texts = ["a b c", "a b", "a b c", "a b c", "a b c"];
    const out = finishedWords(texts, lines, [0.4, 0.2, 0.4, 0.4, 0.4], [], H);
    expect(out[1]).toEqual(wordsOfLines([lines[1]], H)[0]);
    expect(out[0]).toEqual(wordsOfLines([full], H, undefined, [1])[0]);
  });

  it("draws a lone slash with the pen in place of the model's", () => {
    const lines = [writtenLine(3, 2)];
    const out = finishedWords(["a / b"], lines, [null], [], H);
    expect(out[0][1]).toEqual({ ...(drawnSymbol("/", H, 1) as WrittenWord), index: 1 });
    expect(out[0][0].index).toBe(0);
  });

  it("keeps each line's own fit when fewer than SIZED_LINES lines were measured", () => {
    // Two lines written small: their own median would keep them small.
    const lines = [scaled(writtenLine(4, 3), 0.5), scaled(writtenLine(4, 3), 0.5)];
    const texts = ["a b c d", "a b c d"];
    expect(finishedWords(texts, lines, [0.2, 0.2], [], H)).toEqual(wordsOfLines(lines, H));
  });
});
