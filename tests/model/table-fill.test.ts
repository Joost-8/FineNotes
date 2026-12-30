/**
 * Fill colours of a table's rows and columns (`src/model/table-fill.ts`):
 * which one a cell shows, what a new row or column takes over, and that they
 * go with the table through undo, saving, copying and moving. Text must read
 * on every tint offered, on white paper, dark paper and dark pages.
 */

import { describe, expect, it } from "vitest";
import { cellFills, fillRuns } from "../../src/canvas/table-layout";
import { NIGHT_INK, NIGHT_PAPER, nightColor, parseCssColor } from "../../src/canvas/night";
import { COMMON_COLORS } from "../../src/model/colors";
import { type InkDocument, type TableElement, emptyDocument } from "../../src/model/document";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";
import { MoveElementsToPage, copyElements } from "../../src/model/selection-commands";
import {
  headerFillOf,
  insertColumn,
  insertRow,
  normalizeTable,
  removeColumn,
  removeRow,
} from "../../src/model/table";
import { InsertTableRow, RemoveTableColumn, SetTableFill } from "../../src/model/table-commands";
import {
  TABLE_FILL_COLORS,
  fillAt,
  fillBase,
  setTableFill,
  softFill,
  tintOn,
} from "../../src/model/table-fill";

const RED = "#fa5252";
const BLUE = "#228be6";

function grid(extra: Partial<TableElement> = {}): TableElement {
  return {
    id: "g1",
    x: 100,
    y: 100,
    cols: [100, 100, 100],
    rows: [40, 40, 40],
    cells: [
      ["a", "b", "c"],
      ["d", "e", "f"],
      ["g", "h", "i"],
    ],
    color: "#1a1a1a",
    size: 1.5,
    textColor: "#1a1a1a",
    fontSize: 18,
    ...extra,
  };
}

function docWith(table: TableElement): InkDocument {
  const doc = emptyDocument();
  doc.pages[0].tables = [table];
  return doc;
}

describe("setTableFill", () => {
  it("keeps a soft tint of the colour, and the colour can be read back", () => {
    const t = grid();
    setTableFill(t, "row", 1, "#FA5252");
    expect(t.rowFills).toEqual([null, softFill(RED), null]);
    expect(fillBase(fillAt(t, "row", 1))).toBe(RED);
    expect(t.colFills).toBeUndefined();
  });

  it("leaves the table exactly as it was once the last colour is taken away", () => {
    const t = grid();
    const before = JSON.stringify(t);
    setTableFill(t, "col", 2, BLUE);
    setTableFill(t, "col", 2, null);
    expect(JSON.stringify(t)).toBe(before);
  });

  it("does nothing outside the table or for what is no colour", () => {
    const t = grid();
    const before = JSON.stringify(t);
    setTableFill(t, "row", 3, RED);
    setTableFill(t, "col", -1, RED);
    setTableFill(t, "row", 0, "red");
    setTableFill(t, "row", 0, null);
    expect(JSON.stringify(t)).toBe(before);
  });
});

describe("which fill a cell shows", () => {
  it("shows the row's where a row crosses a column, whichever came first", () => {
    const a = grid();
    setTableFill(a, "row", 1, RED);
    setTableFill(a, "col", 1, BLUE);
    const b = grid();
    setTableFill(b, "col", 1, BLUE);
    setTableFill(b, "row", 1, RED);
    for (const t of [a, b]) {
      expect(cellFills(t, 1, 1)).toEqual([softFill(RED)]);
      expect(cellFills(t, 0, 1)).toEqual([softFill(BLUE)]);
      expect(cellFills(t, 1, 0)).toEqual([softFill(RED)]);
      expect(cellFills(t, 0, 0)).toEqual([]);
    }
    setTableFill(a, "row", 1, null);
    expect(cellFills(a, 1, 1)).toEqual([softFill(BLUE)]);
  });

  it("colours a column up through the header, whose shade stays over it", () => {
    const t = grid({ header: true });
    setTableFill(t, "col", 0, BLUE);
    expect(cellFills(t, 0, 0)).toEqual([softFill(BLUE), headerFillOf(t)]);
    expect(cellFills(t, 0, 1)).toEqual([headerFillOf(t)]);
  });

  it("replaces the header's shade with the header row's own colour, and back", () => {
    const t = grid({ header: true });
    setTableFill(t, "row", 0, RED);
    expect(cellFills(t, 0, 1)).toEqual([softFill(RED)]);
    setTableFill(t, "row", 0, null);
    expect(cellFills(t, 0, 1)).toEqual([headerFillOf(t)]);
  });

  it("draws neighbours of one fill as one run, so no seam shows", () => {
    const t = grid();
    setTableFill(t, "row", 0, RED);
    setTableFill(t, "col", 1, BLUE);
    expect(fillRuns(t, 0)).toEqual([{ from: 0, to: 2, fills: [softFill(RED)] }]);
    expect(fillRuns(t, 1)).toEqual([{ from: 1, to: 1, fills: [softFill(BLUE)] }]);
  });
});

describe("rows and columns put in and taken out", () => {
  it("gives a new row no colour of its own; the columns run on through it", () => {
    const t = grid();
    setTableFill(t, "row", 1, RED);
    setTableFill(t, "col", 1, BLUE);
    insertRow(t, 1);
    expect(t.rowFills).toEqual([null, null, softFill(RED), null]);
    expect(cellFills(t, 1, 0)).toEqual([]);
    expect(cellFills(t, 1, 1)).toEqual([softFill(BLUE)]);
  });

  it("gives a new column none either; the rows run on through it", () => {
    const t = grid();
    setTableFill(t, "row", 1, RED);
    setTableFill(t, "col", 1, BLUE);
    insertColumn(t, 3);
    expect(t.colFills).toEqual([null, softFill(BLUE), null, null]);
    expect(cellFills(t, 1, 3)).toEqual([softFill(RED)]);
    expect(cellFills(t, 0, 3)).toEqual([]);
  });

  it("takes a colour out with its row or column, and moves the others up", () => {
    const t = grid();
    setTableFill(t, "row", 2, RED);
    setTableFill(t, "col", 0, BLUE);
    removeRow(t, 0);
    expect(t.rowFills).toEqual([null, softFill(RED)]);
    removeColumn(t, 0);
    expect(t.colFills).toBeUndefined();
  });
});

describe("the colours go with the table", () => {
  const coloured = (): TableElement => {
    const t = grid({ header: true });
    setTableFill(t, "row", 1, RED);
    setTableFill(t, "col", 2, BLUE);
    return t;
  };

  it("undoes each step to the exact table and redoes the same", () => {
    const t = coloured();
    const doc = docWith(t);
    const page = doc.pages[0].id;
    const steps = [
      new SetTableFill(page, t, "row", 0, "#40c057"),
      new SetTableFill(page, t, "col", 2, null),
      new InsertTableRow(page, t, 1),
      new RemoveTableColumn(page, t, 0),
    ];
    const seen = [JSON.stringify(doc)];
    for (const step of steps) {
      step.apply(doc);
      seen.push(JSON.stringify(doc));
    }
    for (let i = steps.length - 1; i >= 0; i--) {
      steps[i].invert(doc);
      expect(JSON.stringify(doc)).toBe(seen[i]);
      steps[i].apply(doc);
      expect(JSON.stringify(doc)).toBe(seen[i + 1]);
      steps[i].invert(doc);
    }
  });

  it("survives a save and a load", () => {
    const t = coloured();
    const back = decodeDocument(encodeDocument(docWith(t))).pages[0].tables?.[0];
    expect(back).toEqual(t);
  });

  it("goes along in a copy, which is its own, and to another page", () => {
    const t = coloured();
    const id = (): string => "g2";
    const ids = { stroke: id, image: id, textBox: id, table: id, graph: id, equation: id };
    const lists = { strokes: [], images: [], textBoxes: [], tables: [t] };
    const copy = copyElements(lists, ids, 5, 5).tables?.[0];
    expect(copy).toMatchObject({ rowFills: t.rowFills, colFills: t.colFills });
    if (copy) setTableFill(copy, "row", 1, null);
    expect(fillAt(t, "row", 1)).toBe(softFill(RED));

    const doc = docWith(t);
    doc.pages.push({ ...emptyDocument().pages[0], id: "p2" });
    const before = JSON.stringify(doc);
    const move = new MoveElementsToPage(doc.pages[0].id, "p2", lists, 0, 0);
    move.apply(doc);
    expect(doc.pages[1].tables?.[0]).toMatchObject({ rowFills: t.rowFills, colFills: t.colFills });
    move.invert(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("pads, cuts and cleans what is stored, and never loses the table", () => {
    const load = (extra: object) => normalizeTable({ ...grid(), ...extra }, () => "g9");
    expect(load({ rowFills: ["#ABCDEF", "red"], colFills: [1, null, null, RED] })).toEqual({
      ...grid(),
      rowFills: ["#abcdef", null, null],
    });
    expect(load({ rowFills: "x", colFills: {} })).toEqual(grid());
  });
});

// --- Reading on a tint -------------------------------------------------------

type Rgb = [number, number, number];

function rgbOf(css: string): { rgb: Rgb; a: number } {
  const c = parseCssColor(css);
  if (!c) throw new Error(`no colour: ${css}`);
  return { rgb: [c.r, c.g, c.b], a: c.a };
}

function over(css: string, under: Rgb): Rgb {
  const { rgb, a } = rgbOf(css);
  return under.map((v, i) => rgb[i] * a + v * (1 - a)) as Rgb;
}

function contrast(a: Rgb, b: Rgb): number {
  const lum = (c: Rgb): number => {
    const [r, g, bl] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("text on a tint", () => {
  const looks = [
    { name: "white paper", paper: "#ffffff", ink: "#1a1a1a", night: false },
    { name: "a dark page", paper: NIGHT_PAPER, ink: NIGHT_INK, night: true },
    { name: "black paper", paper: "#1a1a1a", ink: "#ffffff", night: false },
  ];
  for (const { name, paper, ink, night } of looks) {
    it(`reads on ${name}, under the header's shade too, whatever colour is picked`, () => {
      for (const color of [...TABLE_FILL_COLORS, ...COMMON_COLORS]) {
        const shown = (fill: string): string => (night ? nightColor(fill) : fill);
        const tint = over(shown(softFill(color)), rgbOf(paper).rgb);
        expect(contrast(rgbOf(ink).rgb, tint), color).toBeGreaterThan(4.5);
        const line = night || paper === "#ffffff" ? "#1a1a1a" : "#ffffff";
        const header = over(shown(headerFillOf({ color: line })), tint);
        // A mixed black (or white, on black) under the header's shade reads a
        // little less; a header's text is bold, for which 3 is enough.
        const least = TABLE_FILL_COLORS.includes(color) ? 4.5 : 4;
        expect(contrast(rgbOf(ink).rgb, header), `${color}, header`).toBeGreaterThan(least);
      }
    });
  }

  it("is drawn on its swatch as it looks on the page", () => {
    expect(tintOn("#000000", "#ffffff")).toBe("#b3b3b3");
    expect(tintOn("#000000", "transparent")).toBe("#b3b3b3");
    expect(tintOn("#ffffff", "#000000")).toBe("#4d4d4d");
  });
});
