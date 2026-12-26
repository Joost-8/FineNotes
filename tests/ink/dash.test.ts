/**
 * Dashed and dotted handwriting (`src/ink/dash.ts`, discussion #604): the
 * dashes stay where they are while the pen goes on, along runs of different
 * widths, and in what the eraser leaves.
 */

import { describe, expect, it } from "vitest";
import { dashPeriod, dashShows, dashStarts, inkDashOf, readDashFrom } from "../../src/ink/dash";
import { InkTracer, type InkRun, inkRuns, tracedLengths } from "../../src/ink/freehand";
import { drawnStroke } from "../../src/ink/drawn-stroke";
import { eraseCircleFromStroke, eraseRectsFromStroke } from "../../src/ink/stroke-eraser";
import { erasedPieces } from "../../src/canvas/erase-look";
import { penFor, styleOf } from "../../src/canvas/stroke-style";
import type { Stroke } from "../../src/model/document";

/** A curving line of handwriting, its pressure rising and falling. */
function scrawl(n = 80): number[] {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    pts.push(20 + i * 2.3, 50 + 18 * Math.sin(i / 6), 0.5 + 0.4 * Math.sin(i / 9));
  }
  return pts;
}

function stroke(over: Partial<Stroke> = {}): Stroke {
  return { id: "s", color: "#000000", size: 3, tool: "pen", pts: scrawl(), dash: "dash", ...over };
}

function runsOf(s: Stroke, pressure = true): InkRun[] {
  return inkRuns(s.pts, penFor(styleOf(s, pressure)), s.shape !== undefined, s.tilt);
}

/** Where the ink of dashed runs shows: the middle of each dash, to 0.1 px along the line. */
function inked(runs: readonly InkRun[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const { pts, dash } of runs) {
    if (!dash) throw new Error("solid");
    const [on, off] = dash.pattern;
    let at = dash.offset;
    for (let i = 2; i + 1 < pts.length; i += 2) {
      const dx = pts[i] - pts[i - 2];
      const dy = pts[i + 1] - pts[i - 1];
      const length = Math.hypot(dx, dy);
      const mid = on / 2;
      const first = Math.ceil((at - mid) / (on + off)) * (on + off) + mid;
      for (let m = first; m < at + length; m += on + off) {
        const t = (m - at) / length;
        out.push([pts[i - 2] + dx * t, pts[i - 1] + dy * t]);
      }
      at += length;
    }
  }
  return out;
}

const near = (a: readonly [number, number], list: readonly (readonly [number, number])[]): number =>
  Math.min(...list.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])));

describe("what is dashed", () => {
  it("is a pen's handwriting only", () => {
    expect(inkDashOf(stroke())).toEqual({ pattern: [6, 9], offset: 0 });
    expect(inkDashOf(stroke({ dash: undefined }))).toBeUndefined();
    expect(inkDashOf(stroke({ tool: "highlighter" }))).toBeUndefined();
    expect(inkDashOf(stroke({ tool: "tape" }))).toBeUndefined();
    expect(inkDashOf(stroke({ shape: "line" }))).toBeUndefined();
    expect(inkDashOf({ size: 3, tool: "pen", dash: "dot", shape: false })).toBeDefined();
  });

  it("leaves solid ink's runs as they were", () => {
    for (const run of runsOf(stroke({ dash: undefined }))) expect(run).not.toHaveProperty("dash");
  });

  it("traces the same line dashed as solid", () => {
    const plain = runsOf(stroke({ dash: undefined })).map(({ width, pts }) => ({ width, pts }));
    expect(runsOf(stroke()).map(({ width, pts }) => ({ width, pts }))).toEqual(plain);
  });

  it("is not widened by the Pencil's tilt, which would close a dotted line's gaps", () => {
    const pts = scrawl();
    const tilt = pts.filter((_, i) => i % 3 === 0).map(() => 15);
    const flat = stroke({ tilt });
    expect(Math.max(...runsOf(flat).map((run) => run.width))).toBeLessThan(3 * 1.7);
    const style = { color: "#000000", size: 3, tool: "pen" as const };
    expect(drawnStroke("a", style, pts, { tilt })).toHaveProperty("tilt");
    const dashed = drawnStroke("a", { ...style, dash: "dot" }, pts, { tilt });
    expect(dashed).not.toHaveProperty("tilt");
    expect(dashed.dash).toBe("dot");
  });
});

describe("along the line", () => {
  it("goes on from run to run, whatever their widths", () => {
    const runs = runsOf(stroke());
    expect(runs.length).toBeGreaterThan(5);
    let at = 0;
    for (const run of runs) {
      expect(run.dash?.offset).toBeCloseTo(at, 6);
      for (let i = 2; i < run.pts.length; i += 2) {
        at += Math.hypot(run.pts[i] - run.pts[i - 2], run.pts[i + 1] - run.pts[i - 1]);
      }
    }
  });

  it("puts the same dashes on the page with pressure and without", () => {
    const thick = inked(runsOf(stroke(), true));
    const even = inked(runsOf(stroke(), false));
    expect(thick).toHaveLength(even.length);
    thick.forEach((p, i) =>
      expect(Math.hypot(p[0] - even[i][0], p[1] - even[i][1])).toBeLessThan(0.01),
    );
  });

  it("never moves a dash that is drawn as the pen goes on", () => {
    const s = stroke();
    const tracer = new InkTracer(penFor(styleOf(s, true)));
    let before: InkRun[] = [];
    for (let i = 0; i < s.pts.length; i += 3) {
      tracer.push(s.pts[i], s.pts[i + 1], s.pts[i + 2]);
      const now = tracer.settled();
      before.forEach((run, r) => {
        expect(now[r].dash).toEqual(run.dash);
        expect(now[r].pts.slice(0, run.pts.length)).toEqual(run.pts);
      });
      before = now;
    }
    // Lifted, it is what was drawn wet.
    expect(tracer.runs()).toEqual(runsOf(s));
  });

  it("measures the line as it is traced", () => {
    const s = stroke({ size: 1, dash: "dash" });
    const lengths = tracedLengths(s.pts);
    expect(lengths).toHaveLength(s.pts.length / 3);
    let whole = 0;
    for (const { pts } of runsOf(s)) {
      for (let i = 2; i < pts.length; i += 2)
        whole += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    }
    expect(lengths[lengths.length - 1]).toBeCloseTo(whole, 6);
    expect(tracedLengths([])).toEqual([]);
    expect(tracedLengths([4, 4, 0.5])).toEqual([0]);
  });

  it("shows a tap as a dot", () => {
    const [run] = runsOf(stroke({ pts: [5, 5, 0.5], dash: "dot" }));
    expect(run.pts).toHaveLength(2);
    expect(dashShows(run.dash!)).toBe(true);
    expect(dashShows({ pattern: [6, 9], offset: 7 })).toBe(false);
    expect(dashShows({ pattern: [6, 9], offset: 15 })).toBe(true);
  });
});

describe("what the eraser leaves", () => {
  for (const dash of ["dash", "dot"] as const) {
    it(`keeps every ${dash} where it was, over one cut after another`, () => {
      const whole = stroke({ dash });
      const marks = inked(runsOf(whole));
      let id = 0;
      let left = [whole];
      // A pass along the line, cutting what is left again and again.
      for (const [x, y] of [
        [60, 50],
        [66, 52],
        [120, 40],
        [123, 42],
        [170, 60],
      ]) {
        left = left.flatMap((s) => eraseCircleFromStroke(s, x, y, 9, () => `p${id++}`) ?? [s]);
      }
      expect(left.length).toBeGreaterThan(1);
      for (const piece of left) {
        expect(piece.dash).toBe(dash);
        // Past the curve's first bend at the cut, every dash is one there was before.
        const [x, y] = piece.pts;
        for (const mark of inked(runsOf(piece))) {
          if (Math.hypot(mark[0] - x, mark[1] - y) < 5) continue;
          if (Math.hypot(mark[0] - piece.pts.at(-3)!, mark[1] - piece.pts.at(-2)!) < 5) continue;
          expect(near(mark, marks)).toBeLessThan(0.12);
        }
      }
    });
  }

  it("keeps the dashes in place over hundreds of even dabs along the line", () => {
    const pts: number[] = [];
    for (let x = 0; x <= 400; x += 2.3) pts.push(x, 50, 0.5);
    const whole = stroke({ pts });
    const marks = inked(runsOf(whole));
    let left = [whole];
    for (let x = 0; x <= 245; x += 0.7) {
      left = left.flatMap((s) => eraseCircleFromStroke(s, x, 50, 5, () => "p") ?? [s]);
    }
    expect(left).toHaveLength(1);
    const after = inked(runsOf(left[0]));
    expect(after.length).toBeGreaterThan(5);
    for (const mark of after) expect(near(mark, marks)).toBeLessThan(0.05);
  });

  it("measures a line whose last point is there twice, and keeps the ink at its end", () => {
    const pts = [0, 0, 0.5, 10, 0, 0.5, 20, 0, 0.5, 20, 0, 0.5];
    expect(tracedLengths(pts).at(-1)).toBeCloseTo(20, 6);
  });

  it("starts the first piece as the stroke did, and stores no phase for it", () => {
    const [first, second] = eraseCircleFromStroke(stroke(), 100, 50, 25, () => "p")!;
    expect(first).not.toHaveProperty("dashFrom");
    expect(second.dashFrom).toBeGreaterThan(0);
    expect(second.dashFrom).toBeLessThan(dashPeriod("dash"));
  });

  it("drops a piece that lies wholly in a gap: ink nobody could see", () => {
    // 2 on, 3 off at width 10: ink to 20, gap to 50.
    const line = stroke({ size: 10, pts: [0, 0, 0.5, 200, 0, 0.5] });
    const cut = [
      { minX: 10, maxX: 20, minY: -5, maxY: 5 },
      { minX: 48, maxX: 200, minY: -5, maxY: 5 },
    ];
    const left = eraseRectsFromStroke(line, cut, () => "p")!;
    expect(left).toHaveLength(1);
    expect(left[0].pts[0]).toBe(0);
  });

  it("leaves a solid stroke's and a shape's pieces as they were", () => {
    for (const s of [stroke({ dash: undefined }), stroke({ shape: "path" })]) {
      expect(dashStarts(s, [s.pts.slice(0, 9)])).toBeUndefined();
      for (const piece of eraseCircleFromStroke(s, 100, 50, 25, () => "p")!) {
        expect(piece).not.toHaveProperty("dashFrom");
      }
    }
  });

  it("greys nothing in a gap", () => {
    // Size 3 from x = 10: ink to 16, gap to 25.
    const s = stroke({ pts: [10, 0, 0.5, 100, 0, 0.5] });
    expect(erasedPieces(s, [{ minX: 20, maxX: 22, minY: -5, maxY: 5 }])).toEqual([]);
  });

  it("greys the erased part's own dashes", () => {
    const s = stroke({ dash: "dot" });
    const marks = inked(runsOf(s));
    const grey = erasedPieces(s, [{ minX: 70, maxX: 130, minY: 0, maxY: 100 }]);
    expect(grey).toHaveLength(1);
    for (const mark of inked(runsOf(grey[0])).slice(2, -2)) {
      expect(near(mark, marks)).toBeLessThan(0.12);
    }
  });
});

describe("a stored start", () => {
  it("is a place in the pattern, or nothing", () => {
    expect(readDashFrom(1.234, "dash")).toBe(1.23);
    expect(readDashFrom(6, "dash")).toBe(1);
    expect(readDashFrom(-1, "dash")).toBe(4);
    expect(readDashFrom(0, "dash")).toBeUndefined();
    expect(readDashFrom(4.999, "dash")).toBeUndefined();
    for (const bad of ["1", null, NaN, Infinity]) expect(readDashFrom(bad, "dot")).toBeUndefined();
    expect(readDashFrom(1, undefined)).toBeUndefined();
  });
});
