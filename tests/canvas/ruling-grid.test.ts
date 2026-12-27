import { describe, expect, it } from "vitest";
import { LIGHT_PAPER, drawSynthetic } from "../../src/canvas/backdrop";
import {
  DOTS_ALWAYS_SHOWN,
  DOTS_PER_FILL,
  type RulingRegion,
  dotStride,
  rulingSteps,
} from "../../src/canvas/ruling-grid";
import { BOARD_BLOCK, BOARD_MAX_BLOCKS } from "../../src/model/board";
import type { PageGeometry, SyntheticBackdrop } from "../../src/model/document";
import { asCanvasContext, fakeContext } from "./fake-canvas";

const BIGGEST: PageGeometry = {
  width: BOARD_BLOCK * BOARD_MAX_BLOCKS,
  height: BOARD_BLOCK * BOARD_MAX_BLOCKS,
};

function draw(
  backdrop: SyntheticBackdrop,
  geometry: PageGeometry,
  region?: RulingRegion,
  weight = 1,
  phase?: { x: number; y: number },
) {
  const ctx = fakeContext();
  drawSynthetic(asCanvasContext(ctx), backdrop, geometry, LIGHT_PAPER, weight, region, phase);
  return ctx.ops;
}

type Dot = { op: "arc"; x: number; y: number; r: number };
const dotsOf = (ops: ReturnType<typeof draw>): Dot[] => ops.filter((o): o is Dot => o.op === "arc");
const at = (dots: readonly Dot[]): string[] => dots.map((d) => `${d.x},${d.y}`);

/** The dots of `all` whose circle reaches into `region`. */
const reaching = (all: readonly Dot[], region: RulingRegion): Dot[] =>
  all.filter(
    (d) =>
      d.x + d.r >= region.minX &&
      d.x - d.r <= region.maxX &&
      d.y + d.r >= region.minY &&
      d.y - d.r <= region.maxY,
  );

describe("rulingSteps", () => {
  it("lists every position before the end without a range", () => {
    expect(rulingSteps(40, 40, 200)).toEqual([40, 80, 120, 160]);
    expect(rulingSteps(0, 50, 100)).toEqual([0, 50]);
  });

  it("keeps the positions within the range and the pad round it", () => {
    expect(rulingSteps(40, 40, 1000, 100, 200)).toEqual([120, 160, 200]);
    expect(rulingSteps(40, 40, 1000, 121, 199, 1)).toEqual([120, 160, 200]);
    expect(rulingSteps(40, 40, 1000, -500, 50)).toEqual([40]);
    expect(rulingSteps(40, 40, 1000, 2000, 3000)).toEqual([]);
  });

  it("ends on numbers that are none", () => {
    expect(rulingSteps(40, 0, 1000)).toEqual([]);
    expect(rulingSteps(40, Number.NaN, 1000)).toEqual([]);
    expect(rulingSteps(40, 40, Infinity)).toEqual([]);
  });
});

describe("dotStride", () => {
  it("shows every dot of an ordinary page, however small it is drawn", () => {
    expect(dotStride(40, 1024, 1448, 1)).toBe(1);
    expect(dotStride(40, 1024, 1448, 50)).toBe(1);
    expect(dotStride(4, 1024, 1200, 50)).toBe(1);
  });

  it("shows every dot of the biggest board until they run together", () => {
    const { width, height } = BIGGEST;
    expect(dotStride(40, width, height, 1)).toBe(1);
    expect(dotStride(40, width, height, 5)).toBe(1);
    expect(dotStride(40, width, height, 6)).toBe(2);
    expect(dotStride(40, width, height, 20)).toBe(4);
  });

  it("ends on a weight or a pitch that is no length", () => {
    expect(dotStride(40, 1e5, 1e5, Infinity)).toBeGreaterThan(1);
    expect(dotStride(0, 1e5, 1e5, 1)).toBe(1);
  });
});

describe("the ruling of a big board (FineNotes#618)", () => {
  const tile = { minX: 30_000, minY: 41_000, maxX: 30_512, maxY: 41_512 };

  it("puts only a tile's dots in its path, however big the board", () => {
    const dots = dotsOf(draw({ kind: "dotted" }, BIGGEST, tile));
    expect(dots.length).toBeGreaterThan(100);
    expect(dots.length).toBeLessThan(250);
    expect(dots.every((d) => d.x % 40 === 0 && d.y % 40 === 0)).toBe(true);
  });

  it("never fills more than DOTS_PER_FILL dots as one path", () => {
    const ops = draw({ kind: "dotted" }, { width: 16 * BOARD_BLOCK, height: 16 * BOARD_BLOCK });
    let inPath = 0;
    let most = 0;
    let filled = 0;
    for (const o of ops) {
      if (o.op === "beginPath") inPath = 0;
      if (o.op === "arc") inPath++;
      if (o.op === "fill") {
        most = Math.max(most, inPath);
        filled += inPath;
      }
    }
    expect(most).toBe(DOTS_PER_FILL);
    // And all of them are filled, the last ones too.
    expect(filled).toBe(447 * 447);
    expect(filled).toBeGreaterThan(DOTS_ALWAYS_SHOWN);
  });

  it("thins the dots of the whole board drawn small, the same in every part of it", () => {
    const weight = 0.5 / (2048 / BIGGEST.width);
    const all = dotsOf(draw({ kind: "dotted" }, BIGGEST, undefined, weight));
    expect(all.length).toBeGreaterThan(10_000);
    expect(all.length).toBeLessThan(300_000);
    const part = { minX: 20_000, minY: 20_000, maxX: 24_000, maxY: 24_000 };
    const shown = new Set(at(all));
    const some = dotsOf(draw({ kind: "dotted" }, BIGGEST, part, weight));
    expect(some.length).toBeGreaterThan(0);
    expect(at(some).every((key) => shown.has(key))).toBe(true);
  });

  it("draws only a tile's lines on squared paper", () => {
    const moves = draw({ kind: "squared" }, BIGGEST, tile).filter((o) => o.op === "moveTo");
    expect(moves.length).toBeGreaterThan(30);
    expect(moves.length).toBeLessThan(45);
  });
});

describe("a part of a page has just what the whole page has there", () => {
  const page = { width: 1024, height: 1448 };
  const parts: RulingRegion[] = [
    { minX: 0, minY: 0, maxX: 512, maxY: 512 },
    { minX: 341.5, minY: 700.25, maxX: 600, maxY: 960 },
    // Edges that cut through a dot and a line.
    { minX: 121, minY: 121, maxX: 239, maxY: 239 },
    { minX: 900, minY: 1300, maxX: 1200, maxY: 1600 },
  ];
  const margins = { left: 60, top: 90, right: 20, bottom: 40 };

  it.each([
    ["plain", {}, undefined, 1],
    ["its own spacing", { spacing: 17.5 }, undefined, 1],
    ["margins", { margins }, undefined, 1],
    ["joined pages", {}, { x: 25, y: 13 }, 1],
    ["drawn small", {}, undefined, 6],
  ] as const)("dotted, %s", (_name, extra, phase, weight) => {
    const backdrop = { kind: "dotted", ...extra } as SyntheticBackdrop;
    const all = dotsOf(draw(backdrop, page, undefined, weight, phase));
    for (const part of parts) {
      const some = at(dotsOf(draw(backdrop, page, part, weight, phase)));
      expect(some).toEqual(expect.arrayContaining(at(reaching(all, part))));
      expect(at(all)).toEqual(expect.arrayContaining(some));
    }
  });

  it.each(["squared", "ruled-wide", "cornell", "legal", "three-column"] as const)("%s", (kind) => {
    const lines = (region?: RulingRegion): string[] => {
      const out: string[] = [];
      const ops = draw({ kind }, page, region);
      ops.forEach((o, i) => {
        const next = ops[i + 1];
        if (o.op !== "moveTo" || next?.op !== "lineTo") return;
        const seen =
          !region ||
          (Math.min(o.x, next.x) - 0.5 <= region.maxX &&
            Math.max(o.x, next.x) + 0.5 >= region.minX &&
            Math.min(o.y, next.y) - 0.5 <= region.maxY &&
            Math.max(o.y, next.y) + 0.5 >= region.minY);
        out.push(`${o.x},${o.y} ${next.x},${next.y} ${seen}`);
      });
      return out;
    };
    const whole = draw({ kind }, page);
    for (const part of parts) {
      const some = lines(part);
      whole.forEach((o, i) => {
        const next = whole[i + 1];
        if (o.op !== "moveTo" || next?.op !== "lineTo") return;
        const reaches =
          Math.min(o.x, next.x) - 0.5 <= part.maxX &&
          Math.max(o.x, next.x) + 0.5 >= part.minX &&
          Math.min(o.y, next.y) - 0.5 <= part.maxY &&
          Math.max(o.y, next.y) + 0.5 >= part.minY;
        if (reaches) expect(some).toContain(`${o.x},${o.y} ${next.x},${next.y} true`);
      });
    }
  });
});
