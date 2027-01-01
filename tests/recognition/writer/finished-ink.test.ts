import { describe, expect, it } from "vitest";

import {
  type FinishedWord,
  finishWords,
  inkAsOnPage,
  spliceWord,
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

describe("spliceWord", () => {
  const line = [bar(0, 0), bar(1, 2), bar(2, 4)];

  it("puts the new word where the old one stood, at its height, and moves the words after it", () => {
    // Written twice as tall, 6 wide, its letters 1 up: it comes back 3 wide, on the line.
    const out = spliceWord(line, 1, { strokes: [bar(0, 10, 2, 6, 1)], foot: 1 }, 0);
    expect(out.map((s) => s.word)).toEqual([0, 1, 2]);
    expect(out[1].pts).toEqual([2, 0, 5, 1]);
    expect(out[2].pts).toEqual([6, 0, 7, 1]);
    expect(out[0]).toBe(line[0]);
  });

  it("stands the word's bottom on the old one's when a foot is not known", () => {
    const low = [bar(0, 0), bar(1, 2, 1, 1, -0.5)];
    const out = spliceWord(low, 1, { strokes: [bar(0, 0, 1, 1, 3)], foot: null }, 0);
    expect(out[1].pts).toEqual([2, -0.5, 3, 0.5]);
  });

  it("sizes at most twice or half, and leaves the line alone when there is nothing to swap", () => {
    const out = spliceWord(line, 1, { strokes: [bar(0, 0, 10, 10)], foot: 0 }, 0);
    expect(out[1].pts).toEqual([2, 0, 7, 5]);
    expect(spliceWord(line, 7, { strokes: [bar(0, 0)], foot: 0 }, 0)).toEqual(line);
    expect(spliceWord(line, 1, { strokes: [], foot: 0 }, 0)).toEqual(line);
  });

  it("keeps a word's own size when it has no height to compare (a dash)", () => {
    const out = spliceWord(line, 1, { strokes: [bar(0, 0, 0, 2)], foot: 0 }, 0);
    expect(out[1].pts).toEqual([2, 0, 4, 0]);
  });
});

describe("finishWords", () => {
  const text = "a good friend";
  const line = [bar(0, 0), bar(1, 2), bar(2, 4)];
  /** A try of a word, told apart by its width. */
  const word = (width: number): FinishedWord => ({ strokes: [bar(0, 0, 1, width)], foot: 0 });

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
    expect(done?.line[2].pts).toEqual([4, 0, 6, 1]);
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
    expect(done?.line[2].pts).toEqual([4, 0, 8, 1]);
    expect(done?.replaced.get(2)).toEqual(word(4));
  });

  it("does not take a word that makes another one read wrong", async () => {
    const { result } = run(["a good friena", "a goad friend", text], [word(2), word(3)]);
    const done = await result;
    expect(done?.wrong.size).toBe(0);
    expect(done?.line[2].pts).toEqual([4, 0, 7, 1]);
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
