import { describe, expect, it } from "vitest";
import type { Stroke } from "../../src/model/document";
import {
  PASTE_STEP,
  lassoed,
  mostScale,
  moveWithin,
  moved,
  pasted,
  pickHandles,
  pickedBounds,
  pickedLook,
  recoloured,
  reshaped,
  scaled,
  scribbledOut,
  strokeAt,
  without,
} from "../../src/model/note-ink-edit";
import { INK_MAX_HEIGHT, INK_WIDTH } from "../../src/model/text-note";

type P = [number, number];
function stroke(id: string, at: P[], more: Partial<Stroke> = {}): Stroke {
  const pts = at.flatMap(([x, y]) => [x, y, 0.5]);
  return { id, color: "#1a1a1a", size: 4, tool: "pen", pts, ...more };
}

const word = stroke("word", [[100, 100], [140, 100], [180, 110]]); // prettier-ignore
const below = stroke("below", [[100, 200], [180, 200]]); // prettier-ignore
const box = stroke("box", [[300, 50], [400, 50], [400, 110], [300, 110], [300, 50]], { shape: "rect" }); // prettier-ignore
const line = stroke("line", [[500, 50], [600, 50]], { shape: "line" }); // prettier-ignore
const marker = stroke("marker", [[90, 105], [190, 105]], { tool: "highlighter", size: 20 }); // prettier-ignore
const all = [word, below, box, line, marker];
const ids = (...names: string[]): Set<string> => new Set(names);

describe("what the lasso takes", () => {
  it("takes what a loop holds and leaves what it only touches", () => {
    const loop = [80, 80, 200, 80, 200, 130, 80, 130];
    expect([...lassoed(all, loop)]).toEqual(["word", "marker"]);
    expect(lassoed(all, [80, 80]).size).toBe(0);
  });

  it("takes the stroke under a tap, ink before the highlight over it", () => {
    expect(strokeAt(all, 140, 101, 5)).toBe("word");
    expect(strokeAt(all, 95, 112, 5)).toBe("marker");
    expect(strokeAt(all, 350, 80, 5)).toBeNull();
    expect(strokeAt(all, 350, 52, 5)).toBe("box");
  });

  it("knows the one colour and the highlighter", () => {
    expect(pickedLook(all, ids("word", "below"))).toEqual({ color: "#1a1a1a", marker: false });
    expect(pickedLook(all, ids("marker"))).toEqual({ color: "#1a1a1a", marker: true });
    const red = recoloured(all, ids("word"), "#e03131");
    expect(pickedLook(red, ids("word", "below")).color).toBeNull();
    expect(pickedLook(all, ids())).toEqual({ color: null, marker: false });
  });
});

describe("changing what is picked", () => {
  it("moves it, and nothing else", () => {
    const next = moved(all, ids("word"), { x: 10, y: -5 });
    expect(next[0].pts.slice(0, 3)).toEqual([110, 95, 0.5]);
    expect(next[1]).toBe(below);
    expect(word.pts[0]).toBe(100);
  });

  it("keeps it on the paper", () => {
    const b = { minX: 100, minY: 100, maxX: 180, maxY: 110 };
    expect(moveWithin(b, -500, -500)).toEqual({ x: -100, y: -100 });
    expect(moveWithin(b, 5000, 1e6)).toEqual({ x: INK_WIDTH - 180, y: INK_MAX_HEIGHT - 110 });
    // Ink that hangs over an edge already may stay, and may come back.
    const over = { minX: -20, minY: 0, maxX: INK_WIDTH + 20, maxY: 10 };
    expect(moveWithin(over, 5, 0).x).toBe(5);
    expect(moveWithin(over, 500, 0).x).toBe(20);
    expect(mostScale(b, { x: 100, y: 100 })).toBeCloseTo((INK_WIDTH - 100) / 80);
  });

  it("sizes handwriting with its line, a shape without", () => {
    const next = scaled(all, ids("word", "box"), { x: 100, y: 100 }, 2);
    expect(next[0]).toMatchObject({ size: 8 });
    expect(next[0].pts.slice(3, 5)).toEqual([180, 100]);
    expect(next[2]).toMatchObject({ size: 4, shape: "rect" });
  });

  it("recolours a fill with its line", () => {
    const filled = { ...box, fill: "#1a1a1a4d" };
    expect(recoloured([filled], ids("box"), "#e03131")[0].fill).toBe("#e031314d");
    expect(without(all, ids("box", "line")).map((s) => s.id)).toEqual(["word", "below", "marker"]);
  });

  it("pastes where it was, or beside what lies there", () => {
    let n = 0;
    const id = (): string => `n${n++}`;
    expect(pasted([], [word], id)).toEqual([{ ...word, id: "n0" }]);
    const once = pasted(all, [word], id);
    expect(once[0].pts[0]).toBe(100 + PASTE_STEP);
    expect(pasted([...all, ...once], [word], id)[0].pts[0]).toBe(100 + 2 * PASTE_STEP);
    expect(pasted(all, [], id)).toEqual([]);
    // Into another drawing: at the height it is shown at, where it was across.
    const far = moved([word], ids("word"), { x: 0, y: 3000 });
    expect(pasted([], far, id, 24)[0].pts.slice(0, 2)).toEqual([100, 24]);
  });
});

describe("a shape's handles", () => {
  const frame = { minX: 292, minY: 42, maxX: 408, maxY: 118 };
  const kinds = (...names: string[]): string =>
    pickHandles(all, ids(...names), frame, 1)
      .map((h) => h.kind)
      .join(" ");

  it("gives a line its ends, a box its sides too, several strokes the corners", () => {
    expect(kinds("line")).toBe("end end");
    expect(kinds("box")).toBe("corner corner corner corner side side side side");
    expect(kinds("word")).toBe("corner corner corner corner");
    expect(kinds("word", "box")).toBe("corner corner corner corner");
  });

  it("pulls one end or one side and leaves the rest", () => {
    const [start, end] = pickHandles(all, ids("line"), frame, 1);
    expect(reshaped(line, end, { x: 620, y: 90 })?.pts).toEqual([500, 50, 0.5, 620, 90, 0.5]);
    expect(reshaped(line, start, { x: -50, y: 60 })?.pts).toEqual([0, 60, 0.5, 600, 50, 0.5]);
    expect(reshaped(line, start, { x: 600, y: 50 })).toBeNull();
    const right = pickHandles(all, ids("box"), frame, 1).find(
      (h) => h.kind === "side" && h.side === "right",
    );
    const wide = right && reshaped(box, right, { x: 450, y: 80 });
    expect(wide && pickedBounds([wide], ids("box"))).toEqual({
      minX: 300,
      minY: 50,
      maxX: 450,
      maxY: 110,
    });
  });

  it("draws an arrow's head again for its new length", () => {
    const arrow = stroke("a", [[0, 0], [100, 0], [100, 0], [90, 5], [100, 0], [90, -5]], { shape: "arrow" }); // prettier-ignore
    const [, tip] = pickHandles([arrow], ids("a"), frame, 1);
    const next = reshaped(arrow, tip, { x: 200, y: 0 });
    expect(next?.pts).toHaveLength(18);
    expect(next?.pts.slice(0, 5)).toEqual([0, 0, 0.5, 200, 0]);
  });
});

describe("scribble to erase", () => {
  const zigzag: number[] = [];
  for (let i = 0; i <= 60; i++) {
    const pass = Math.floor(i / 10);
    const along = (i % 10) / 10;
    zigzag.push(92 + pass * 13 + along * 13, pass % 2 ? 130 - along * 50 : 80 + along * 50, 0.5);
  }
  const pen = { size: 4, zoom: 1, all: false };

  it("rubs out the writing under it, and shapes and highlights only when asked", () => {
    expect([...(scribbledOut(all, zigzag, pen) ?? [])]).toEqual(["word"]);
    expect([...(scribbledOut(all, zigzag, { ...pen, all: true }) ?? [])]).toContain("marker");
  });

  it("is ink over empty paper, and so is a plain stroke", () => {
    expect(scribbledOut([below], zigzag, pen)).toBeNull();
    expect(scribbledOut(all, word.pts, pen)).toBeNull();
  });
});
