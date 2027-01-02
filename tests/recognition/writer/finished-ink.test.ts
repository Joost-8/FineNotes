import { describe, expect, it } from "vitest";

import {
  type FinishedWord,
  finishWords,
  inkAsOnPage,
  inkPlaced,
  spliceWord,
  sureText,
} from "../../../src/recognition/writer/finished-ink";
import type { WrittenStroke } from "../../../src/recognition/writer/rows";
import { STROKE_MS } from "../../../src/recognition/writer/stroke-times";

/** A word as one stroke `height` tall from its foot, `width` wide. */
const bar = (word: number, x: number, height = 1, width = 1, foot = 0): WrittenStroke => ({
  word,
  pts: [x, foot, x + width, foot + height],
});

describe("inkAsOnPage", () => {
  it("is page ink, y down, with times only when the page will have them", () => {
    const line = [bar(0, 0), bar(1, 2)];
    const timed = inkAsOnPage(line, true);
    expect(timed.map((s) => s.t0)).toEqual([0, STROKE_MS]);
    expect(timed[0].pts[4]).toBeLessThan(timed[0].pts[1]);
    expect(inkAsOnPage(line, false).map((s) => s.t0)).toEqual([null, null]);
  });
});

describe("sureText", () => {
  const read = (text: string, ...sure: number[]) =>
    sureText(Array.from(text, (char, i) => ({ char, confidence: sure[i] ?? 1 })));

  it("holds what was read surely, and a mark for a letter or digit that was not", () => {
    expect(read("at 7.", 0.7, 0.9, 0.1, 0.9, 0.1)).toBe("at 7.");
    expect(read("at 7.", 0.69)).toBe("\ufffdt 7.");
    expect(read("at 7.", 1, 1, 1, 0.5)).toBe("at \ufffd.");
  });

  it("makes a word with an unsure letter one to write again", async () => {
    const reads = [read("one two", 1, 1, 1, 1, 0.4), "one two"];
    const asked: number[] = [];
    const out = await finishWords({
      text: "one two",
      line: [bar(0, 0), bar(1, 2)],
      foot: 0,
      check: () => true,
      allow: () => true,
      tries: 3,
      read: () => Promise.resolve(reads.shift() ?? ""),
      write: (wi) => {
        asked.push(wi);
        return Promise.resolve({ strokes: [bar(0, 0)], foot: 0 });
      },
    });
    expect(asked).toEqual([1]);
    expect(out?.wrong.size).toBe(0);
  });
});

describe("spliceWord", () => {
  const line = [bar(0, 0), bar(1, 2), bar(2, 4)];

  it("puts the new word where the old one stood, and moves the words after it", () => {
    const out = spliceWord(line, 1, { strokes: [bar(0, 10, 2, 2, 1)], foot: 1 }, 0);
    expect(out.map((s) => s.word)).toEqual([0, 1, 2]);
    // Written twice as large, 1 up: it comes back as large as the old one, on the line.
    expect(out[1].pts.map((v) => +v.toFixed(9))).toEqual([2, 0, 3, 1]);
    expect(out[2].pts.map((v) => +v.toFixed(9))).toEqual([4, 0, 5, 1]);
    expect(out[0]).toBe(line[0]);
  });

  it("sizes it by the length of its ink, so one letter of the wrong height does not count much", () => {
    const letters = (word: number, tall: number[]) => ({
      word,
      pts: tall.flatMap((h) => [2, 0, 2, h]),
    });
    // Written twice as large, with one letter twice as tall again: by height it came out at 0.5.
    const word = { strokes: [letters(0, [2, 2, 2, 2, 2, 4])], foot: 0 };
    const out = spliceWord([letters(1, [1, 1, 1, 1, 1, 1])], 1, word, 0);
    expect(out[0].pts[3]).toBeGreaterThan(0.9);
    expect(out[0].pts[3]).toBeLessThan(1.1);
  });

  it("stands the word's bottom on the old one's when a foot is not known", () => {
    const low = [bar(0, 0), bar(1, 2, 1, 1, -0.5)];
    const out = spliceWord(low, 1, { strokes: [bar(0, 0, 1, 1, 3)], foot: null }, 0);
    expect(out[1].pts).toEqual([2, -0.5, 3, 0.5]);
  });

  it("leaves the line alone when there is nothing to swap", () => {
    expect(spliceWord(line, 7, { strokes: [bar(0, 0)], foot: 0 }, 0)).toEqual(line);
    expect(spliceWord(line, 1, { strokes: [], foot: 0 }, 0)).toEqual(line);
  });
});

describe("inkPlaced", () => {
  it("is the strokes that stay, moved, and the new ones", () => {
    const own = (id: string, x: number) => ({ id, t0: 5, pts: [x, 10, 0.5] });
    const ink = inkPlaced([own("a", 0), own("b", 20), own("c", 40)], {
      added: [{ pts: [21, 9, 0.4], word: 1, t0: 7 }],
      kept: new Map([["c", { dx: 3, dy: -1 }]]),
      removed: ["b"],
    });
    expect(ink).toEqual([
      { t0: 5, pts: [0, 10, 0.5] },
      { t0: 5, pts: [43, 9, 0.5] },
      { t0: 7, pts: [21, 9, 0.4] },
    ]);
  });
});

describe("finishWords", () => {
  const text = "a good friend";
  const line = [bar(0, 0), bar(1, 2), bar(2, 4)];
  /** A try of a word, told apart by its width. */
  const word = (width: number): FinishedWord => ({ strokes: [bar(0, 0, 1, width)], foot: 0 });

  /** Where that try lands as the last word: as long as the old one's ink. */
  const landed = (strokes: readonly WrittenStroke[] | undefined, width: number) => {
    const size = Math.SQRT2 / Math.hypot(width, 1);
    const want = [4, 0, 4 + width * size, size];
    strokes?.[2].pts.forEach((v, k) => expect(v).toBeCloseTo(want[k], 9));
    expect(strokes?.[2].pts).toHaveLength(4);
  };

  /** A reader and a writer that answer in turn and keep what they were asked. */
  function run(
    reads: string[],
    words: (FinishedWord | null | "stopped")[],
    extra: Partial<Parameters<typeof finishWords>[0]> = {},
  ) {
    const asked: [number, number][] = [];
    const seen: WrittenStroke[][] = [];
    const result = finishWords({
      text,
      line,
      foot: 0,
      check: () => true,
      allow: () => true,
      tries: 3,
      read: (strokes) => {
        seen.push([...strokes]);
        return Promise.resolve(reads.shift() ?? "");
      },
      write: (wi, attempt) => {
        asked.push([wi, attempt]);
        return Promise.resolve(words.shift() ?? null);
      },
      ...extra,
    });
    return { result, asked, seen };
  }

  it("writes nothing when the finished line reads as the text", async () => {
    const { result, asked } = run([text], []);
    expect(await result).toEqual({ line, wrong: new Set(), replaced: new Map() });
    expect(asked).toEqual([]);
  });

  it("writes only the misread word again, and checks the line with it", async () => {
    const { result, asked, seen } = run(["a good friena", text], [word(2)]);
    const done = await result;
    expect(asked).toEqual([[2, 0]]);
    expect(seen).toHaveLength(2);
    expect(done?.wrong.size).toBe(0);
    expect([...(done?.replaced.keys() ?? [])]).toEqual([2]);
    expect(done?.line.slice(0, 2)).toEqual(line.slice(0, 2));
    landed(done?.line, 2);
  });

  it("stops after the tries it may take and says the word is still wrong", async () => {
    const { result, asked } = run(
      ["a good friena", "a good friena", "a good friena"],
      [word(2), null, word(3)],
    );
    const done = await result;
    expect(asked).toEqual([
      [2, 0],
      [2, 1],
      [2, 2],
    ]);
    expect(done).toEqual({ line, wrong: new Set([2]), replaced: new Map() });
  });

  it("keeps the best try when none reads right", async () => {
    const { result } = run(
      ["a good fxxxxx", "a good friexx", "a good fxxxxx", "a good friena"],
      [word(2), word(3), word(4)],
    );
    const done = await result;
    expect(done?.wrong).toEqual(new Set([2]));
    landed(done?.line, 4);
    expect(done?.replaced.get(2)).toEqual(word(4));
  });

  it("does not take a word that makes another one read wrong", async () => {
    const { result } = run(["a good friena", "a goad friend", text], [word(2), word(3)]);
    const done = await result;
    expect(done?.wrong.size).toBe(0);
    landed(done?.line, 3);
  });

  it("skips a word that another word's rewrite put right", async () => {
    const { result, asked } = run(["a goad friena", text], [word(2)]);
    expect((await result)?.wrong.size).toBe(0);
    expect(asked).toEqual([[1, 0]]);
  });

  it("leaves out words it is not to check, and words past the budget", async () => {
    const { result, asked } = run(["a goad friena"], [], {
      check: (wi) => wi !== 2,
      allow: () => false,
    });
    expect((await result)?.wrong).toEqual(new Set([1]));
    expect(asked).toEqual([]);
  });

  it("is null once stopped", async () => {
    expect(await run(["a good friena"], ["stopped"]).result).toBeNull();
    expect(await run(["a good friena"], [], { stop: () => true }).result).toBeNull();
    let reads = 0;
    const later = run(["a good friena", text], [word(2)], { stop: () => ++reads > 2 });
    expect(await later.result).toBeNull();
  });
});
