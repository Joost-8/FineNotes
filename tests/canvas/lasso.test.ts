/**
 * `src/canvas/lasso.ts` — the lasso's loop, its hit rules and the geometry of
 * the selection it makes.
 */

import { describe, expect, it } from "vitest";
import {
  selectionPatchBounds,
  DEFAULT_LASSO_FILTER,
  LASSO_FILTER_KEYS,
  LassoPath,
  type Polygon,
  STROKE_SAMPLES,
  anchorCorner,
  boundsCorner,
  boxInLasso,
  clampGroupDelta,
  cornerScale,
  crossPageDelta,
  dropPageAt,
  hitSelectionCorner,
  isLoneShape,
  startsWithHandles,
  joinedDelta,
  minScaleForSide,
  paperBox,
  scaleBounds,
  lassoFilterOf,
  lassoModeOf,
  lassoTakesStroke,
  pointInPolygon,
  polygonOf,
  rectLoop,
  selectionBounds,
  strokeInLasso,
  strokeKind,
  strokeShareInside,
  strokeTouchesLasso,
  textBoxFrame,
  smoothPath,
} from "../../src/canvas/lasso";
import type { ImageElement, Stroke, TextBoxElement } from "../../src/model/document";

const PAGE = { width: 800, height: 1000 };

function poly(pts: number[]): Polygon {
  const p = polygonOf(pts);
  if (!p) throw new Error("not a polygon");
  return p;
}

/** An axis-aligned square loop. */
function square(x0: number, y0: number, x1: number, y1: number): Polygon {
  return poly([x0, y0, x1, y0, x1, y1, x0, y1]);
}

/** A straight stroke from (x0, y) to (x1, y), `n` points. */
function line(x0: number, x1: number, y = 50, n = 11): number[] {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) pts.push(x0 + ((x1 - x0) * i) / (n - 1), y, 0.5);
  return pts;
}

function stroke(pts: number[], extra: Partial<Stroke> = {}): Stroke {
  return { id: "s1", color: "#000", size: 2, tool: "pen", pts, ...extra };
}

describe("lasso settings", () => {
  it("reads the mode, defaulting to freehand", () => {
    expect(lassoModeOf("rect")).toBe("rect");
    expect(lassoModeOf("freehand")).toBe("freehand");
    expect(lassoModeOf("lines")).toBe("lines");
    expect(lassoModeOf("single")).toBe("single");
    expect(lassoModeOf(undefined)).toBe("freehand");
    expect(lassoModeOf("marquee")).toBe("freehand");
  });

  it("sanitises a stored filter, keeping only booleans and defaulting to on", () => {
    expect(lassoFilterOf(undefined)).toEqual(DEFAULT_LASSO_FILTER);
    expect(lassoFilterOf(null)).toEqual(DEFAULT_LASSO_FILTER);
    expect(lassoFilterOf("images")).toEqual(DEFAULT_LASSO_FILTER);
    const f = lassoFilterOf({ images: false, arrows: "no", shapes: 0, extra: false });
    expect(f).toEqual({ ...DEFAULT_LASSO_FILTER, images: false });
    // A fresh object each time: the default is never handed out to be mutated.
    expect(lassoFilterOf({})).not.toBe(DEFAULT_LASSO_FILTER);
    // Inherited members are not keys.
    expect(lassoFilterOf(Object.create({ images: false }))).toEqual(DEFAULT_LASSO_FILTER);
  });

  it("has a switch for graphs, on in a filter stored before graphs existed", () => {
    expect(LASSO_FILTER_KEYS).toContain("graphs");
    expect(lassoFilterOf({ graphs: false }).graphs).toBe(false);
    expect(lassoFilterOf({ tables: false }).graphs).toBe(true);
  });

  it("has a switch for tables, kept from a stored filter", () => {
    expect(LASSO_FILTER_KEYS).toContain("tables");
    expect(lassoFilterOf({ tables: false }).tables).toBe(false);
    // A filter stored before tables existed takes them, as before.
    expect(lassoFilterOf({ images: false }).tables).toBe(true);
  });

  it("names every switch, all on by default", () => {
    expect([...LASSO_FILTER_KEYS].sort()).toEqual(Object.keys(DEFAULT_LASSO_FILTER).sort());
    for (const key of LASSO_FILTER_KEYS) expect(DEFAULT_LASSO_FILTER[key]).toBe(true);
  });

  it("sorts strokes into handwriting, shapes and arrows", () => {
    expect(strokeKind({})).toBe("handwriting");
    expect(strokeKind({ shape: "rect" })).toBe("shape");
    expect(strokeKind({ shape: "line" })).toBe("shape");
    expect(strokeKind({ shape: "star" })).toBe("shape");
    expect(strokeKind({ shape: "arrow" })).toBe("arrow");
  });

  it("lets each switch keep its own kind of stroke out", () => {
    const all = DEFAULT_LASSO_FILTER;
    expect(lassoTakesStroke({}, all)).toBe(true);
    expect(lassoTakesStroke({}, { ...all, handwriting: false })).toBe(false);
    expect(lassoTakesStroke({ shape: "circle" }, { ...all, handwriting: false })).toBe(true);
    expect(lassoTakesStroke({ shape: "circle" }, { ...all, shapes: false })).toBe(false);
    expect(lassoTakesStroke({ shape: "arrow" }, { ...all, shapes: false })).toBe(true);
    expect(lassoTakesStroke({ shape: "arrow" }, { ...all, arrows: false })).toBe(false);
  });
});

describe("LassoPath", () => {
  it("clamps points to the page it started on", () => {
    const path = new LassoPath(PAGE);
    path.add({ x: -40, y: 20 });
    path.add({ x: 900, y: 1200 });
    expect(path.points).toEqual([0, 20, 800, 1000]);
  });

  it("drops points closer than the spacing, and non-finite ones", () => {
    const path = new LassoPath(PAGE, 5);
    expect(path.add({ x: 10, y: 10 })).toBe(true);
    expect(path.add({ x: 12, y: 12 })).toBe(false);
    expect(path.add({ x: 20, y: 10 })).toBe(true);
    expect(path.add({ x: Number.NaN, y: 10 })).toBe(false);
    expect(path.count).toBe(2);
  });

  it("thins a very long loop instead of growing without bound", () => {
    const path = new LassoPath(PAGE, 1, 100);
    for (let i = 0; i < 1000; i++) {
      const a = (i / 1000) * Math.PI * 2;
      path.add({ x: 400 + 300 * Math.cos(a), y: 500 + 300 * Math.sin(a) });
    }
    expect(path.count).toBeLessThanOrEqual(100);
    expect(path.count).toBeGreaterThan(20);
    // The first point survives every thinning, and the loop still closes
    // round the whole circle.
    expect(path.points[0]).toBeCloseTo(700, 6);
    expect(path.points[1]).toBeCloseTo(500, 6);
    const n = path.points.length;
    expect(Math.hypot(path.points[n - 2] - 700, path.points[n - 1] - 500)).toBeLessThan(40);
  });

  it("keeps the newest point when thinning an even count", () => {
    const path = new LassoPath(PAGE, 0, 4);
    for (let i = 0; i < 5; i++) path.add({ x: i * 10, y: 0 });
    // 5 points > 4: kept 0, 20, 40 (every other one, which includes the newest).
    expect(path.points).toEqual([0, 0, 20, 0, 40, 0]);
    const other = new LassoPath(PAGE, 0, 5);
    for (let i = 0; i < 6; i++) other.add({ x: i * 10, y: 0 });
    // 6 points > 5: every other one is 0, 20, 40, and the newest (50) is appended.
    expect(other.points).toEqual([0, 0, 20, 0, 40, 0, 50, 0]);
  });
});

describe("rectLoop", () => {
  it("normalises the corners and clamps to the page", () => {
    expect(rectLoop({ x: 300, y: 400 }, { x: 100, y: 200 }, PAGE)).toEqual([
      100, 200, 300, 200, 300, 400, 100, 400,
    ]);
    expect(rectLoop({ x: -10, y: -10 }, { x: 900, y: 50 }, PAGE)).toEqual([
      0, 0, 800, 0, 800, 50, 0, 50,
    ]);
  });
});

describe("pointInPolygon", () => {
  it("needs three vertices", () => {
    expect(polygonOf([0, 0, 10, 10])).toBeNull();
    expect(polygonOf([0, 0, 10, 0, 10])).toBeNull();
    // A trailing odd coordinate is ignored.
    expect(polygonOf([0, 0, 10, 0, 10, 10, 99])?.pts).toEqual([0, 0, 10, 0, 10, 10]);
  });

  it("tells inside from outside for a convex loop", () => {
    const p = square(0, 0, 100, 100);
    expect(pointInPolygon(50, 50, p)).toBe(true);
    expect(pointInPolygon(150, 50, p)).toBe(false);
    expect(pointInPolygon(50, -1, p)).toBe(false);
  });

  it("handles a concave loop", () => {
    // A "U": the notch between the arms is outside.
    const u = poly([0, 0, 30, 0, 30, 70, 70, 70, 70, 0, 100, 0, 100, 100, 0, 100]);
    expect(pointInPolygon(15, 50, u)).toBe(true);
    expect(pointInPolygon(50, 30, u)).toBe(false);
    expect(pointInPolygon(50, 85, u)).toBe(true);
  });

  it("is even–odd on a self-crossing loop", () => {
    // A figure eight (bow tie): both lobes are inside, the crossing's
    // surroundings above and below it are outside.
    const bow = poly([0, 0, 100, 100, 100, 0, 0, 100]);
    expect(pointInPolygon(10, 50, bow)).toBe(true);
    expect(pointInPolygon(90, 50, bow)).toBe(true);
    expect(pointInPolygon(50, 10, bow)).toBe(false);
    expect(pointInPolygon(50, 90, bow)).toBe(false);
    // A loop wrapped twice round the same square: its middle is covered twice
    // and reads as outside, as an even–odd fill draws it.
    const twice = poly([0, 0, 100, 0, 100, 100, 0, 100, 0, 0, 100, 0, 100, 100, 0, 100]);
    expect(pointInPolygon(50, 50, twice)).toBe(false);
  });
});

describe("strokes", () => {
  it("selects a stroke with at least half of its length inside — and not below", () => {
    // Samples sit at the midpoints of 64 equal pieces: the lasso edge at
    // x = 50 holds exactly 32 of them.
    const s = stroke(line(0, 100));
    expect(strokeShareInside(s.pts, square(-10, 0, 50, 100))).toBe(0.5);
    expect(strokeInLasso(s, square(-10, 0, 50, 100))).toBe(true);
    expect(strokeShareInside(s.pts, square(-10, 0, 49, 100))).toBe(31 / STROKE_SAMPLES);
    expect(strokeInLasso(s, square(-10, 0, 49, 100))).toBe(false);
    expect(strokeInLasso(s, square(-10, 0, 200, 100))).toBe(true);
    expect(strokeInLasso(s, square(200, 0, 300, 100))).toBe(false);
  });

  it("judges a sparse shape by its length, not its vertex count", () => {
    // A two-point line: its endpoints alone would read 50 % for a lasso
    // round one end. By length, a lasso round the first 30 % leaves it out.
    const twoPoint = stroke([0, 50, 0.5, 100, 50, 0.5], { shape: "line" });
    expect(strokeInLasso(twoPoint, square(-10, 0, 30, 100))).toBe(false);
    expect(strokeInLasso(twoPoint, square(-10, 0, 70, 100))).toBe(true);
    // A rectangle outline with one corner outside is still mostly inside.
    const rect = stroke([0, 0, 0.5, 100, 0, 0.5, 100, 100, 0.5, 0, 100, 0.5, 0, 0, 0.5], {
      shape: "rect",
    });
    expect(strokeInLasso(rect, poly([-10, -10, 110, -10, 110, 60, 60, 110, -10, 110]))).toBe(true);
  });

  it("treats a dot, or a stroke that never moved, as one point", () => {
    expect(strokeShareInside([50, 50, 0.5], square(0, 0, 100, 100))).toBe(1);
    expect(strokeShareInside([50, 50, 0.5, 50, 50, 0.5], square(0, 0, 10, 10))).toBe(0);
    expect(strokeShareInside([], square(0, 0, 10, 10))).toBe(0);
  });

  it("reads whole points only on a ragged array", () => {
    // The trailing `999` is half a point and must not become a coordinate.
    const ragged = [...line(0, 100, 50, 3), 999];
    expect(strokeShareInside(ragged, square(-10, 0, 200, 100))).toBe(1);
  });

  it("walks past zero-length segments", () => {
    const pts = [0, 50, 0.5, 0, 50, 0.5, 100, 50, 0.5, 100, 50, 0.5];
    expect(strokeShareInside(pts, square(-10, 0, 50, 100))).toBe(0.5);
  });
});

describe("the any-part rule", () => {
  it("takes a stroke with any part inside, where the half rule does not", () => {
    // A tenth of the line inside: the half rule leaves it, any part takes it.
    const s = stroke(line(0, 100));
    expect(strokeInLasso(s, square(-10, 0, 10, 100))).toBe(false);
    expect(strokeInLasso(s, square(-10, 0, 10, 100), true)).toBe(true);
    expect(strokeTouchesLasso(s.pts, square(200, 0, 300, 100))).toBe(false);
    // The default stays the half rule.
    expect(strokeInLasso(s, square(-10, 0, 50, 100), false)).toBe(true);
  });

  it("takes a stroke that crosses the loop's edge", () => {
    // Its first point inside, the rest out past the loop's right edge.
    const crossing = stroke(line(40, 300, 50, 27));
    expect(strokeTouchesLasso(crossing.pts, square(0, 0, 50, 100))).toBe(true);
    expect(strokeInLasso(crossing, square(0, 0, 50, 100))).toBe(false);
  });

  it("takes a straight shape the loop cuts through without holding either end", () => {
    // A two-point line through a narrow loop: no point of it is inside, but
    // the piece between the crossings is, so it counts.
    const twoPoint = [0, 50, 0.5, 100, 50, 0.5];
    const narrow = square(40, 0, 60, 100);
    expect(pointInPolygon(0, 50, narrow) || pointInPolygon(100, 50, narrow)).toBe(false);
    expect(strokeTouchesLasso(twoPoint, narrow)).toBe(true);
    // A rectangle outline the loop crosses one side of.
    const rect = [0, 0, 0.5, 100, 0, 0.5, 100, 100, 0.5, 0, 100, 0.5, 0, 0, 0.5];
    expect(strokeTouchesLasso(rect, square(40, -20, 60, 20))).toBe(true);
    // A loop drawn inside an unfilled rectangle, touching none of its sides.
    expect(strokeTouchesLasso(rect, square(20, 20, 80, 80))).toBe(false);
  });

  it("takes a stroke that only touches the loop at one point", () => {
    // An end resting on the loop's left edge.
    expect(strokeTouchesLasso([0, 50, 0.5, 50, 50, 0.5], square(50, 0, 100, 100))).toBe(true);
    // A level line grazing the tip of a triangle pointing up at it.
    const tip = poly([0, 0, 20, 40, -20, 40]);
    expect(strokeTouchesLasso([-50, 0, 0.5, 50, 0, 0.5], tip)).toBe(true);
    // Half a px above the tip it misses.
    expect(strokeTouchesLasso([-50, -0.5, 0.5, 50, -0.5, 0.5], tip)).toBe(false);
    // A dot on the line counts; a dot beside it does not.
    expect(strokeTouchesLasso([50, 30, 0.5], square(50, 0, 100, 100))).toBe(true);
    expect(strokeTouchesLasso([49, 30, 0.5], square(50, 0, 100, 100))).toBe(false);
  });

  it("leaves a stroke in a concave loop's bay, inside its bounds but outside the loop", () => {
    // A C-shaped loop open to the right; the stroke sits in its mouth.
    const c = poly([0, 0, 100, 0, 100, 20, 20, 20, 20, 80, 100, 80, 100, 100, 0, 100]);
    expect(strokeTouchesLasso(line(40, 90, 50), c)).toBe(false);
    expect(strokeTouchesLasso(line(10, 90, 50), c)).toBe(true);
  });

  it("reads whole points only, and nothing from an empty stroke", () => {
    expect(strokeTouchesLasso([], square(0, 0, 10, 10))).toBe(false);
    // The trailing 5 is half a point: (5, ?) must not become a coordinate.
    expect(strokeTouchesLasso([200, 200, 0.5, 5], square(0, 0, 10, 10))).toBe(false);
  });

  it("agrees with testing every point and every edge, on long random loops", () => {
    // The banded edges are a shortcut: on wobbly loops and scribbles it must
    // answer exactly as the brute force does.
    let seed = 7;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const meets = (a: number[], b: number[], c: number[], d: number[]): boolean => {
      const cr = (p: number[], q: number[], r: number[]): number =>
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      const box =
        Math.max(a[0], b[0]) >= Math.min(c[0], d[0]) &&
        Math.max(c[0], d[0]) >= Math.min(a[0], b[0]) &&
        Math.max(a[1], b[1]) >= Math.min(c[1], d[1]) &&
        Math.max(c[1], d[1]) >= Math.min(a[1], b[1]);
      return box && cr(c, d, a) * cr(c, d, b) <= 0 && cr(a, b, c) * cr(a, b, d) <= 0;
    };
    for (let trial = 0; trial < 40; trial++) {
      const loop: number[] = [];
      const n = 30 + Math.floor(random() * 300);
      for (let i = 0; i < n; i++) {
        const angle = (i / n) * Math.PI * 2;
        const r = 150 + random() * 120;
        loop.push(400 + r * Math.cos(angle), 400 + r * Math.sin(angle));
      }
      const lasso = poly(loop);
      const pts: number[] = [];
      let x = random() * 800;
      let y = random() * 800;
      for (let i = 0; i < 20; i++) {
        pts.push(x, y, 0.5);
        x += (random() - 0.5) * 120;
        y += (random() - 0.5) * 120;
      }
      let brute = false;
      for (let i = 0; i < pts.length && !brute; i += 3) {
        if (pointInPolygon(pts[i], pts[i + 1], lasso)) brute = true;
      }
      for (let i = 3; i < pts.length && !brute; i += 3) {
        for (let j = 0; j < loop.length && !brute; j += 2) {
          const k = (j + 2) % loop.length;
          const a = [pts[i - 3], pts[i - 2]];
          const b = [pts[i], pts[i + 1]];
          if (meets(a, b, [loop[j], loop[j + 1]], [loop[k], loop[k + 1]])) brute = true;
        }
      }
      expect(strokeTouchesLasso(pts, lasso)).toBe(brute);
    }
  });
});

describe("isLoneShape", () => {
  const stroke = (shape?: Stroke["shape"]): Stroke => ({
    id: "s",
    color: "#000",
    size: 2,
    tool: "pen",
    pts: [0, 0, 0.5, 10, 10, 0.5],
    ...(shape ? { shape } : {}),
  });
  const none = { images: [], textBoxes: [] };

  it("is one shape and nothing else: it shows its corner handles at once", () => {
    expect(isLoneShape({ strokes: [stroke("rect")], ...none })).toBe(true);
    expect(isLoneShape({ strokes: [stroke("line")], ...none, tables: [], graphs: [] })).toBe(true);
  });

  it("is not handwriting, two shapes, or a shape with anything beside it", () => {
    expect(isLoneShape({ strokes: [stroke()], ...none })).toBe(false);
    expect(isLoneShape({ strokes: [stroke("rect"), stroke("line")], ...none })).toBe(false);
    expect(isLoneShape({ strokes: [stroke("rect")], images: [{}], textBoxes: [] })).toBe(false);
    expect(isLoneShape({ strokes: [stroke("rect")], images: [], textBoxes: [{}] })).toBe(false);
    expect(isLoneShape({ strokes: [stroke("rect")], ...none, tables: [{}] })).toBe(false);
    expect(isLoneShape({ strokes: [], ...none })).toBe(false);
  });
});

describe("startsWithHandles", () => {
  it("shows the resize handles at once for anything a rectangle lasso dragged out", () => {
    expect(startsWithHandles({ lone: false, connector: false, mode: "rect" })).toBe(true);
  });

  it("starts other lassos and taps without them, unless the selection is a lone shape", () => {
    for (const mode of ["freehand", "lines", "single"] as const) {
      expect(startsWithHandles({ lone: false, connector: false, mode })).toBe(false);
      expect(startsWithHandles({ lone: true, connector: false, mode })).toBe(true);
    }
    expect(startsWithHandles({ lone: false, connector: false })).toBe(false);
    expect(startsWithHandles({ lone: true, connector: false })).toBe(true);
  });

  it("keeps the handles of the selection a duplicate copies, shown or not", () => {
    expect(startsWithHandles({ lone: false, connector: false, kept: true })).toBe(true);
    expect(startsWithHandles({ lone: false, connector: false, kept: false })).toBe(false);
  });

  it("gives a lone connector its bend handles, never the resize frame, even from a rectangle", () => {
    expect(startsWithHandles({ lone: true, connector: true, mode: "rect" })).toBe(false);
    expect(startsWithHandles({ lone: true, connector: true })).toBe(false);
  });
});

describe("boxInLasso", () => {
  it("selects a box whose centre is inside, even if most of it is not", () => {
    // A small lasso round the centre of a big picture.
    expect(boxInLasso({ x: 0, y: 0, w: 400, h: 300 }, square(190, 140, 210, 160))).toBe(true);
  });

  it("selects a box mostly inside although its centre is not", () => {
    // An L-shaped lasso missing the box's lower right, centre included. Of
    // the 5 × 5 grid (cell centres at 10, 30 … 90) it holds the two top rows
    // and two columns of the three rows below: 10 + 6 = 16 of 25.
    const box = { x: 0, y: 0, w: 100, h: 100 };
    const l = poly([0, 0, 100, 0, 100, 45, 45, 45, 45, 100, 0, 100]);
    expect(pointInPolygon(50, 50, l)).toBe(false);
    expect(boxInLasso(box, l)).toBe(true);
    // A thinner L holds one row and one column: 5 + 4 = 9 of 25.
    const thin = poly([0, 0, 100, 0, 100, 25, 25, 25, 25, 100, 0, 100]);
    expect(boxInLasso(box, thin)).toBe(false);
  });

  it("leaves out a box barely touched", () => {
    expect(boxInLasso({ x: 0, y: 0, w: 100, h: 100 }, square(90, 90, 200, 200))).toBe(false);
    expect(boxInLasso({ x: 0, y: 0, w: 100, h: 100 }, square(300, 300, 400, 400))).toBe(false);
  });

  it("reads a rotated picture in its own frame", () => {
    // A long thin picture turned 90°: it now stands upright round its centre.
    const upright = { x: 0, y: 45, w: 100, h: 10, rotation: Math.PI / 2 };
    // Its centre is (50, 50); a lasso round a vertical strip there holds it all.
    expect(boxInLasso(upright, square(40, -10, 60, 45))).toBe(false);
    expect(boxInLasso(upright, square(40, -10, 60, 110))).toBe(true);
    // A horizontal strip through its middle holds its centre, so it is selected.
    expect(boxInLasso(upright, square(0, 40, 100, 60))).toBe(true);
    // Unrotated, the same top strip would have held none of it.
    expect(boxInLasso({ x: 0, y: 45, w: 100, h: 10 }, square(0, -10, 100, 30))).toBe(false);
    // Rotated, the upper half of the upright picture (y 0..45) is 2 of 5 rows.
    expect(boxInLasso(upright, square(0, -10, 100, 45))).toBe(false);
  });

  it("never selects an empty box", () => {
    expect(boxInLasso({ x: 10, y: 10, w: 0, h: 10 }, square(0, 0, 100, 100))).toBe(false);
  });
});

describe("selection geometry", () => {
  it("bounds strokes by their ink, images by their rotation, text by its frame", () => {
    const s = stroke([10, 10, 0.5, 20, 30, 0.5], { size: 4 });
    expect(selectionBounds([s], [], [])).toEqual({ minX: 8, minY: 8, maxX: 22, maxY: 32 });
    const turned = { x: 0, y: 45, w: 100, h: 10, rotation: Math.PI / 2 };
    const b = selectionBounds([], [turned], []);
    expect(b?.minX).toBeCloseTo(45, 6);
    expect(b?.maxY).toBeCloseTo(100, 6);
    expect(selectionBounds([], [], [{ x: 5, y: 6, w: 7, h: 8 }])).toEqual({
      minX: 5,
      minY: 6,
      maxX: 12,
      maxY: 14,
    });
    const all = selectionBounds([s], [turned], [{ x: 200, y: 6, w: 7, h: 8 }]);
    expect(all?.maxX).toBe(207);
    expect(all?.minY).toBeCloseTo(0, 6);
    expect(selectionBounds([], [], [])).toBeNull();
    // A stroke with no whole point contributes nothing.
    expect(selectionBounds([stroke([1, 2])], [], [])).toBeNull();
  });

  it("keeps the selection's centre on the page", () => {
    const b = { minX: 100, minY: 100, maxX: 200, maxY: 200 };
    expect(clampGroupDelta(b, 10, -20, PAGE)).toEqual({ dx: 10, dy: -20 });
    expect(clampGroupDelta(b, -500, 0, PAGE)).toEqual({ dx: -150, dy: 0 });
    expect(clampGroupDelta(b, 0, 2000, PAGE)).toEqual({ dx: 0, dy: 850 });
  });

  it("drops on the page under the pen, or the nearest one between pages", () => {
    const boxes = [
      { x: 20, y: 20, width: 800, height: 1000 },
      { x: 20, y: 1060, width: 800, height: 1000 },
      { x: 20, y: 2100, width: 400, height: 600 },
    ];
    expect(dropPageAt(boxes, { x: 400, y: 500 })).toBe(0);
    expect(dropPageAt(boxes, { x: 400, y: 1500 })).toBe(1);
    // In the gap, nearer the second page.
    expect(dropPageAt(boxes, { x: 400, y: 1045 })).toBe(1);
    // Exactly between: the earlier page.
    expect(dropPageAt(boxes, { x: 400, y: 1040 })).toBe(0);
    // Off to the side of a narrow last page, and past the end.
    expect(dropPageAt(boxes, { x: 700, y: 2400 })).toBe(2);
    expect(dropPageAt(boxes, { x: 400, y: 9000 })).toBe(2);
    expect(dropPageAt([], { x: 0, y: 0 })).toBe(-1);
  });

  it("lands a move onto another page wholly on it, answered in its own page's space", () => {
    const from = { x: 20, y: 20, width: 800, height: 1000 };
    const to = { x: 20, y: 1060, width: 800, height: 1000 };
    const b = { minX: 100, minY: 900, maxX: 200, maxY: 1000 };
    // Moved down 300: top 1200 in p1's space, 160 in p2's, all on p2.
    expect(crossPageDelta(b, 0, 300, from, to)).toEqual({ dx: 0, dy: 300 });
    // Not hanging over the target's top edge: its top lands on it.
    expect(crossPageDelta(b, 0, 50, from, to)).toEqual({ dx: 0, dy: 1040 - 900 });
    // Nor its side, nor its foot.
    expect(crossPageDelta(b, -500, 300, from, to)).toEqual({ dx: -100, dy: 300 });
    // Its top at 900 of p2's 1000, its foot on p2's foot: 1940 in p1's space.
    expect(crossPageDelta(b, 0, 2000, from, to)).toEqual({ dx: 0, dy: 1940 - 900 });
    // Bigger than the page: from the page's corner.
    const tall = { minX: 100, minY: 0, maxX: 200, maxY: 1500 };
    expect(crossPageDelta(tall, 0, 1200, from, to)).toEqual({ dx: 0, dy: 1040 });
    // On its own page it is the plain clamp.
    expect(crossPageDelta(b, 0, 300, from, from)).toEqual(clampGroupDelta(b, 0, 300, from));
  });

  it("with the pages joined, lets a move lie over the join, its centre on the paper", () => {
    // Two joined pages, no gap, and their paper.
    const boxes = [
      { x: 20, y: 20, width: 800, height: 1000 },
      { x: 20, y: 1020, width: 800, height: 1000 },
    ];
    const paper = paperBox(boxes);
    expect(paper).toEqual({ x: 20, y: 20, width: 800, height: 2000 });
    const b = { minX: 100, minY: 900, maxX: 200, maxY: 1000 };
    // Half over the join: no clamp to either page.
    expect(joinedDelta(b, 0, 50, boxes[0], paper)).toEqual({ dx: 0, dy: 50 });
    // Down into the second page, in the first page's space.
    expect(joinedDelta(b, 30, 700, boxes[0], paper)).toEqual({ dx: 30, dy: 700 });
    // Its centre stops at the paper's foot (2000 in p1's space), and its side.
    expect(joinedDelta(b, 0, 5000, boxes[0], paper)).toEqual({ dx: 0, dy: 2000 - 950 });
    expect(joinedDelta(b, -500, 0, boxes[0], paper)).toEqual({ dx: -150, dy: 0 });
    // From the second page up onto the first: its centre stops at the paper's top.
    const low = { minX: 100, minY: 100, maxX: 200, maxY: 200 };
    expect(joinedDelta(low, 0, -5000, boxes[1], paper)).toEqual({ dx: 0, dy: -1150 });
    // No pages, no paper.
    expect(paperBox([])).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it("lets a selection already off the page stay, but not go further out", () => {
    const off = { minX: -300, minY: 100, maxX: -100, maxY: 200 };
    expect(clampGroupDelta(off, -50, 0, PAGE)).toEqual({ dx: 0, dy: 0 });
    expect(clampGroupDelta(off, 50, 0, PAGE)).toEqual({ dx: 50, dy: 0 });
  });

  it("frames a text box by its own height, or the measured one", () => {
    const auto: TextBoxElement = {
      id: "t1",
      x: 1,
      y: 2,
      w: 3,
      text: "",
      color: "#000",
      fontSize: 16,
    };
    expect(textBoxFrame(auto, 40)).toEqual({ x: 1, y: 2, w: 3, h: 40 });
    expect(textBoxFrame({ ...auto, h: 90 }, 40)).toEqual({ x: 1, y: 2, w: 3, h: 90 });
    expect(textBoxFrame(auto, -5).h).toBe(0);
  });

  it("reads a placed image as the rectangle it covers", () => {
    const image: ImageElement = { id: "i1", path: "a.png", x: 0, y: 0, w: 100, h: 100 };
    expect(boxInLasso(image, square(-10, -10, 60, 60))).toBe(true);
  });
});

describe("smoothPath", () => {
  // Round three sides of a square, as a lasso drawn round from (0, 100).
  const square = [0, 100, 0, 0, 100, 0, 100, 100];

  it("rounds a rough rectangle's corners, keeping the path's size", () => {
    const smooth = smoothPath(square, 2);
    const xs = smooth.filter((_, i) => i % 2 === 0);
    const ys = smooth.filter((_, i) => i % 2 === 1);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(100);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(100);
    // No corner left at its tip; still spans the square.
    const nearCorner = (x: number, y: number): boolean => Math.hypot(x, y) < 10;
    expect(xs.some((x, i) => nearCorner(x, ys[i]))).toBe(false);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(80);
  });

  it("keeps both ends where the pen came down and lifted, so the closing edge is straight", () => {
    const smooth = smoothPath(square, 2);
    expect(smooth.slice(0, 2)).toEqual([0, 100]);
    expect(smooth.slice(-2)).toEqual([100, 100]);
    // Nothing else sits on the line between the ends: the loop closes in one straight edge.
    const ys = smooth.filter((_, i) => i % 2 === 1);
    expect(ys.filter((y) => y === 100)).toHaveLength(2);
  });

  it("keeps a loop's own wobble: it stays that person's loop", () => {
    const wobbly: number[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = 100 + 12 * Math.sin(5 * a);
      wobbly.push(r * Math.cos(a), r * Math.sin(a));
    }
    const smooth = smoothPath(wobbly, 2);
    const radii: number[] = [];
    for (let i = 0; i < smooth.length; i += 2) radii.push(Math.hypot(smooth[i], smooth[i + 1]));
    expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(15);
  });

  it("returns too short a path as it is, dropping a dangling coordinate", () => {
    expect(smoothPath([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    expect(smoothPath([1, 2, 3, 4, 5])).toEqual([1, 2, 3, 4]);
    expect(smoothPath(square, 0)).toEqual(square);
  });

  it("does not change the path it was given", () => {
    const copy = [...square];
    smoothPath(square);
    expect(square).toEqual(copy);
  });
});

describe("resizing a selection by its corners", () => {
  const b = { minX: 100, minY: 200, maxX: 300, maxY: 300 };

  it("names each corner and the one across from it", () => {
    expect(boundsCorner(b, "nw")).toEqual({ x: 100, y: 200 });
    expect(boundsCorner(b, "se")).toEqual({ x: 300, y: 300 });
    expect(anchorCorner(b, "nw")).toEqual({ x: 300, y: 300 });
    expect(anchorCorner(b, "ne")).toEqual({ x: 100, y: 300 });
    expect(anchorCorner(b, "sw")).toEqual({ x: 300, y: 200 });
  });

  it("hits a corner across its radius outside, and only its quarter inside", () => {
    expect(hitSelectionCorner(b, { x: 85, y: 190 }, 22)).toBe("nw");
    expect(hitSelectionCorner(b, { x: 310, y: 310 }, 22)).toBe("se");
    expect(hitSelectionCorner(b, { x: 200, y: 250 }, 22)).toBeNull();
    expect(hitSelectionCorner(b, { x: 60, y: 200 }, 22)).toBeNull();
    // A small frame: the middle still moves it.
    const small = { minX: 0, minY: 0, maxX: 20, maxY: 20 };
    expect(hitSelectionCorner(small, { x: 10, y: 10 }, 22)).toBeNull();
    expect(hitSelectionCorner(small, { x: 3, y: 3 }, 22)).toBe("nw");
    expect(hitSelectionCorner(small, { x: 18, y: 4 }, 22)).toBe("ne");
    // Outside, the nearer corner wins.
    expect(hitSelectionCorner(small, { x: 22, y: -2 }, 22)).toBe("ne");
  });

  it("scales along the diagonal about the opposite corner", () => {
    expect(cornerScale(b, "se", { x: 500, y: 400 }, 0, Infinity)).toBeCloseTo(2);
    expect(cornerScale(b, "nw", { x: 200, y: 250 }, 0, Infinity)).toBeCloseTo(0.5);
    // Straying off the diagonal follows its projection.
    expect(cornerScale(b, "se", { x: 500, y: 300 }, 0, Infinity)).toBeCloseTo(1.8);
    // Across the anchor it stops at the minimum, never flips.
    expect(cornerScale(b, "se", { x: 0, y: 0 }, 0.25, Infinity)).toBe(0.25);
    expect(cornerScale(b, "se", { x: 5000, y: 5000 }, 0, 3)).toBe(3);
  });

  it("stays at 1 for a box with no extent or a bad pointer", () => {
    const dot = { minX: 5, minY: 5, maxX: 5, maxY: 5 };
    expect(cornerScale(dot, "se", { x: 50, y: 50 }, 0, Infinity)).toBe(1);
    expect(cornerScale(b, "se", { x: Number.NaN, y: 0 }, 0, Infinity)).toBe(1);
    expect(minScaleForSide(dot, 30)).toBe(1);
  });

  it("works for a flat selection, such as one straight line", () => {
    const line = { minX: 0, minY: 10, maxX: 400, maxY: 10 };
    expect(cornerScale(line, "se", { x: 200, y: 999 }, 0, Infinity)).toBeCloseTo(0.5);
    expect(minScaleForSide(line, 40)).toBeCloseTo(0.1);
  });

  it("floors the longer side, never above a scale of 1", () => {
    expect(minScaleForSide(b, 50)).toBeCloseTo(0.25);
    expect(minScaleForSide(b, 400)).toBe(1);
    expect(minScaleForSide(b, -5)).toBe(0);
  });

  it("scales bounds about an anchor", () => {
    expect(scaleBounds(b, { x: 100, y: 200 }, 2)).toEqual({
      minX: 100,
      minY: 200,
      maxX: 500,
      maxY: 400,
    });
    expect(scaleBounds(b, { x: 300, y: 300 }, 0.5)).toEqual({
      minX: 200,
      minY: 250,
      maxX: 300,
      maxY: 300,
    });
  });

  it("matches the bounds of the elements ScaleElements scales, stroke widths included", () => {
    const s: Stroke = {
      id: "s",
      color: "#000",
      size: 4,
      tool: "pen",
      pts: [10, 20, 0.5, 50, 80, 0.5],
    };
    const before = selectionBounds([s], [], [])!;
    const anchor = anchorCorner(before, "se");
    const k = 1.7;
    const scaled: Stroke = {
      ...s,
      size: s.size * k,
      pts: s.pts.map((v, i) =>
        i % 3 === 2
          ? v
          : (i % 3 === 0 ? anchor.x : anchor.y) + (v - (i % 3 === 0 ? anchor.x : anchor.y)) * k,
      ),
    };
    const after = selectionBounds([scaled], [], [])!;
    const expected = scaleBounds(before, anchor, k);
    expect(after.minX).toBeCloseTo(expected.minX);
    expect(after.minY).toBeCloseTo(expected.minY);
    expect(after.maxX).toBeCloseTo(expected.maxX);
    expect(after.maxY).toBeCloseTo(expected.maxY);
  });
});

describe("the patch a lasso selection's screenshot takes (FineNotes#210)", () => {
  const loop = { minX: 100, minY: 50, maxX: 400, maxY: 300 };
  // Ink picked up by the loop reaches past it on the left and stops short on the right.
  const picked = { minX: 80, minY: 90, maxX: 350, maxY: 280 };
  const area = { pageId: "p1", loop, picked };

  it("is the loop as drawn, not the bounds of the ink it picked up", () => {
    expect(selectionPatchBounds(area, "p1", picked, 8)).toEqual(loop);
  });

  it("follows the selection when it is moved", () => {
    const moved = { minX: 110, minY: 70, maxX: 380, maxY: 260 };
    expect(selectionPatchBounds(area, "p1", moved, 8)).toEqual({
      minX: 130,
      minY: 30,
      maxX: 430,
      maxY: 280,
    });
  });

  it("falls back to the selection's bounds with a margin once it was resized or is another", () => {
    const resized = { minX: 80, minY: 90, maxX: 500, maxY: 400 };
    expect(selectionPatchBounds(area, "p1", resized, 8)).toEqual({
      minX: 72,
      minY: 82,
      maxX: 508,
      maxY: 408,
    });
    expect(selectionPatchBounds(area, "p2", picked, 8)).toEqual({
      minX: 72,
      minY: 82,
      maxX: 358,
      maxY: 288,
    });
    expect(selectionPatchBounds(null, "p1", picked, 0)).toEqual(picked);
  });

  it("is nothing without a selection", () => {
    expect(selectionPatchBounds(area, "p1", null, 8)).toBeNull();
  });
});
