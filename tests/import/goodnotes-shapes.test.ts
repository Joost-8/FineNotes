import { describe, expect, it } from "vitest";
import {
  hasShapeGeometry,
  readShape,
  shapeStroke,
  type GoodnotesShape,
} from "../../src/import/goodnotes-shapes";
import { GOODNOTES_UNITS_PER_MM, layerId, readGoodnotes } from "../../src/import/goodnotes";
import { Message } from "../../src/import/protobuf";
import { PAGE_PX_PER_MM } from "../../src/model/units";
import { delimited, goodnotesFiles, pb, type PbField } from "./builders";

// Field 9 as the real files lay it out (see goodnotes-shapes.ts); the real
// records themselves are read in goodnotes.test.ts ("shapes (FineNotes#442)").
const point = (field: number, x: number, y: number): PbField => [
  field,
  {
    msg: [
      [1, { f32: x }],
      [2, { f32: y }],
    ],
  },
];
const polyline = (...pts: Array<[number, number]>): PbField[] => [
  [1, { msg: pts.map(([x, y]) => point(1, x, y)) }],
  [15, { f32: 1.5 }],
];
const frame = (field: 3 | 4, centre: [number, number], size: [number, number], turn?: number) =>
  [
    [
      field,
      {
        msg: [
          point(1, ...centre),
          point(2, ...size),
          ...(turn === undefined ? [] : [[3, { f32: turn }] as PbField]),
        ],
      },
    ],
  ] as PbField[];
const shape = (fields: PbField[]): GoodnotesShape | null => readShape(Message.parse(pb(fields)));

describe("readShape", () => {
  it("finds no shape in a plain stroke's empty field 9, or none at all", () => {
    expect(readShape(undefined)).toBeNull();
    expect(shape([])).toBeNull();
    expect(shape([[5, { msg: [[2, { int: 1 }]] }]])).toBeNull();
  });

  it("reads a polyline as a line, a closed shape or an elbow", () => {
    expect(shape(polyline([0, 0], [10, 0]))).toEqual({
      kind: "line",
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      width: 1.5,
    });
    expect(shape(polyline([0, 0], [10, 0], [5, 8], [0.2, 0.1]))?.kind).toBe("triangle");
    const quad = shape(polyline([0, 0], [10, 0], [10, 8], [0, 8], [0, 0]));
    expect(quad?.kind).toBe("polygon");
    expect(quad?.points[4]).toEqual(quad?.points[0]);
    expect(shape(polyline([0, 0], [10, 0], [10, 8]))?.kind).toBe("path");
    // A loop that does not quite close is an open path.
    expect(shape(polyline([0, 0], [10, 0], [5, 8], [1, 1]))?.kind).toBe("path");
    expect(shape(polyline([0, 0]))).toBeNull();
  });

  it("reads a quadratic curve through its control point, densely", () => {
    const curve = shape([
      [2, { msg: [point(1, 0, 0), point(2, 50, -40), point(3, 100, 0)] }],
      [15, { f32: 2 }],
    ]);
    expect(curve?.kind).toBe("path");
    expect(curve?.points).toHaveLength(33);
    expect(curve?.points[0]).toEqual({ x: 0, y: 0 });
    expect(curve?.points[16].x).toBeCloseTo(50, 5);
    expect(curve?.points[16].y).toBeCloseTo(-20, 5);
    expect(curve?.points[32].x).toBeCloseTo(100, 5);
    // A chain: start, then control and end pairs.
    const chain = shape([
      [
        2,
        {
          msg: [point(1, 0, 0), point(2, 5, 5), point(3, 10, 0), point(4, 15, -5), point(5, 20, 0)],
        },
      ],
    ]);
    expect(chain?.points).toHaveLength(65);
    // Two points, or a control point without its end, are no curve.
    expect(shape([[2, { msg: [point(1, 0, 0), point(2, 5, 5)] }]])).toBeNull();
    expect(
      shape([[2, { msg: [point(1, 0, 0), point(2, 5, 5), point(3, 9, 9), point(4, 1, 1)] }]]),
    ).toBeNull();
  });

  it("reads a rectangle from its centre and size, turned when it has a turn", () => {
    const rect = shape(frame(3, [50, 30], [20, 10]));
    expect(rect?.kind).toBe("rect");
    expect(rect?.points).toEqual([
      { x: 40, y: 25 },
      { x: 60, y: 25 },
      { x: 60, y: 35 },
      { x: 40, y: 35 },
      { x: 40, y: 25 },
    ]);
    const turned = shape(frame(3, [0, 0], [20, 10], Math.PI / 2));
    expect(turned?.points[0].x).toBeCloseTo(5, 5);
    expect(turned?.points[0].y).toBeCloseTo(-10, 5);
  });

  it("reads an ellipse from its centre, radii and turn", () => {
    const flat = shape(frame(4, [100, 50], [20, 5]));
    expect(flat?.kind).toBe("ellipse");
    expect(flat?.points).toHaveLength(65);
    // From the top, clockwise.
    expect(flat?.points[0].x).toBeCloseTo(100, 5);
    expect(flat?.points[0].y).toBeCloseTo(45, 5);
    expect(flat?.points[16].x).toBeCloseTo(120, 5);
    const upright = shape(frame(4, [0, 0], [20, 5], Math.PI / 2));
    const ys = upright?.points.map((p) => p.y) ?? [];
    expect(Math.max(...ys)).toBeCloseTo(20, 5);
  });

  it("refuses frames without a size, and points it cannot read", () => {
    expect(shape(frame(3, [50, 30], [0, 10]))).toBeNull();
    expect(shape(frame(4, [50, 30], [10, -1]))).toBeNull();
    expect(shape([[3, { msg: [point(1, 1, 1)] }]])).toBeNull();
    expect(shape([[1, { msg: [point(1, 0, 0), [1, { int: 7 }]] }]])).toBeNull();
    expect(
      shape([[1, { msg: [point(1, 0, 0), [1, { bytes: new Uint8Array([0xff]) }]] }]]),
    ).toBeNull();
    // A width that is no width is left out.
    expect(shape([...polyline([0, 0], [1, 1]).slice(0, 1), [15, { f32: -1 }]])?.width).toBe(
      undefined,
    );
  });

  it("reads a coordinate the file leaves out as 0, as Goodnotes writes a 0", () => {
    // Proto3 drops zero values: a point on x = 0 has no field 1, a centre on
    // the page's top edge no field 2.
    expect(shape([[1, { msg: [point(1, 0, 0), [1, { msg: [[1, { f32: 3 }]] }]] }]])).toEqual({
      kind: "line",
      points: [
        { x: 0, y: 0 },
        { x: 3, y: 0 },
      ],
    });
    expect(
      shape([[1, { msg: [point(1, 4, 4), [1, { msg: [[2, { f32: 7 }]] }]] }]])?.points,
    ).toEqual([
      { x: 4, y: 4 },
      { x: 0, y: 7 },
    ]);
    // A coordinate that is no number is no point.
    expect(shape(polyline([0, 0], [Number.NaN, 1]))).toBeNull();
    const box = shape([[3, { msg: [[1, { msg: [[1, { f32: 50 }]] }], point(2, 20, 10)] }]]);
    expect(box?.kind).toBe("rect");
    expect(box?.points[0]).toEqual({ x: 40, y: -5 });
    const ring = shape([[4, { msg: [point(2, 10, 5)] }]]);
    expect(ring?.kind).toBe("ellipse");
    expect(Math.min(...ring!.points.map((p) => p.y))).toBeCloseTo(-5);
  });
});

describe("hasShapeGeometry", () => {
  const geometry = (fields: PbField[]) => Message.parse(pb(fields));

  it("finds none in a plain stroke's field 9", () => {
    expect(hasShapeGeometry(undefined)).toBe(false);
    expect(hasShapeGeometry(geometry([]))).toBe(false);
    expect(
      hasShapeGeometry(
        geometry([
          [5, { msg: [[2, { int: 1 }]] }],
          [15, { f32: 2 }],
        ]),
      ),
    ).toBe(false);
  });

  it("finds one wherever an outline is, read or not", () => {
    expect(hasShapeGeometry(geometry(polyline([0, 0], [1, 1])))).toBe(true);
    expect(hasShapeGeometry(geometry([[6, { msg: [point(1, 1, 1)] }]]))).toBe(true);
  });
});

describe("shapeStroke", () => {
  const line: GoodnotesShape = {
    kind: "line",
    points: [
      { x: 1, y: 2 },
      { x: 3, y: 4 },
    ],
  };
  it("places a shape in page px, moved by the lasso offset, at its width or the fallback", () => {
    const at = { id: "s1", k: 2, dx: 10, dy: 20, color: "#ff0000", tool: "pen" as const };
    expect(shapeStroke({ ...line, width: 1.5 }, { ...at, fallbackWidth: 2 })).toEqual({
      id: "s1",
      color: "#ff0000",
      size: 3,
      tool: "pen",
      pts: [22, 44, 0.5, 26, 48, 0.5],
      shape: "line",
    });
    expect(shapeStroke(line, { ...at, fallbackWidth: 2 }).size).toBe(4);
  });
});

describe("readGoodnotes: a shape moved with the lasso", () => {
  it("moves the shape by the stroke's offset", () => {
    const PAGE = "11111111-0000-0000-0000-00000000000A";
    const files = new Map(
      Object.entries(
        goodnotesFiles({
          templates: [{ id: "T", size: [834.24, 1078.825] }],
          pages: [{ id: PAGE, template: "T", order: "a" }],
        }),
      ),
    );
    const body = pb([
      [
        7,
        {
          msg: [
            [1, { str: "S" }],
            [
              4,
              {
                msg: [
                  [1, { f32: 0 }],
                  [2, { f32: 0 }],
                  [3, { f32: 1 }],
                  [4, { f32: 1 }],
                ],
              },
            ],
            [
              6,
              {
                msg: [
                  [1, { f32: 5 }],
                  [2, { f32: -5 }],
                ],
              },
            ],
            [9, { msg: polyline([10, 10], [20, 10]) }],
          ],
        },
      ],
    ]);
    files.set(`notes/${layerId(PAGE)}`, delimited([body]));
    const result = readGoodnotes(files, "");
    const k = PAGE_PX_PER_MM / GOODNOTES_UNITS_PER_MM;
    const [stroke] = result.doc.pages[0].strokes;
    expect(result.warnings).toEqual([]);
    expect(stroke.shape).toBe("line");
    expect(stroke.color).toBe("#0000ff");
    expect(stroke.pts[0]).toBeCloseTo(15 * k, 1);
    expect(stroke.pts[1]).toBeCloseTo(5 * k, 1);
    expect(stroke.pts[3]).toBeCloseTo(25 * k, 1);
  });
});
