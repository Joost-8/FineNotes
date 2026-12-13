import { describe, expect, it } from "vitest";
import {
  type FillInk,
  bucketFill,
  fillGrid,
  flood,
  grow,
  inkDistance,
  insidePolygon,
  lazyInk,
  nearInkFree,
  polygonArea,
  rasterInk,
  simplifyClosed,
  traceOutline,
} from "../../src/canvas/bucket-fill";

const P = 0.5;

/** A polyline through `xy` (flat), as stroke points. */
function line(xy: number[], radius = 1): FillInk {
  const pts: number[] = [];
  for (let i = 0; i < xy.length; i += 2) pts.push(xy[i], xy[i + 1], P);
  return { pts, radius };
}

/** A square outline from (x, y), side `s`, with a gap of `gap` px in its top edge. */
function square(x: number, y: number, s: number, gap = 0, radius = 1): FillInk[] {
  if (gap === 0) return [line([x, y, x + s, y, x + s, y + s, x, y + s, x, y], radius)];
  const mid = x + s / 2;
  return [
    line([mid + gap / 2, y, x + s, y, x + s, y + s, x, y + s, x, y, mid - gap / 2, y], radius),
  ];
}

/** A circle of `n` segments. */
function circle(cx: number, cy: number, r: number, n = 64, radius = 1): FillInk {
  const xy: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    xy.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return line(xy, radius);
}

const PAGE = { width: 400, height: 300 };

describe("bucketFill", () => {
  it("fills a closed square up to its ink", () => {
    const result = bucketFill({ ...PAGE, ink: square(100, 100, 100), x: 150, y: 150, gap: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const o = result.outline;
    // Closed: the last point is the first.
    expect(o[o.length - 2]).toBe(o[0]);
    expect(o[o.length - 1]).toBe(o[1]);
    // Inside the outline's centreline, under its ink, never past it.
    for (let i = 0; i < o.length; i += 2) {
      expect(o[i]).toBeGreaterThanOrEqual(99);
      expect(o[i]).toBeLessThanOrEqual(201);
      expect(o[i + 1]).toBeGreaterThanOrEqual(99);
      expect(o[i + 1]).toBeLessThanOrEqual(201);
    }
    expect(polygonArea(o)).toBeGreaterThan(97 * 97);
    expect(result.area).toBeGreaterThan(97 * 97);
    // A square stays a few corners, not a staircase.
    expect(o.length / 2).toBeLessThan(12);
  });

  it("refuses a region that leaks to the page's edge", () => {
    expect(bucketFill({ ...PAGE, ink: [], x: 50, y: 50, gap: 8 })).toEqual({
      ok: false,
      reason: "open",
    });
    // Outside the square is open too.
    const out = bucketFill({ ...PAGE, ink: square(100, 100, 100), x: 20, y: 20, gap: 0 });
    expect(out).toEqual({ ok: false, reason: "open" });
  });

  it("closes a gap narrower than the tolerance, and only that", () => {
    const ink = square(100, 100, 100, 6);
    expect(bucketFill({ ...PAGE, ink, x: 150, y: 150, gap: 0 }).ok).toBe(false);
    const closed = bucketFill({ ...PAGE, ink, x: 150, y: 150, gap: 10 });
    expect(closed.ok).toBe(true);
    if (closed.ok) {
      // The fill stops at the gap: nothing pokes far above the top edge.
      for (let i = 1; i < closed.outline.length; i += 2) {
        expect(closed.outline[i]).toBeGreaterThan(96);
      }
    }
    const wide = square(100, 100, 100, 30);
    expect(bucketFill({ ...PAGE, ink: wide, x: 150, y: 150, gap: 10 }).ok).toBe(false);
  });

  it("fills a closed outline into its sharp corners, whatever the gap choice", () => {
    // A thin wedge: a corner of 11°, narrower than the gap for 50 px.
    const ink = [line([100, 150, 360, 125, 360, 175, 100, 150])];
    const result = bucketFill({ ...PAGE, ink, x: 340, y: 150, gap: 16 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const tip = Math.min(...result.outline.filter((_, i) => i % 2 === 0));
      // Where the two lines of ink meet, not where the gap tolerance would stop (x ≈ 200).
      expect(tip).toBeLessThan(125);
    }
  });

  it("refuses a tap on the ink", () => {
    const result = bucketFill({
      ...PAGE,
      ink: square(100, 100, 100, 0, 3),
      x: 100,
      y: 150,
      gap: 0,
    });
    expect(result).toEqual({ ok: false, reason: "ink" });
  });

  it("starts beside the ink when the tap is in the widened band", () => {
    const result = bucketFill({ ...PAGE, ink: square(100, 100, 100), x: 104, y: 150, gap: 12 });
    expect(result.ok).toBe(true);
  });

  it("covers writing inside the outline: holes are not kept", () => {
    const ink = [...square(100, 100, 100), circle(150, 150, 10, 32)];
    const result = bucketFill({ ...PAGE, ink, x: 120, y: 120, gap: 0 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(insidePolygon(result.outline, 150, 150)).toBe(true);
      expect(polygonArea(result.outline)).toBeGreaterThan(97 * 97);
    }
  });

  it("never shows past the outline's outer edge, thin ink or thick, with a hook at its start", () => {
    // A hand-drawn loop: wobbly, its start hooked out across the line.
    const xy: number[] = [];
    const n = 120;
    for (let i = 0; i <= n + 6; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = 70 + 2.5 * Math.sin(a * 7) + 1.5 * Math.sin(a * 13 + 1);
      xy.push(200 + r * Math.cos(a), 150 + r * Math.sin(a));
    }
    xy.unshift(200 + 82, 150 - 4);
    const centre = line(xy).pts.filter((_, i) => i % 3 !== 2);
    const toLine = (x: number, y: number): number => {
      let best = Infinity;
      for (let i = 0; i + 3 < centre.length; i += 2) {
        const [ax, ay, bx, by] = [centre[i], centre[i + 1], centre[i + 2], centre[i + 3]];
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
        best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
      }
      return best;
    };
    for (const radius of [0.8, 1.5, 4]) {
      const result = bucketFill({ ...PAGE, ink: [line(xy, radius)], x: 200, y: 150, gap: 4 });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      for (let i = 0; i < result.outline.length; i += 2) {
        const [x, y] = [result.outline[i], result.outline[i + 1]];
        // Inside the centreline, or under the ink's inner half: never near its outer edge.
        if (!insidePolygon(centre, x, y)) expect(toLine(x, y)).toBeLessThan(radius * 0.5 + 0.8);
      }
    }
  });

  it("fills a circle to about its area", () => {
    const result = bucketFill({ ...PAGE, ink: [circle(200, 150, 60)], x: 200, y: 150, gap: 4 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const area = polygonArea(result.outline);
      expect(area).toBeGreaterThan(Math.PI * 57 * 57);
      expect(area).toBeLessThan(Math.PI * 61 * 61);
    }
  });

  it("stays inside its memory cap on a huge page, and keeps the outline short", () => {
    const result = bucketFill({
      width: 100_000,
      height: 100_000,
      ink: square(10_000, 10_000, 50_000, 0, 200),
      x: 30_000,
      y: 30_000,
      gap: 0,
      maxCells: 40_000,
      maxPoints: 50,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.outline.length / 2).toBeLessThanOrEqual(51);
    const grid = fillGrid(100_000, 100_000, 40_000);
    expect(grid && grid.w * grid.h).toBeLessThanOrEqual(40_000 * 1.02);
  });

  it("degrades on nonsense input", () => {
    expect(bucketFill({ width: 0, height: 10, ink: [], x: 1, y: 1, gap: 0 }).ok).toBe(false);
    expect(bucketFill({ ...PAGE, ink: [], x: Number.NaN, y: 1, gap: 0 }).ok).toBe(false);
    expect(bucketFill({ ...PAGE, ink: [], x: -5, y: 1, gap: 0 }).ok).toBe(false);
    const ragged: FillInk = { pts: [100, 100, P, Number.NaN, 5], radius: 1 };
    expect(bucketFill({ ...PAGE, ink: [ragged], x: 50, y: 50, gap: 0 }).ok).toBe(false);
  });
});

describe("the parts", () => {
  const grid = { w: 8, h: 6, scale: 1 };

  it("traces one cell as its four corners", () => {
    const region = new Uint8Array(48);
    region[2 * 8 + 3] = 1;
    expect(traceOutline(grid, region)).toEqual([3, 2, 4, 2, 4, 3, 3, 3]);
    expect(traceOutline(grid, new Uint8Array(48))).toEqual([]);
  });

  it("traces an L round its outside", () => {
    const region = new Uint8Array(48);
    for (const [i, j] of [
      [1, 1],
      [1, 2],
      [2, 2],
    ])
      region[j * 8 + i] = 1;
    const outline = traceOutline(grid, region);
    expect(polygonArea(outline)).toBe(3);
    expect(outline.length / 2).toBe(6);
  });

  it("floods four ways and says when it reached the edge", () => {
    const free = (k: number): boolean => k !== 9 && k !== 10;
    const result = flood(grid, free, 20);
    expect(result.open).toBe(true);
    expect(result.cells).toBe(46);
    const walls = new Set([9, 10, 11, 17, 19, 25, 26, 27]);
    const closed = flood(grid, (k) => !walls.has(k), 18);
    expect(closed).toMatchObject({ open: false, cells: 1 });
  });

  it("grows only where allowed", () => {
    const region = new Uint8Array(48);
    region[18] = 1;
    grow(grid, region, 1, (k) => k !== 19);
    expect([...region].reduce((a, b) => a + b, 0)).toBe(4);
    grow(grid, region, 1, () => true);
    expect(region[19]).toBe(1);
  });

  it("measures distance from the ink in thirds of a cell", () => {
    const mask = new Uint8Array(48);
    mask[0] = 1;
    const d = inkDistance(grid, mask);
    expect(d[0]).toBe(0);
    expect(d[1]).toBe(3);
    expect(d[9]).toBe(4);
    expect(d[2]).toBe(6);
  });

  it("rasterises a thin diagonal so a four-way flood cannot cross it", () => {
    const g = { w: 20, h: 20, scale: 1 };
    const mask = rasterInk(g, [line([0, 0, 20, 20], 0)]);
    const result = flood(g, (k) => mask[k] === 0, 19);
    expect(result.region[19 * 20]).toBe(0);
  });

  it("simplifies a staircase to its line", () => {
    const xy: number[] = [];
    for (let i = 0; i < 10; i++) xy.push(i, i, i + 1, i);
    xy.push(10, 10, 0, 10);
    const simple = simplifyClosed(xy, 0.75);
    expect(simple.length / 2).toBeLessThanOrEqual(4);
    expect(simplifyClosed([0, 0, 1, 0, 1, 1], 1)).toEqual([0, 0, 1, 0, 1, 1]);
  });

  it("tells inside from outside", () => {
    const sq = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(insidePolygon(sq, 5, 5)).toBe(true);
    expect(insidePolygon(sq, 15, 5)).toBe(false);
    expect(polygonArea(sq)).toBe(100);
  });
});

describe("bucketFill with a size limit (a scribble's fill)", () => {
  /** A seeded pseudo-random number in [0, 1), so a failure can be replayed. */
  function random(seed: number): () => number {
    let x = seed;
    return () => {
      x = (x * 1103515245 + 12345) % 2147483648;
      return x / 2147483648;
    };
  }

  // A small square with a gap, inside a large closed one, beside a circle
  // and a loose line: every way a flood can end.
  const INK = [
    ...square(30, 30, 240, 0, 1.5),
    ...square(80, 80, 40, 6, 1.5),
    circle(200, 170, 25, 48, 1.5),
    line([140, 230, 170, 250, 200, 240], 1.5),
  ];

  it("works out the same distance to the ink as the whole-grid pass", () => {
    const next = random(7);
    const grid = { w: 61, h: 47, scale: 1 };
    const mask = new Uint8Array(grid.w * grid.h);
    for (let k = 0; k < mask.length; k++) mask[k] = next() < 0.03 ? 1 : 0;
    const dist = inkDistance(grid, mask);
    for (const limit of [0, 2, 3, 4, 7, 10, 12, 31]) {
      const free = nearInkFree(grid, { mask, ensure: () => undefined }, limit);
      const got = Array.from(mask, (_, k) => free(k));
      expect(got, `limit ${limit}`).toEqual(Array.from(dist, (d) => d > limit));
    }
  });

  it("draws the same ink a tile at a time as all at once", () => {
    const grid = fillGrid(PAGE.width, PAGE.height, 50_000);
    if (!grid) throw new Error("no grid");
    const ink = [...INK, line([395, 5], 3), line([Number.NaN, 4, 10, 10, 12, 290], 2)];
    const whole = rasterInk(grid, ink);
    const lazy = lazyInk(grid, ink);
    // Drawn a cell at a time from the far end, so a tile is drawn from any of its cells.
    for (let k = whole.length - 1; k >= 0; k -= 7) {
      const i = k % grid.w;
      lazy.ensure(i, (k - i) / grid.w, i, (k - i) / grid.w);
    }
    lazy.ensure(0, 0, grid.w, grid.h);
    expect(lazy.mask.some((v) => v === 1)).toBe(true);
    expect(lazy.mask).toEqual(whole);
  });

  it("finds what it would without the limit, where the region is within it", () => {
    const next = random(11);
    const seen = { within: 0, refused: 0, ink: 0 };
    for (let n = 0; n < 40; n++) {
      const x = 20 + next() * 360;
      const y = 20 + next() * 260;
      const maxArea = 200 + next() * 70_000;
      for (const gap of [0, 8, 20]) {
        const whole = bucketFill({ ...PAGE, ink: INK, x, y, gap });
        const limited = bucketFill({ ...PAGE, ink: INK, x, y, gap, maxArea });
        const at = `(${x.toFixed(1)}, ${y.toFixed(1)}) gap ${gap} max ${maxArea.toFixed(0)}`;
        if (whole.ok && whole.area <= maxArea) {
          seen.within++;
          expect(limited, at).toEqual(whole);
        } else {
          // Refused, or (tucked under the ink, just past the limit) the same
          // region, which a scribble refuses by its area as before.
          seen.refused++;
          if (limited.ok) expect(limited, at).toEqual(whole);
          if (!whole.ok && whole.reason === "ink") {
            seen.ink++;
            expect(limited, at).toEqual(whole);
          }
        }
      }
    }
    // Every way through was tried.
    expect(seen.within).toBeGreaterThan(5);
    expect(seen.refused).toBeGreaterThan(5);
    expect(seen.ink).toBeGreaterThan(0);
  });

  it("says large, not open, for a scribble on the open page, without flooding all of it", () => {
    const result = bucketFill({ ...PAGE, ink: INK, x: 380, y: 290, gap: 8, maxArea: 500 });
    expect(result).toEqual({ ok: false, reason: "large" });
    const grid = fillGrid(PAGE.width, PAGE.height);
    if (!grid) throw new Error("no grid");
    const stopped = flood(grid, () => true, 0, 500);
    expect(stopped.over).toBe(true);
    expect(stopped.cells).toBeLessThan(510);
  });

  it("refuses the small square with a gap that lies inside the large closed one, as without the limit", () => {
    // Without the limit the exact flood finds the large square closed
    // and that is the region (too large for the scribble); never the small one.
    const at = { x: 100, y: 100, gap: 8 };
    const whole = bucketFill({ ...PAGE, ink: INK, ...at });
    expect(whole.ok && whole.area).toBeGreaterThan(50_000);
    expect(bucketFill({ ...PAGE, ink: INK, ...at, maxArea: 5000 })).toEqual({
      ok: false,
      reason: "large",
    });
  });

  it("fills the small square with a gap on the open page within the limit", () => {
    const ink = square(80, 80, 40, 6, 1.5);
    const whole = bucketFill({ ...PAGE, ink, x: 100, y: 100, gap: 8 });
    expect(whole.ok).toBe(true);
    expect(bucketFill({ ...PAGE, ink, x: 100, y: 100, gap: 8, maxArea: 5000 })).toEqual(whole);
  });
});
