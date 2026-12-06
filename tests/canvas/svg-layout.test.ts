/**
 * A typeset formula's SVG (MathJax's output) read into a layout: transforms,
 * path data, outlines reached through `<use>`, bars, and everything that is
 * left to the built-in layout instead.
 */

import { describe, expect, it } from "vitest";
import {
  IDENTITY,
  type SvgReader,
  parseSvgPath,
  parseTransform,
  svgToLayout,
} from "../../src/canvas/svg-layout";

interface Node {
  tag: string;
  attrs?: Record<string, string>;
  kids?: Node[];
}

const el = (tag: string, attrs: Record<string, string> = {}, kids: Node[] = []): Node => ({
  tag,
  attrs,
  kids,
});
const reader: SvgReader<Node> = {
  kind: (n) => n.tag,
  attr: (n, name) => n.attrs?.[name],
  children: (n) => n.kids ?? [],
};

/**
 * A formula as MathJax writes one: 1000 units to the em, the outlines in
 * `<defs>`, the content under the flip from font units to the page's y-down.
 * Its box reaches 750 units above the baseline and 250 below.
 */
function formula(content: Node[], svg: Record<string, string> = {}): Node {
  return el("svg", { width: "2ex", viewBox: "0 -750 1000 1000", ...svg }, [
    el("defs", {}, [el("path", { id: "G1", d: "M0 0L500 0L500 700Z" })]),
    el("g", { transform: "scale(1,-1)" }, content),
  ]);
}
const use = (id: string, transform?: string): Node =>
  el("use", { "xlink:href": `#${id}`, ...(transform ? { transform } : {}) });

describe("reading a transform", () => {
  it("reads translate, scale and matrix", () => {
    expect(parseTransform("translate(1,2)")).toEqual([1, 0, 0, 1, 1, 2]);
    expect(parseTransform("translate(7)")).toEqual([1, 0, 0, 1, 7, 0]);
    expect(parseTransform("scale(1,-1)")).toEqual([1, 0, 0, -1, 0, 0]);
    expect(parseTransform("scale(2)")).toEqual([2, 0, 0, 2, 0, 0]);
    expect(parseTransform("matrix(1,2,3,4,5,6)")).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("applies a list left to right, as SVG does", () => {
    // Scaled first, then moved.
    expect(parseTransform("translate(10 20) scale(2)")).toEqual([2, 0, 0, 2, 10, 20]);
    expect(parseTransform("translate(1,2),scale(2)")).toEqual([2, 0, 0, 2, 1, 2]);
  });

  it("takes nothing as the identity and refuses what it does not read", () => {
    expect(parseTransform(undefined)).toEqual(IDENTITY);
    expect(parseTransform("")).toEqual(IDENTITY);
    expect(parseTransform("rotate(90)")).toBeNull();
    expect(parseTransform("translate(1,2) skewX(3)")).toBeNull();
    expect(parseTransform("translate(a,2)")).toBeNull();
    expect(parseTransform("translate(1,2) junk")).toBeNull();
  });
});

describe("reading path data", () => {
  it("reads absolute and relative commands", () => {
    expect(parseSvgPath("M10 20L30 40Z")).toEqual([["M", 10, 20], ["L", 30, 40], ["Z"]]);
    expect(parseSvgPath("m10 20l5 5")).toEqual([
      ["M", 10, 20],
      ["L", 15, 25],
    ]);
  });

  it("takes pairs after a move as lines", () => {
    expect(parseSvgPath("M0 0 10 10 20 0")).toEqual([
      ["M", 0, 0],
      ["L", 10, 10],
      ["L", 20, 0],
    ]);
  });

  it("resolves H and V", () => {
    expect(parseSvgPath("M0 0H10V5H0Z")).toEqual([
      ["M", 0, 0],
      ["L", 10, 0],
      ["L", 10, 5],
      ["L", 0, 5],
      ["Z"],
    ]);
  });

  it("reads curves and reflects the control point for S and T", () => {
    expect(parseSvgPath("M0 0C1 2 3 4 5 6")).toEqual([
      ["M", 0, 0],
      ["C", 1, 2, 3, 4, 5, 6],
    ]);
    expect(parseSvgPath("M0 0C0 1 1 1 2 0S4 -1 4 0")).toEqual([
      ["M", 0, 0],
      ["C", 0, 1, 1, 1, 2, 0],
      ["C", 3, -1, 4, -1, 4, 0],
    ]);
    expect(parseSvgPath("M0 0Q1 1 2 0T4 0")).toEqual([
      ["M", 0, 0],
      ["Q", 1, 1, 2, 0],
      ["Q", 3, -1, 4, 0],
    ]);
  });

  it("reads numbers written close together, as font data is", () => {
    expect(parseSvgPath("M5.5-3.5L.5.5")).toEqual([
      ["M", 5.5, -3.5],
      ["L", 0.5, 0.5],
    ]);
    expect(parseSvgPath("M1e1 0")).toEqual([["M", 10, 0]]);
  });

  it("goes on from the start of the subpath after a close", () => {
    expect(parseSvgPath("M10 10L20 10Zm5 5l1 1")).toEqual([
      ["M", 10, 10],
      ["L", 20, 10],
      ["Z"],
      ["M", 15, 15],
      ["L", 16, 16],
    ]);
  });

  it("refuses arcs and data that does not add up", () => {
    expect(parseSvgPath("M0 0A1 1 0 0 1 2 2")).toBeNull();
    expect(parseSvgPath("10 20")).toBeNull();
    expect(parseSvgPath("M0")).toBeNull();
    expect(parseSvgPath("M0 0L1")).toBeNull();
    expect(parseSvgPath("M0 0Z 5")).toBeNull();
    expect(parseSvgPath("")).toEqual([]);
  });
});

describe("laying out a typeset formula", () => {
  it("draws the outline where its transforms put it, scaled to the size", () => {
    const layout = svgToLayout(
      formula([
        { tag: "#text" },
        el("g", {}, [use("G1", "translate(100,0)")]),
        el("rect", { x: "0", y: "220", width: "1000", height: "60" }),
      ]),
      reader,
      20,
    );
    expect(layout).not.toBeNull();
    if (!layout) return;
    // 1000 units to the em, 20 px to the em: 0.02 px a unit.
    expect(layout.w).toBeCloseTo(20, 5);
    expect(layout.a).toBeCloseTo(15, 5);
    expect(layout.d).toBeCloseTo(5, 5);
    expect(layout.ops).toHaveLength(2);
    expect(layout.ops[0]).toEqual({
      k: "path",
      w: 0,
      fill: true,
      d: [["M", 2, 0], ["L", 12, 0], ["L", 12, -14], ["Z"]],
    });
    // A fraction's bar: above the baseline, 1.2 px thick across the width.
    const bar = layout.ops[1];
    expect(bar.k).toBe("rule");
    if (bar.k !== "rule") return;
    expect(bar.x).toBe(0);
    expect(bar.y).toBeCloseTo(-5.6, 5);
    expect(bar.w).toBeCloseTo(20, 5);
    expect(bar.h).toBeCloseTo(1.2, 5);
  });

  it("sets the left edge at the box's own left", () => {
    const layout = svgToLayout(
      formula([use("G1")], { viewBox: "100 -750 900 1000", width: "1.8ex" }),
      reader,
      20,
    );
    const op = layout?.ops[0];
    expect(op?.k).toBe("path");
    if (op?.k !== "path") return;
    // The outline's own left (0) is 100 units left of the box.
    expect(op.d[0]).toEqual(["M", -2, 0]);
    expect(layout?.w).toBeCloseTo(18, 5);
  });

  it("draws an outline once for each place it is used", () => {
    const layout = svgToLayout(formula([use("G1"), use("G1", "translate(600,0)")]), reader, 10);
    expect(layout?.ops).toHaveLength(2);
    const [a, b] = layout?.ops ?? [];
    if (a?.k !== "path" || b?.k !== "path") throw new Error("paths expected");
    expect(a.d[0]).toEqual(["M", 0, 0]);
    expect(b.d[0]).toEqual(["M", 6, 0]);
  });

  it("takes the size of a unit from the SVG's own width", () => {
    // 4ex wide for the same box: 500 units to the em, so the em is twice as many px.
    const layout = svgToLayout(formula([use("G1")], { width: "4ex" }), reader, 20);
    expect(layout?.w).toBeCloseTo(40, 5);
  });

  it("keeps 1000 units to the em when the width says nothing sensible", () => {
    expect(svgToLayout(formula([use("G1")], { width: "9px" }), reader, 20)?.w).toBeCloseTo(20, 5);
    expect(svgToLayout(formula([use("G1")], { width: "0ex" }), reader, 20)?.w).toBeCloseTo(20, 5);
    expect(svgToLayout(formula([use("G1")], { width: "90ex" }), reader, 20)?.w).toBeCloseTo(20, 5);
  });

  it("draws a bar under a turn as a path", () => {
    const layout = svgToLayout(
      formula([
        el("rect", {
          x: "0",
          y: "0",
          width: "100",
          height: "100",
          transform: "matrix(1,1,0,1,0,0)",
        }),
      ]),
      reader,
      20,
    );
    expect(layout?.ops).toHaveLength(1);
    const op = layout?.ops[0];
    expect(op?.k).toBe("path");
    if (op?.k !== "path") return;
    expect(op.d.map((s) => s[0])).toEqual(["M", "L", "L", "L", "Z"]);
  });

  it("leaves a formula to the built-in layout when it holds what it does not draw", () => {
    const cases: Record<string, Node[]> = {
      "a nested svg (a stretched bracket's clipped pieces)": [el("svg", {}, [use("G1")])],
      text: [el("text", {}, [])],
      "an outline that is not there": [use("MISSING")],
      "a formula MathJax could not read": [el("g", { "data-mml-node": "merror" }, [use("G1")])],
      "a transform it does not read": [el("g", { transform: "rotate(45)" }, [use("G1")])],
      "something it does not know": [el("circle", { r: "5" })],
      "nothing at all": [],
    };
    for (const [what, content] of Object.entries(cases)) {
      expect([what, svgToLayout(formula(content), reader, 20)]).toEqual([what, null]);
    }
    const arc = el("svg", { width: "2ex", viewBox: "0 -750 1000 1000" }, [
      el("defs", {}, [el("path", { id: "A", d: "M0 0A1 1 0 0 1 2 2" })]),
      el("g", {}, [use("A")]),
    ]);
    expect(svgToLayout(arc, reader, 20)).toBeNull();
    expect(svgToLayout(formula([use("G1")], { viewBox: "0 0 0 0" }), reader, 20)).toBeNull();
    expect(svgToLayout(formula([use("G1")], { viewBox: "" }), reader, 20)).toBeNull();
    expect(svgToLayout(formula([use("G1")]), reader, 0)).toBeNull();
  });

  it("gives up on a tree nested without end rather than run out of stack", () => {
    let node: Node = use("G1");
    for (let i = 0; i < 200; i++) node = el("g", {}, [node]);
    expect(svgToLayout(formula([node]), reader, 20)).toBeNull();
  });
});
