/**
 * Cover tapes that touch act as one (discussion #612): which tapes make a
 * group, the outline round one, and what changes when a tape comes or goes.
 */

import { describe, expect, it } from "vitest";
import { tapeContains } from "../../src/model/cover-tape";
import type { Stroke } from "../../src/model/document";
import { tapeClipPath } from "../../src/model/tape-clip";
import {
  changedGroups,
  groupOutline,
  groupsSeen,
  tapeGroupKeys,
  paintedGroups,
  tapeGroups,
} from "../../src/model/tape-groups";
import {
  tapeCoverBox,
  tapeOutline,
  tapeRunsOverItself,
  tapesTouch,
} from "../../src/model/tape-union";

const SAND = "#e6d3a3";
const tape = (id: string, points: number[][], size = 40, extra: Partial<Stroke> = {}): Stroke => ({
  id,
  color: SAND,
  size,
  tool: "tape",
  pts: points.flatMap(([x, y]) => [x, y, 0.5]),
  ...extra,
});
const strip = (id: string, y: number, x0 = 100, x1 = 500, extra: Partial<Stroke> = {}): Stroke =>
  tape(
    id,
    [
      [x0, y],
      [x1, y],
    ],
    40,
    extra,
  );
const ids = (groups: Stroke[][]): string[][] => groups.map((g) => g.map((t) => t.id));

type P = { x: number; y: number };
/** Whether an odd number of loops go round `p`: how the canvas and CSS fill them. */
const within = (loops: P[][], p: P): boolean => {
  let odd = false;
  for (const loop of loops) {
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length];
      if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
        odd = !odd;
      }
    });
  }
  return odd;
};

/** A small repeatable random source. */
const random = (seed: number) => (): number => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

describe("tapes that touch", () => {
  it("overlap, meet, or leave a hair of paper, and no more", () => {
    expect(tapesTouch(strip("a", 100), strip("b", 130))).toBe(true);
    expect(tapesTouch(strip("a", 100), strip("b", 140))).toBe(true);
    expect(tapesTouch(strip("a", 100), strip("b", 141.9))).toBe(true);
    expect(tapesTouch(strip("a", 100), strip("b", 143))).toBe(false);
    // End to end: a strip's end is square, and reaches no further than it is drawn.
    expect(tapesTouch(strip("a", 100, 100, 200), strip("b", 100, 201, 300))).toBe(true);
    expect(tapesTouch(strip("a", 100, 100, 200), strip("b", 100, 210, 300))).toBe(false);
  });

  it("are judged by the band of a freehand tape, not by the box round it", () => {
    const corner = tape("a", [
      [100, 100],
      [500, 100],
      [500, 500],
    ]);
    expect(tapesTouch(corner, strip("b", 300, 150, 400))).toBe(false);
    expect(tapesTouch(corner, strip("c", 300, 150, 485))).toBe(true);
  });
});

describe("tapeGroups", () => {
  it("joins tapes through others, in their own order", () => {
    const list = [strip("a", 100), strip("far", 600), strip("c", 180), strip("b", 140)];
    expect(ids(tapeGroups(list))).toEqual([["far"], ["a", "c", "b"]]);
  });

  it("keeps colours and layers apart, and what it is told to", () => {
    const blue = strip("b", 140, 100, 500, { color: "#8fc9e8" });
    expect(tapeGroups([strip("a", 100), blue])).toHaveLength(2);
    expect(tapeGroups([strip("a", 100), strip("b", 140, 100, 500, { layer: "l2" })])).toHaveLength(
      2,
    );
    expect(tapeGroups([strip("a", 100), strip("b", 140)], () => true)).toHaveLength(2);
    expect(
      tapeGroups([strip("a", 100), strip("b", 140, 100, 500, { color: "#E6D3A3" })]),
    ).toHaveLength(1);
  });

  it("agrees with every pair compared, on scattered tapes", () => {
    const next = random(7);
    const list = Array.from({ length: 60 }, (_, i) => {
      const x = next() * 900;
      const y = next() * 1300;
      return tape(
        `t${i}`,
        [
          [x, y],
          [x + next() * 160, y + next() * 60],
        ],
        22,
      );
    });
    const groups = tapeGroups(list);
    expect(groups.flat()).toHaveLength(60);
    const of = new Map(groups.flatMap((g, i) => g.map((t) => [t, i] as const)));
    for (const a of list) {
      for (const b of list) if (a !== b && tapesTouch(a, b)) expect(of.get(a)).toBe(of.get(b));
    }
  });

  it("stays quick on a page full of tape", () => {
    // 400 freehand tapes in one long chain; far more than a page gets.
    const list = Array.from({ length: 400 }, (_, i) => {
      const y = 20 + (i % 100) * 14;
      const x = 20 + Math.floor(i / 100) * 232;
      return tape(
        `t${i}`,
        Array.from({ length: 30 }, (_, k) => [x + k * 8, y + Math.sin(k) * 3]),
        20,
      );
    });
    const from = performance.now();
    expect(tapeGroups(list)).toHaveLength(1);
    expect(groupOutline(list)).not.toBeNull();
    expect(performance.now() - from).toBeLessThan(2000);
  });
});

describe("tapeGroupKeys", () => {
  const keyOf = (t: Stroke): string => (t.join ? t.join.split("/")[1] : t.id);

  it("follows a tape over a join to what it touches on the other page", () => {
    const left = { strokes: [strip("a", 100), strip("over", 140, 400, 1100)] };
    const mirror = strip("p1/over@p2", 140, -624, 76, { join: "p1/over" });
    const right = { strokes: [mirror, strip("b", 180, 0, 200), strip("far", 600)] };
    const third = { strokes: [strip("z", 100)] };
    const pages = [left, right, third];
    const all = ["a", "b", "over"];
    expect([...tapeGroupKeys(pages, left, left.strokes[0], keyOf)].sort()).toEqual(all);
    expect([...tapeGroupKeys(pages, right, right.strokes[1], keyOf)].sort()).toEqual(all);
  });

  it("leaves ink alone", () => {
    const page = { strokes: [strip("a", 100), { ...strip("ink", 110), tool: "pen" as const }] };
    expect([...tapeGroupKeys([page], page, page.strokes[0], keyOf)]).toEqual(["a"]);
  });
});

describe("the outline round a group", () => {
  it("is one loop round two strips that meet, exact on their long edges", () => {
    const loops = tapeOutline([strip("a", 100), strip("b", 140, 100, 300)]) ?? [];
    expect(loops).toHaveLength(1);
    const ys = loops[0].map((p) => p.y);
    // The tapes run from 80 to 160; the outline stands 1.25 px outside them.
    expect(Math.min(...ys)).toBeCloseTo(78.75, 1);
    expect(Math.max(...ys)).toBeCloseTo(161.25, 1);
  });

  it("covers what the tapes cover and nothing a few px outside, over random freehand", () => {
    const next = random(3);
    for (let round = 0; round < 6; round++) {
      const tapes = Array.from({ length: 5 }, (_, i) => {
        let x = 100 + next() * 200;
        let y = 100 + next() * 200;
        return tape(
          `t${i}`,
          Array.from({ length: 12 }, () => [(x += next() * 60 - 25), (y += next() * 60 - 25)]),
          24,
        );
      });
      const loops = tapeOutline(tapes) ?? [];
      for (let n = 0; n < 1500; n++) {
        const p = { x: next() * 700 - 50, y: next() * 700 - 50 };
        const on = tapes.some((t) => tapeContains(t, p.x, p.y, -0.5));
        const off = !tapes.some((t) => tapeContains(t, p.x, p.y, 4));
        if (on) expect(within(loops, p)).toBe(true);
        if (off) expect(within(loops, p)).toBe(false);
      }
    }
  });

  it("keeps the hole of a ring", () => {
    const ring = Array.from({ length: 41 }, (_, i) => {
      const t = (i / 40) * 2 * Math.PI;
      return [300 + 100 * Math.cos(t), 300 + 100 * Math.sin(t)];
    });
    expect(tapeOutline([tape("a", ring)])).toHaveLength(2);
  });

  it("is only used where tapes lie on tapes", () => {
    expect(groupOutline([strip("a", 100)])).toBeNull();
    const wave = tape(
      "w",
      Array.from({ length: 30 }, (_, i) => [i * 15, 100 + Math.sin(i / 4) * 20]),
    );
    expect(tapeRunsOverItself(wave)).toBe(false);
    expect(groupOutline([wave])).toBeNull();
    const rub = tape("r", [
      [100, 100],
      [400, 100],
      [400, 125],
      [100, 125],
      [100, 150],
      [400, 150],
    ]);
    expect(tapeRunsOverItself(rub)).toBe(true);
    expect(groupOutline([rub])).toHaveLength(1);
  });

  it("is worked out again when a tape of it moves", () => {
    const group = [strip("a", 100), strip("b", 140)];
    const first = groupOutline(group);
    expect(groupOutline(group)).toBe(first);
    group[1].pts = [100, 130, 0.5, 500, 130, 0.5];
    expect(groupOutline(group)).not.toBe(first);
  });

  it("gives up on an area too large for it, and is empty for no tape", () => {
    expect(
      tapeOutline([
        strip("a", 0, 0, 9000),
        tape("b", [
          [0, 0],
          [0, 9000],
        ]),
      ]),
    ).toBeNull();
    expect(tapeOutline([])).toEqual([]);
    expect(groupOutline([])).toBeNull();
    expect(
      tapeGroups([
        tape("x", []),
        tape(
          "y",
          [
            [1, 1],
            [2, 2],
          ],
          0,
        ),
      ]),
    ).toHaveLength(2);
  });
});

describe("paintedGroups", () => {
  const painted = (...tapes: Stroke[]): string[] =>
    paintedGroups(tapes, tapeGroups(tapes)).map((group) => group.map((t) => t.id).join("+"));
  const blue = { color: "#8fc9e8" };

  it("keeps a tape of another colour over the one it was laid on", () => {
    const [a1, b, a2] = [strip("a1", 100), strip("b", 100, 200, 300, blue), strip("a2", 140)];
    expect(painted(a1, b, a2)).toEqual(["a1", "b", "a2"]);
  });

  it("paints a group as one when what was laid between lies elsewhere, or under it", () => {
    const [a1, a2] = [strip("a1", 100), strip("a2", 140)];
    expect(painted(a1, strip("b", 600, 100, 500, blue), a2)).toEqual(["b", "a1+a2"]);
    expect(painted(a1, strip("b", 175, 100, 500, blue), a2)).toEqual(["b", "a1+a2"]);
  });
});

describe("changedGroups", () => {
  const see = (...tapes: Stroke[]) => groupsSeen(tapeGroups(tapes), () => "covered");

  it("names all of a group a tape joins or leaves, and no other", () => {
    const a = strip("a", 100, 100, 900);
    const b = strip("b", 140, 100, 200);
    const far = strip("far", 600);
    const alone = see(a, far);
    const joined = see(a, b, far);
    // 2 past the tapes: where a joined outline may lie.
    expect(changedGroups(alone, joined).map((box) => box.maxX)).toEqual([902, 900]);
    expect(changedGroups(joined, alone).map((box) => box.maxX)).toEqual([900, 902]);
    expect(changedGroups(joined, joined)).toEqual([]);
  });

  it("sees a tape changed in place", () => {
    const a = strip("a", 100);
    const before = see(a);
    a.color = "#8fc9e8";
    expect(changedGroups(before, see(a))).toEqual([tapeCoverBox(a), tapeCoverBox(a)]);
  });
});

describe("a text box under tapes that lie on each other", () => {
  it("is cut where they overlap too", () => {
    const box = { x: 100, y: 80, w: 300, h: 100 };
    const clip = tapeClipPath(
      [strip("a", 110), strip("b", 130, 100, 500, { color: "#8fc9e8" })],
      box,
      1,
    );
    const points = [...clip.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
    }));
    // Shown where the polygon's fill, even-odd, holds the point.
    expect(within([points], { x: 100, y: 40 })).toBe(false);
    expect(within([points], { x: 100, y: 15 })).toBe(false);
    expect(within([points], { x: 100, y: 90 })).toBe(true);
  });
});
