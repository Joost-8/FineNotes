import { describe, expect, it } from "vitest";
import { arrowPoints, presetGeometry } from "../../src/ink/shape-geometry";
import type { Stroke } from "../../src/model/document";
import { moved, scaled } from "../../src/model/note-ink-edit";
import { followed, joinsTo, landed } from "../../src/model/note-ink-join";
import { sameInk, splitInk, splitPlace, splitsAt } from "../../src/model/note-ink-split";
import { inkBottom, type InkBlock, type TextNote } from "../../src/model/text-note";

const base = { color: "#000", size: 3, tool: "pen" as const };
const box = (id: string, x: number, y: number, w = 100, h = 60): Stroke => ({
  ...base,
  id,
  shape: "rect",
  pts: presetGeometry("rect", { x, y }, { x: x + w, y: y + h }, 0.5),
});
const arrow = (id: string, x0: number, y0: number, x1: number, y1: number): Stroke => ({
  ...base,
  id,
  shape: "arrow",
  pts: arrowPoints({ x: x0, y: y0 }, { x: x1, y: y1 }).flatMap((p) => [p.x, p.y, 0.5]),
});
const pen = (id: string, y: number, height = 10): Stroke => ({
  ...base,
  id,
  pts: [40, y, 0.5, 90, y + height, 0.5],
});
const ends = (s: Stroke): number[] => [s.pts[0], s.pts[1], s.pts[3], s.pts[4]];

describe("an arrow between two boxes", () => {
  const a = box("a", 0, 100);
  const b = box("b", 300, 100);
  const link = arrow("l", 104, 130, 296, 130);
  const strokes = [a, b, link];

  it("lands on the outlines it was drawn to", () => {
    expect(ends(landed([a, b], link))).toEqual([100, 130, 300, 130]);
    expect(ends(landed([a, b], link, 1))).toEqual([104, 130, 300, 130]);
    const far = arrow("f", 140, 130, 260, 130);
    expect(landed([a, b], far)).toBe(far);
    expect(landed([a, b], pen("p", 130))).toEqual(pen("p", 130));
  });

  it("follows the box that is moved, and only at that end", () => {
    const joined = [a, b, landed([a, b], link)];
    const ids = new Set(["b"]);
    const joins = joinsTo(joined, ids);
    expect(joins.get("l")).toEqual([null, "b"]);
    const next = followed(joined, moved(joined, ids, { x: 50, y: 80 }), joins);
    expect(ends(next[2])).toEqual([100, 130, 350, 210]);
    expect(next[2].pts).toHaveLength(link.pts.length);
    expect(next[0]).toBe(joined[0]);
  });

  it("follows a box that is sized, at the same place on its side", () => {
    const joined = [a, b, landed([a, b], link)];
    const ids = new Set(["a"]);
    const next = followed(joined, scaled(joined, ids, { x: 0, y: 100 }, 1.5), joinsTo(joined, ids));
    expect(ends(next[2])).toEqual([150, 145, 300, 130]);
  });

  it("is left alone when it is picked too, or is nowhere near", () => {
    expect(joinsTo(strokes, new Set(["a", "l"])).size).toBe(0);
    expect(joinsTo([a, arrow("f", 140, 130, 260, 130)], new Set(["a"])).size).toBe(0);
  });

  it("moves whole when both its boxes do", () => {
    const joined = [a, b, landed([a, b], link)];
    const ids = new Set(["a", "b"]);
    const next = followed(joined, moved(joined, ids, { x: 10, y: 5 }), joinsTo(joined, ids));
    expect(ends(next[2])).toEqual([110, 135, 310, 135]);
  });
});

describe("splitting a drawing", () => {
  const note = (strokes: Stroke[], height = 300): TextNote => {
    const ink: InkBlock = {
      type: "ink",
      id: "i",
      height,
      strokes,
      paper: "lined",
      reading: { text: "x", of: "y" },
    };
    return { blocks: [ink] };
  };
  let n = 0;
  const id = (): string => `n${++n}`;

  it("is offered in the widest gap", () => {
    expect(splitPlace([pen("a", 10), pen("b", 30), pen("c", 200)])).toBe(120);
    expect(splitPlace([pen("a", 10)])).toBeNull();
    // Side by side, or crossing at one middle: no line parts them.
    expect(splitPlace([pen("a", 10), pen("b", 10)])).toBeNull();
    const words = [pen("a", 10, 60), pen("b", 30, 60)];
    const between = splitPlace(words) ?? 0;
    expect(splitsAt(words, between)).toBe(true);
    expect(splitsAt(words, 5)).toBe(false);
    // One tall stroke beside the lines: no gap, but a place all the same.
    const tall = splitPlace([pen("t", 0, 200), pen("a", 10), pen("b", 180)]);
    expect(tall).toBeGreaterThan(15);
    expect(tall).toBeLessThan(190);
  });

  it("keeps every stroke, with a line to type on between", () => {
    const strokes = [pen("a", 10), pen("b", 30), pen("c", 200)];
    const edit = splitInk(note(strokes), 0, 120, id);
    const [top, line, bottom] = edit?.note.blocks as [InkBlock, { type: string }, InkBlock];
    expect(top.strokes).toEqual(strokes.slice(0, 2));
    expect(line.type).toBe("text");
    expect(edit?.caret).toEqual({ block: 1, offset: 0 });
    expect(bottom.strokes[0].pts).toEqual([40, 80, 0.5, 90, 90, 0.5]);
    expect([top.height, bottom.height]).toEqual([120, 180]);
    expect([top.paper, bottom.paper, top.reading, bottom.reading]).toEqual([
      "lined",
      "lined",
      undefined,
      undefined,
    ]);
    expect(new Set([top.id, bottom.id]).size).toBe(2);
  });

  it("cuts no ink off a stroke across the line", () => {
    const edit = splitInk(note([pen("a", 10), pen("t", 90, 100), pen("c", 200)]), 0, 120, id);
    const [top, , bottom] = edit?.note.blocks as [InkBlock, unknown, InkBlock];
    expect(top.strokes.map((s) => s.id)).toEqual(["a"]);
    expect(Math.min(...bottom.strokes.map((s) => s.pts[1]))).toBeGreaterThanOrEqual(0);
    expect(bottom.height).toBeGreaterThan(inkBottom(bottom.strokes));
  });

  it("knows a drawing that was only read from one that was changed", () => {
    const [was] = note([pen("a", 10), pen("b", 90)]).blocks as InkBlock[];
    expect(sameInk(was, { ...was, reading: { text: "a b", of: "1" } })).toBe(true);
    expect(sameInk(was, { ...was, height: was.height + 40 })).toBe(false);
    expect(sameInk(was, { ...was, strokes: was.strokes.slice(1) })).toBe(false);
    expect(sameInk(was, { ...was, strokes: [was.strokes[0], pen("c", 90)] })).toBe(false);
  });

  it("does nothing with all the ink on one side", () => {
    expect(splitInk(note([pen("a", 10), pen("b", 30)]), 0, 200, id)).toBeNull();
  });
});
