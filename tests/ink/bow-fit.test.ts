/**
 * A held U or parabola becomes a clean curve (src/ink/bow-fit.ts,
 * FineNotes#556), and a V, an L or an S does not.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Pt, evenSides, fitBow } from "../../src/ink/bow-fit";
import { arcHandlesAt } from "../../src/ink/arc-edit";
import { recognizeShape } from "../../src/ink/shape-recognizer";
import { arc, pencilInk, polyline, rotate } from "./ink-synth";

/** y = x², `h` high and `w` to the left, opening up; `right` as far to the right. */
function parabola(w: number, h: number, right = w): Pt[] {
  return Array.from({ length: 81 }, (_, i) => {
    const t = -1 + ((1 + right / w) * i) / 80;
    return { x: 300 + w * t, y: 300 + h * (1 - t * t) };
  });
}

/** A written U: upright legs and a round bottom, its right end `lower`. */
function letterU(w: number, h: number, lower = 0): Pt[] {
  return [
    { x: 300 - w, y: 300 },
    ...arc(300, 300 + h - w, w, w, 180, -180, 40),
    { x: 300 + w, y: 300 + lower },
  ];
}

/** A V whose tip is rounded to radius `r`, its legs straight. */
function roundedV(w: number, h: number, r: number): Pt[] {
  const half = Math.atan2(w, h);
  const cy = 300 + h - r / Math.sin(half);
  const turn = 180 - (2 * half * 180) / Math.PI;
  return [
    { x: 300 - w, y: 300 },
    ...arc(300, cy, r, r, 90 + turn / 2, -turn, 20),
    { x: 300 + w, y: 300 },
  ];
}

const xy = (pts: readonly number[]): Pt[] =>
  Array.from({ length: pts.length / 3 }, (_, i) => ({ x: pts[i * 3], y: pts[i * 3 + 1] }));

const held = (points: readonly Pt[], seed: number): ReturnType<typeof recognizeShape> =>
  recognizeShape(pencilInk(points, seed, { hook: seed % 2 ? 7 : 0 }), { held: true });

/** The furthest `points` get from the line `from` they were drawn along. */
function offLine(points: readonly Pt[], from: readonly Pt[]): number {
  const near = (p: Pt): number => {
    let best = Infinity;
    for (let i = 1; i < from.length; i++) {
      const [a, b] = [from[i - 1], from[i]];
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
      const f = Math.max(0, Math.min(1, along));
      best = Math.min(best, Math.hypot(a.x + dx * f - p.x, a.y + dy * f - p.y));
    }
    return best;
  };
  return Math.max(...points.map(near));
}

/** How far the curve is from its own mirror image across the upright line half way between its ends. */
function unevenness(points: readonly Pt[]): number {
  const n = points.length - 1;
  const mid = (points[0].x + points[n].x) / 2;
  return Math.max(
    ...points.map((p, i) => Math.hypot(p.x - (2 * mid - points[n - i].x), p.y - points[n - i].y)),
  );
}

describe("a held U or parabola", () => {
  const drawn: Array<[string, Pt[]]> = [];
  for (const [w, h] of [
    [80, 60],
    [80, 100],
    [80, 160],
    [80, 240],
    [150, 200],
  ]) {
    drawn.push([`a parabola ${w * 2} wide and ${h} high`, parabola(w, h)]);
  }
  for (const [w, h] of [
    [80, 100],
    [80, 160],
    [80, 240],
    [60, 300],
  ]) {
    drawn.push([`a U ${w * 2} wide and ${h} high`, letterU(w, h)]);
  }
  drawn.push(["a parabola on its side", rotate(parabola(100, 160), 90, 300, 300)]);
  drawn.push(["a parabola opening down", rotate(parabola(100, 160), 180, 300, 300)]);

  it.each(drawn)("snaps: %s", (_name, points) => {
    for (let seed = 1; seed <= 6; seed++) expect(held(points, seed)?.kind).toBe("arc");
  });

  it("follows the ink, the same on both sides, its middle handle at the bottom", () => {
    const result = held(parabola(80, 160), 3)!;
    const p = xy(result.pts);
    // Even, and its ends level: drawn that way but for the hand.
    expect(unevenness(p)).toBeLessThan(0.05);
    const drawnAt = parabola(80, 160);
    for (const q of p) {
      expect(Math.min(...drawnAt.map((d) => Math.hypot(d.x - q.x, d.y - q.y)))).toBeLessThan(10);
    }
    const at = arcHandlesAt(result.pts)!;
    expect(at[4]).toBeCloseTo((at[0] + at[8]) / 2, 1);
    expect(at[5]).toBeCloseTo(Math.max(...p.map((q) => q.y)), 1);
  });

  // y = x² from -4 to 4 is twice as high as wide: as sharp at its tip as a V.
  it.each([
    [40, 160],
    [60, 240],
    [40, 240],
    [60, 300],
  ])("snaps a narrow parabola: %i to each side and %i high", (w, h) => {
    const points = parabola(w, h);
    for (let seed = 1; seed <= 8; seed++) {
      const result = held(points, seed);
      expect(result?.kind).toBe("arc");
      expect(offLine(xy(result!.pts), points)).toBeLessThan(10);
    }
  });

  it("snaps a parabola with one short side, its middle handle at the vertex", () => {
    const points = parabola(90, 220, 45);
    for (let seed = 1; seed <= 8; seed++) {
      const result = held(points, seed);
      expect(result?.kind).toBe("arc");
      const at = arcHandlesAt(result!.pts)!;
      expect(Math.abs(at[4] - 300)).toBeLessThan(8);
    }
  });

  it.each([
    [50, 100],
    [80, 160],
    [80, 180],
    [150, 300],
  ])("a U %i to each side and %i high keeps its mouth: no horseshoe", (w, h) => {
    const points = letterU(w, h);
    for (let seed = 1; seed <= 8; seed++) {
      const p = xy(held(points, seed)!.pts);
      expect(Math.abs(p[p.length - 1].x - p[0].x - 2 * w)).toBeLessThan(6);
      expect(offLine(p, points)).toBeLessThan(0.035 * Math.hypot(2 * w, h));
    }
  });

  it("one end drawn a little lower: level, and still on the ink", () => {
    for (const lower of [5, 10, 15]) {
      for (const points of [
        parabola(80, 240, 80 * Math.sqrt(1 - lower / 240)),
        letterU(80, 240, lower),
      ]) {
        for (let seed = 1; seed <= 8; seed++) {
          const p = xy(held(points, seed)!.pts);
          expect(p[0].y).toBeCloseTo(p[p.length - 1].y, 1);
          // Half of what the ends differ by, and the fit's own few px.
          expect(offLine(p, points)).toBeLessThan(lower / 2 + 9);
          expect(Math.abs((p[0].x + p[p.length - 1].x) / 2 - 300)).toBeLessThan(5);
        }
      }
    }
  });

  it("levels one drawn a few degrees off, and leaves one that leans", () => {
    const near = xy(held(rotate(parabola(100, 160), 5, 300, 300), 2)!.pts);
    expect(near[0].y).toBeCloseTo(near[near.length - 1].y, 1);
    const leaning = xy(held(rotate(parabola(100, 160), 25, 300, 300), 2)!.pts);
    expect(Math.abs(leaning[0].y - leaning[leaning.length - 1].y)).toBeGreaterThan(50);
  });

  it("keeps a longer side longer", () => {
    const uneven = parabola(100, 200).slice(0, 70);
    const p = xy(held(uneven, 4)!.pts);
    expect(p[p.length - 1].y - p[0].y).toBeGreaterThan(60);
  });

  it("only when held: a lifted U stays ink", () => {
    for (const [name, points] of drawn) {
      expect(recognizeShape(pencilInk(points, 5))?.kind ?? null, name).not.toBe("arc");
    }
  });

  it("reads as itself again", () => {
    const once = held(parabola(80, 160), 3)!;
    const again = recognizeShape(once.pts, { held: true })!;
    expect(again.kind).toBe("arc");
    const [a, b] = [xy(once.pts), xy(again.pts)];
    expect(b).toHaveLength(a.length);
    a.forEach((p, i) => expect(Math.hypot(p.x - b[i].x, p.y - b[i].y)).toBeLessThan(1.5));
  });
});

describe("what is not one, held", () => {
  it.each([
    ["a V", polyline(220, 300, 300, 460, 380, 300)],
    ["a flat V", polyline(200, 300, 300, 380, 400, 300)],
    ["a V with a rounded tip", roundedV(80, 160, 12)],
    ["a rounded L", [...arc(130, 270, 30, 30, 180, -90, 12)]],
    ["a U with square corners", polyline(100, 100, 100, 300, 300, 300, 300, 100)],
    ["a tall J", [{ x: 300, y: 100 }, ...arc(270, 300, 30, 30, 0, 180, 20)]],
    ["an S", [...arc(200, 180, 70, 70, 20, -250, 48), ...arc(200, 320, 70, 70, 200, 250, 48)]],
    ["one hump of a wave and half the next", arcs()],
    [
      "a loop",
      [{ x: 200, y: 450 }, ...arc(300, 200, 60, 90, 150, 240, 40), { x: 400, y: 450 }].reverse(),
    ],
  ] as Array<[string, Pt[]]>)("does not take %s", (name, points) => {
    const full =
      name === "a rounded L" ? [{ x: 100, y: 100 }, ...points, { x: 260, y: 300 }] : points;
    for (let seed = 1; seed <= 6; seed++) {
      const ink = xy(pencilInk(full, seed, { hook: seed % 2 ? 7 : 0 }));
      expect(fitBow(ink, 250)).toBeNull();
      // A J and a hump the circle fit takes, as it did before; the rest nothing does.
      if (!/J|hump/.test(name)) expect(held(full, seed)?.kind).not.toBe("arc");
    }
  });

  it("real letters written large: a U is taken, a V or an L only when round", () => {
    const { strokes } = JSON.parse(readFileSync("tests/ink/fixtures/uji-u-v-l.json", "utf8")) as {
      strokes: Array<{ letter: string; xy: number[] }>;
    };
    const taken: Record<string, number> = { U: 0, V: 0, L: 0 };
    for (const { letter, xy: flat } of strokes) {
      const pts: number[] = [];
      for (let i = 0; i + 1 < flat.length; i += 2) pts.push(flat[i], flat[i + 1], 0.5);
      if (recognizeShape(pts, { held: true })?.kind === "arc") taken[letter]++;
    }
    // Of 30 each. The U's left out end in a cursive tail. The
    // V's taken are drawn round, or curved enough to be a parabola. The L's
    // have a round corner; the circle fit took three before there was a bow.
    expect(taken.U).toBeGreaterThanOrEqual(16);
    expect(taken.V).toBeLessThanOrEqual(8);
    expect(taken.L).toBeLessThanOrEqual(7);
  });

  it("nothing at all of a dot or a line", () => {
    expect(fitBow([], 10)).toBeNull();
    const dot = { x: 5, y: 5 };
    expect(fitBow([dot, dot, dot], 10)).toBeNull();
    expect(fitBow([dot, { x: 90, y: 5 }], 85)).toBeNull();
    expect(fitBow(parabola(80, 160), 0)).toBeNull();
  });
});

function arcs(): Pt[] {
  return Array.from({ length: 121 }, (_, i) => ({
    x: 100 + i * 3,
    y: 300 - 80 * Math.sin((i / 80) * Math.PI),
  }));
}

describe("evenSides", () => {
  it("makes a curve its own mirror image, its ends staying, and leaves an even one", () => {
    const crooked = [
      { x: 0, y: 0 },
      { x: 10, y: 40 },
      { x: 60, y: 60 },
      { x: 90, y: 30 },
      { x: 100, y: 0 },
    ];
    const even = evenSides(crooked);
    expect(unevenness(even)).toBeLessThan(1e-9);
    expect([even[0], even[4]]).toEqual([crooked[0], crooked[4]]);
    expect(evenSides(even)).toEqual(even);
    const same = { x: 1, y: 1 };
    expect(evenSides([same, { x: 5, y: 5 }, same])).toEqual([same, { x: 5, y: 5 }, same]);
  });
});
