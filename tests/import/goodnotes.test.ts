import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Stroke } from "../../src/model/document";
import {
  GOODNOTES_UNITS_PER_MM,
  GoodnotesError,
  isGoodnotes,
  layerId,
  penSamples,
  goodnotesPageLink,
  readGoodnotes,
  searchText,
  penPath,
  readTpl,
  readTplLayout,
} from "../../src/import/goodnotes";
import { Message, splitDelimited } from "../../src/import/protobuf";
import { PAGE_PX_PER_MM } from "../../src/model/units";
import {
  buildInkFile,
  decodeDocument,
  encodeDocument,
  parseInkFile,
} from "../../src/model/serialize";
import { hasTextLinks, textLinkTargets, textSegments } from "../../src/model/text-links";
import { pageInThisNotebook } from "../../src/search/notebook-search";
import {
  bv4Raw,
  delimited,
  goodnotesFiles,
  JPEG,
  pb,
  PDF,
  PNG,
  tplCentreline,
  tplStroke,
  tplStroke25,
  type GnPage,
  type PbField,
} from "./builders";

const LETTER: [number, number] = [834.24, 1078.825];
const K = PAGE_PX_PER_MM / GOODNOTES_UNITS_PER_MM;
const map = (files: Record<string, Uint8Array>): Map<string, Uint8Array> =>
  new Map(Object.entries(files));

const PAGE_A = "11111111-0000-0000-0000-00000000000A";
const PAGE_B = "22222222-0000-0000-0000-00000000000A";
const PAGE_C = "33333333-0000-0000-0000-00000000000A";
const PAGE_D = "44444444-0000-0000-0000-00000000000A";

function notebook(pages: GnPage[], extra: Partial<Parameters<typeof goodnotesFiles>[0]> = {}) {
  return map(
    goodnotesFiles({
      title: "Biology",
      templates: [
        { id: "T-COVER", size: LETTER, attachment: "A-COVER" },
        { id: "T-RULED", size: LETTER, attachment: "A-RULED" },
      ],
      pages,
      attachments: { "A-COVER": PDF, "A-RULED": PDF, "A-PHOTO": JPEG, "A-PNG": PNG },
      ...extra,
    }),
  );
}

describe("readGoodnotes", () => {
  it("keeps live pages in their order, with their paper", () => {
    const result = readGoodnotes(
      notebook([
        { id: PAGE_B, template: "T-RULED", order: "B" },
        { id: PAGE_A, template: "T-COVER", order: "-A" },
        { id: PAGE_C, template: "T-RULED", order: "C", deleted: true },
        { id: PAGE_D, template: "T-RULED", order: "D" },
      ]),
      "",
    );
    expect(result.source).toBe("goodnotes");
    expect(result.title).toBe("Biology");
    expect(result.doc.pages.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    const paths = result.doc.pages.map((p) =>
      p.backdrop.kind === "pdf" ? p.backdrop.path : p.backdrop.kind,
    );
    expect(paths).toEqual([
      "Biology - paper 1.pdf",
      "Biology - paper 2.pdf",
      "Biology - paper 2.pdf",
    ]);
    expect(result.attachments.map((a) => [a.name, a.mime])).toEqual([
      ["Biology - paper 1.pdf", "application/pdf"],
      ["Biology - paper 2.pdf", "application/pdf"],
    ]);
    // Letter in FineNotes' scale (A4 is 1024 px across).
    expect(result.doc.pages[0].geometry).toEqual({
      width: Math.round(LETTER[0] * K),
      height: Math.round(LETTER[1] * K),
    });
    expect(result.doc.view.width).toBe(result.doc.pages[0].geometry.width);
    expect(result.warnings).toEqual([]);
  });

  it("converts strokes: points, width, pressure, colour and highlighter", () => {
    const samples: Array<[number, number, number]> = [
      [100, 200, 1],
      [110, 205, 1],
      [115, 207, 1],
      [120, 210, 1.5],
      [130, 215, 3],
    ];
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          strokes: [
            { id: "S1", samples, rgba: [1, 0, 0, 1] },
            { id: "S2", samples, rgba: [1, 1, 0, 0.3] },
          ],
        },
      ]),
      "",
    );
    const [pen, marker] = result.doc.pages[0].strokes;
    expect(pen.id).toBe("s1");
    expect(marker.id).toBe("s2");
    expect(pen.color).toBe("#ff0000");
    expect(pen.tool).toBe("pen");
    expect(marker.tool).toBe("highlighter");
    expect(marker.color).toBe("#ffff00");
    // The nib is the median full width; each point's pressure reproduces its width.
    expect(pen.size).toBeCloseTo(2 * K, 2);
    expect(pen.pts.length).toBe(15);
    expect(pen.pts[0]).toBeCloseTo(100 * K, 3);
    expect(pen.pts[1]).toBeCloseTo(200 * K, 3);
    const widthAt = (p: number): number => pen.size * (0.4 + 1.2 * p);
    expect(widthAt(pen.pts[2])).toBeCloseTo(2 * K, 1);
    expect(widthAt(pen.pts[11])).toBeCloseTo(3 * K, 1);
    // Wider than FineNotes can draw at full pressure: the widest it can.
    expect(pen.pts[14]).toBe(1);
  });

  it("places pictures, and shares one attachment between uses", () => {
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          images: [
            { id: "I1", attachment: "A-PHOTO", frame: [10, 20, 300, 400] },
            { id: "I2", attachment: "A-PHOTO", frame: [0, 0, 50, 50] },
            { id: "I3", attachment: "A-PNG", frame: [0, 0, 50, 50] },
          ],
        },
      ]),
      "",
    );
    const [a, b, c] = result.doc.pages[0].images;
    expect(a).toMatchObject({ id: "i1", path: "Biology - picture 2.jpg" });
    expect(a.x).toBeCloseTo(10 * K, 1);
    expect(a.w).toBeCloseTo(300 * K, 1);
    expect(a.h).toBeCloseTo(400 * K, 1);
    expect(b.path).toBe(a.path);
    expect(c.path).toBe("Biology - picture 3.png");
    expect(result.attachments.map((x) => x.name)).toEqual([
      "Biology - paper 1.pdf",
      "Biology - picture 2.jpg",
      "Biology - picture 3.png",
    ]);
  });

  it("leaves out a picture deleted in Goodnotes, and its file", () => {
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          images: [
            { id: "I1", attachment: "A-PNG", frame: [0, 0, 50, 50], removed: true },
            { id: "I2", attachment: "A-PHOTO", frame: [10, 20, 300, 400] },
          ],
        },
      ]),
      "",
    );
    expect(result.doc.pages[0].images.map((i) => i.path)).toEqual(["Biology - picture 2.jpg"]);
    expect(result.attachments.map((x) => x.name)).toEqual([
      "Biology - paper 1.pdf",
      "Biology - picture 2.jpg",
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("keeps bookmarks, by the latest flag, and pages put back", () => {
    const result = readGoodnotes(
      notebook([
        { id: PAGE_A, template: "T-RULED", order: "a", bookmarked: true },
        { id: PAGE_B, template: "T-RULED", order: "b", unbookmarked: true },
        { id: PAGE_C, template: "T-RULED", order: "c", restored: true, bookmarked: true },
      ]),
      "",
    );
    expect(result.doc.pages.map((p) => p.bookmarked)).toEqual([true, undefined, true]);
  });

  it("reports what it could not bring over", () => {
    const files = notebook([
      { id: PAGE_A, template: "T-BUILTIN", order: "a", unknown: 2 },
      {
        id: PAGE_B,
        template: "T-RULED",
        order: "b",
        images: [{ id: "I1", attachment: "A-MISSING", frame: [0, 0, 10, 10] }],
        strokes: [
          { id: "S1", samples: [], tpl: new TextEncoder().encode("not a stroke") },
          // A stroke without points is nothing to bring over, and no loss.
          { id: "S2", samples: [] },
        ],
      },
    ]);
    const result = readGoodnotes(files, "");
    expect(result.doc.pages[0].backdrop).toEqual({
      kind: "pdf",
      path: "Biology - paper 1.pdf",
      page: 0,
    });
    expect(result.warnings).toEqual([
      "1 page uses a Goodnotes paper that is not in the file; the notebook's usual paper was used instead.",
      "1 stroke could not be read (page 2).",
      "3 other items could not be brought over yet (pages 1, 2).",
    ]);
  });

  it("falls back to the file name and to blank paper", () => {
    const files = map(
      goodnotesFiles({
        templates: [{ id: "T", size: [400, 600] }],
        pages: [{ id: PAGE_A, template: "T", order: "a" }],
        prefix: "Folder",
      }),
    );
    expect(isGoodnotes(files)).toBe(true);
    const result = readGoodnotes(files, "Chemistry");
    expect(result.title).toBe("Chemistry");
    expect(result.doc.pages[0].backdrop).toEqual({ kind: "blank" });
    expect(result.doc.pages[0].geometry.width).toBe(Math.round(400 * K));
  });

  it("refuses what is not a notebook, or has no pages", () => {
    expect(isGoodnotes(new Map([["Session.plist", new Uint8Array()]]))).toBe(false);
    expect(() => readGoodnotes(new Map(), "x")).toThrow(GoodnotesError);
    const empty = map(
      goodnotesFiles({
        templates: [],
        pages: [{ id: PAGE_A, template: "T", order: "a", deleted: true }],
      }),
    );
    expect(() => readGoodnotes(empty, "x")).toThrow(GoodnotesError);
  });

  it("writes a file FineNotes reads back unchanged", () => {
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          strokes: [
            {
              id: "S1",
              samples: [
                [1, 2, 1],
                [3, 4, 1],
              ],
            },
          ],
          images: [{ id: "I1", attachment: "A-PHOTO", frame: [1, 2, 3, 4] }],
        },
      ]),
      "",
    );
    const back = parseInkFile(buildInkFile("# Biology\n", result.doc)).doc;
    expect(back?.pages.length).toBe(1);
    expect(back?.pages[0].strokes[0].color).toBe("#000000");
    expect(back?.pages[0].images[0].path).toBe("Biology - picture 2.jpg");
  });
});

describe("Goodnotes internals", () => {
  it("finds a page's content file", () => {
    expect(layerId("51EF31D0-7276-4C93-917C-15202E63A2A9")).toBe(
      "51EF31D0-7276-4C93-917C-15202E63A2AA",
    );
    expect(layerId("2F44EABE-E009-4A7C-94DF-48C94E41347F")).toBe(
      "2F44EABE-E009-4A7C-94DF-48C94E413480",
    );
    expect(layerId("no-dashes-here!")).toBe("no-dashes-here!");
  });

  it("reads the stroke layout", () => {
    const raw = tplStroke([[5, 6, 0.5]]);
    expect(Array.from(penSamples(raw))).toEqual([5, 6, 0.5, 0.5, -0.5]);
    const arrays = readTpl(raw);
    expect(arrays.length).toBe(10);
    expect(arrays[8]).toMatchObject({ kind: "u", count: 5 });
  });

  it("refuses broken stroke layouts", () => {
    expect(() => readTpl(new Uint8Array(4))).toThrow(GoodnotesError);
    const raw = tplStroke([[5, 6, 0.5]]);
    const noEnd = raw.slice(0, 20);
    expect(() => readTpl(noEnd.map((b, i) => (i >= 8 ? 65 : b)))).toThrow(GoodnotesError);
    expect(() => readTpl(raw.slice(0, raw.length - 3))).toThrow(GoodnotesError);
    const badType = raw.slice();
    badType[8] = "x".charCodeAt(0);
    expect(() => readTpl(badType)).toThrow(GoodnotesError);
    const badArray = raw.slice();
    badArray[10] = "[".charCodeAt(0);
    expect(() => readTpl(badArray)).toThrow(GoodnotesError);
    const truncated = raw.slice(0, raw.indexOf(0, 8) + 4);
    expect(() => readTpl(truncated)).toThrow(GoodnotesError);
  });
});

describe("readGoodnotes: what real notebooks hold", () => {
  const SLIDE: [number, number] = [1760, 990];
  const KS = PAGE_PX_PER_MM / (SLIDE[0] / (SLIDE[0] / GOODNOTES_UNITS_PER_MM));

  it("follows a paper's attachment record to its PDF, at the page it names", () => {
    const files = map(
      goodnotesFiles({
        templates: [
          { id: "T1", size: SLIDE, attachment: "REC", pdfPage: 1 },
          { id: "T2", size: SLIDE, attachment: "REC", pdfPage: 2 },
          { id: "T3", size: SLIDE, attachment: "REC", pdfPage: 3 },
        ],
        records: { REC: "LECTURE" },
        pages: [
          { id: PAGE_A, template: "T1", order: "a" },
          { id: PAGE_B, template: "T2", order: "b", deleted: true },
          { id: PAGE_C, template: "T3", order: "c" },
        ],
        attachments: { LECTURE: PDF },
      }),
    );
    const result = readGoodnotes(files, "Networks");
    expect(result.doc.pages.map((p) => p.backdrop)).toEqual([
      { kind: "pdf", path: "Networks - paper 1.pdf", page: 0 },
      { kind: "pdf", path: "Networks - paper 1.pdf", page: 2 },
    ]);
    expect(result.attachments.map((a) => a.name)).toEqual(["Networks - paper 1.pdf"]);
    expect(result.warnings).toEqual([]);
  });

  it("sorts pages by their order keys as bytes: a page added in front comes first", () => {
    const result = readGoodnotes(
      notebook([
        { id: PAGE_A, template: "T-RULED", order: "4zLQe01" },
        { id: PAGE_B, template: "T-RULED", order: "4zLQe02" },
        { id: PAGE_C, template: "T-COVER", order: "-QKIL" },
      ]),
      "",
    );
    expect(result.doc.pages.map((p) => (p.backdrop.kind === "pdf" ? p.backdrop.path : ""))).toEqual(
      ["Biology - paper 1.pdf", "Biology - paper 2.pdf", "Biology - paper 2.pdf"],
    );
  });

  it("reads the marker's seven floats a sample", () => {
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          strokes: [
            {
              id: "M",
              stride: 7,
              rgba: [1, 0.37, 0.4, 1],
              samples: [
                [100, 200, 18],
                [120, 210, 18],
                [140, 230, 18],
              ],
            },
          ],
        },
      ]),
      "",
    );
    const [marker] = result.doc.pages[0].strokes;
    expect(result.warnings).toEqual([]);
    expect(marker.size).toBeCloseTo(36 * K, 2);
    expect(marker.pts.length).toBe(9);
    expect(marker.pts[3]).toBeCloseTo(120 * K, 3);
    expect(marker.pts[4]).toBeCloseTo(210 * K, 3);
  });

  it("reads strokes in the newer layout, at the stroke's width", () => {
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          strokes: [
            {
              id: "P",
              schema25: 1.56,
              samples: [
                [100, 100, 0],
                [101, 104, 0],
                [102, 108, 0],
                [103, 112, 0],
                [104, 116, 0],
              ],
            },
          ],
        },
      ]),
      "",
    );
    const [pencil] = result.doc.pages[0].strokes;
    expect(result.warnings).toEqual([]);
    expect(pencil.pts.length).toBe(15);
    expect(pencil.pts[12]).toBeCloseTo(104 * K, 3);
    expect(pencil.pts[13]).toBeCloseTo(116 * K, 3);
    expect(pencil.size).toBeCloseTo(1.56 * K, 2);
    for (const p of pencil.pts.filter((_, i) => i % 3 === 2)) expect(p).toBe(0.5);
  });

  it("moves a stroke by its lasso offset", () => {
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          strokes: [
            {
              id: "S",
              offset: [558.8, -172.5],
              samples: [
                [340, 374, 2],
                [350, 380, 2],
              ],
            },
          ],
        },
      ]),
      "",
    );
    const [moved] = result.doc.pages[0].strokes;
    expect(moved.pts[0]).toBeCloseTo((340 + 558.8) * K, 2);
    expect(moved.pts[1]).toBeCloseTo((374 - 172.5) * K, 2);
  });

  it("turns the outline into the contents: page titles and headings, live pages only", () => {
    const files = map(
      goodnotesFiles({
        templates: [{ id: "T", size: SLIDE, attachment: "A" }],
        pages: [
          { id: PAGE_A, template: "T", order: "a" },
          { id: PAGE_B, template: "T", order: "b", deleted: true },
          { id: PAGE_C, template: "T", order: "c" },
        ],
        attachments: { A: PDF },
        outline: [
          { id: "O1", page: PAGE_A, title: "Slide 1:\nNetworks", order: "1", y: 990 },
          { id: "O2", page: PAGE_B, title: "Slide 2", order: "2", y: 990 },
          { id: "O3", page: PAGE_C, title: "Slide 3", order: "3", y: 990 },
          { id: "O4", page: PAGE_C, title: "Further down", order: "4", x: 40, y: 490 },
          { id: "O5", page: PAGE_C, title: "   ", order: "5", y: 100 },
        ],
      }),
    );
    const result = readGoodnotes(files, "Networks");
    const [first, second] = result.doc.pages;
    expect(first.title).toBe("Slide 1: Networks");
    expect(first.sections).toBeUndefined();
    expect(second.title).toBe("Slide 3");
    const round2 = (v: number): number => Math.round(v * 100) / 100;
    expect(second.sections).toEqual([
      { id: "c1", x: round2(40 * KS), y: round2(500 * KS), title: "Further down" },
    ]);
  });

  it("brings text boxes over, keeps PDF pictures for the import, and names the pages", () => {
    const result = readGoodnotes(
      notebook(
        [
          {
            id: PAGE_A,
            template: "T-RULED",
            order: "a",
            texts: [
              {
                id: "X1",
                origin: [100, 200],
                width: 220,
                runs: [
                  { text: "Testing ", rgba: [1, 0, 0, 1], size: 25, font: "Times New Roman" },
                  { text: "boxes" },
                ],
                fill: [1, 1, 0, 1],
              },
              { id: "X2", origin: [10, 20], textWidth: 51, runs: [{ text: "Test " }] },
              { id: "X3", origin: [0, 0], runs: [] },
              { id: "X4", origin: [0, 0], runs: [{ text: "  " }], width: 100 },
              { id: "X5", origin: [0, 0], runs: [{ text: "Note" }], comment: true },
            ],
            images: [{ id: "I1", attachment: "A-PDF", frame: [0, 0, 50, 50] }],
          },
        ],
        { attachments: { "A-RULED": PDF, "A-PDF": PDF } },
      ),
      "",
    );
    const [fixed, grown] = result.doc.pages[0].textBoxes;
    expect(fixed).toMatchObject({
      id: "t1",
      text: "Testing boxes",
      color: "#ff0000",
      font: "times",
      fill: "#ffff00",
    });
    expect(fixed.fit).toBeUndefined();
    expect(fixed.x).toBeCloseTo(110 * K, 1);
    expect(fixed.y).toBeCloseTo(210 * K, 1);
    expect(fixed.w).toBeCloseTo(200 * K, 1);
    expect(fixed.fontSize).toBeCloseTo(Math.max(12, 25 * K), 1);
    expect(grown).toMatchObject({ id: "t2", text: "Test ", fit: true, color: "#000000" });
    expect(grown.fill).toBeUndefined();
    expect(grown.font).toBeUndefined();
    // The box's own font, Goodnotes' default, kept over Sans (discussion #107).
    expect(grown.family).toBe("Helvetica Neue");
    expect(fixed.family).toBeUndefined();
    expect(grown.w).toBeCloseTo(51 * K, 1);
    expect(grown.fontSize).toBeCloseTo(Math.max(12, 24 * K), 1);
    // The PDF picture is kept as a picture: `importNotebooks` makes an image of it.
    expect(result.doc.pages[0].images.map((i) => i.path)).toEqual(["Biology - picture 2.pdf"]);
    // The empty boxes have no outline (neither a border nor a drawn shape): nothing to keep.
    // "Testing " is red and "boxes" black: the box keeps red, and says so.
    expect(result.warnings).toEqual([
      "1 comment came over as a text box with the author's name (page 1).",
      "1 text box has words in more than one colour; a text box here has one, so the first was kept (page 1).",
    ]);
  });

  it("brings a text box in a bordered, rounded frame over as one box", () => {
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          texts: [
            {
              id: "X1",
              origin: [100, 200],
              width: 220,
              height: 90,
              runs: [{ text: "Framed" }],
              fill: [1, 1, 0, 1],
              border: { width: 2, rgba: [0, 0, 1, 1] },
              radius: 12,
            },
            {
              // A fully transparent border is none: the box keeps only its fill.
              id: "X2",
              origin: [0, 0],
              width: 100,
              runs: [{ text: "Plain" }],
              fill: [1, 1, 0, 1],
              border: { width: 2, rgba: [0, 0, 1, 0] },
            },
          ],
        },
      ]),
      "",
    );
    const page = result.doc.pages[0];
    // No outline stroke: the frame is the box's own.
    expect(page.strokes).toEqual([]);
    const at = (v: number): number => Math.round(v * K * 100) / 100;
    const [framed, plain] = page.textBoxes;
    expect(framed).toMatchObject({
      id: "t1",
      text: "Framed",
      x: at(100),
      y: at(200),
      w: at(220),
      h: at(90),
      fill: "#ffff00",
      border: { width: at(2), color: "#0000ff" },
      radius: at(12),
    });
    expect(framed.fit).toBeUndefined();
    expect(plain.border).toBeUndefined();
    expect(plain.fill).toBe("#ffff00");
    // The unframed box keeps Goodnotes' text inset, as before.
    expect(plain.x).toBeCloseTo(10 * K, 1);
    expect(result.warnings).toEqual([]);
  });

  it("names the notebook after its file before the name inside it", () => {
    expect(
      readGoodnotes(notebook([{ id: PAGE_A, template: "T-RULED", order: "a" }]), "Test").title,
    ).toBe("Test");
    const untitled = map(
      goodnotesFiles({ templates: [], pages: [{ id: PAGE_A, template: "T", order: "a" }] }),
    );
    expect(readGoodnotes(untitled, "").title).toBe("Imported notebook");
  });
});

describe("readGoodnotes: pages changed after they were made", () => {
  it("takes a page's later paper, by its clock, and a page moved to its new place", () => {
    const result = readGoodnotes(
      notebook(
        [
          {
            id: PAGE_A,
            template: "T-SHEET",
            order: "a",
            strokes: [{ id: "S", samples: [[1, 2, 0.5]] }],
            // Given its own paper, then an older change that came later in the log.
            paperChanges: [
              { template: "T-OWN", clock: 3 },
              { template: "T-SHEET", clock: 2 },
            ],
          },
          { id: PAGE_B, template: "T-SHEET", order: "b", moved: { order: "0", clock: 2 } },
        ],
        {
          templates: [
            { id: "T-SHEET", size: LETTER, attachment: "A-COVER", pdfPage: 4 },
            { id: "T-OWN", size: LETTER, attachment: "A-RULED", pdfPage: 1 },
          ],
        },
      ),
      "",
    );
    // The moved page first, on the sheet; the written one second, on its own paper.
    expect(result.doc.pages.map((p) => p.strokes.length)).toEqual([0, 1]);
    expect(result.doc.pages.map((p) => p.backdrop)).toEqual([
      { kind: "pdf", path: "Biology - paper 1.pdf", page: 3 },
      { kind: "pdf", path: "Biology - paper 2.pdf", page: 0 },
    ]);
    expect(result.warnings).toEqual([]);
  });
});

describe("readGoodnotes: newer notebooks", () => {
  const round2 = (v: number): number => Math.round(v * 100) / 100;
  const at = (v: number): number => round2(v * K);

  it("brings a stroke in pieces over as one stroke a piece, at its full width", () => {
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          strokes: [
            {
              id: "S",
              samples: [],
              rgba: [0, 0, 1, 0.5],
              tpl: tplCentreline({
                width: 24,
                structs: true,
                verbs: [0, 1, 0, 1],
                moves: [10, 10, 50, 50],
                curves: [20, 10, 30, 10, 60, 50, 70, 50],
              }),
            },
          ],
        },
      ]),
      "",
    );
    const strokes = result.doc.pages[0].strokes;
    expect(result.warnings).toEqual([]);
    expect(strokes.map((s) => s.id)).toEqual(["s1", "s2"]);
    for (const s of strokes) {
      expect(s.tool).toBe("highlighter");
      expect(s.size).toBeCloseTo(24 * K, 2);
      expect(s.pts.length).toBe(9);
    }
    expect(strokes[1].pts[0]).toBeCloseTo(50 * K, 3);
    expect(strokes[1].pts[6]).toBeCloseTo(70 * K, 3);
  });

  it("brings older text boxes over from their RTF", () => {
    const rtf =
      "{\\rtf1\\ansi\\ansicpg1252\\cocoartf2707\n" +
      "{\\fonttbl\\f0\\fnil\\fcharset0 Courier;}\n" +
      "{\\colortbl;\\red255\\green255\\blue255;\\red200\\green0\\blue0;}\n" +
      "{\\*\\expandedcolortbl;;\\cssrgb\\c80000\\c0\\c0;}\n" +
      "\\pard\\tx560\\partightenfactor0\n\n" +
      "\\f0\\fs48 \\cf2 Gef\\'e4hrdungen\\\nzweite Zeile\\\n}";
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          rtfTexts: [
            { id: "R", frame: [100, 200, 300, 60], rtf },
            { id: "E", frame: [0, 0, 100, 40], rtf: "{\\rtf1\\ansi \\fs48 \\\n}" },
            { id: "H", frame: [50, 400, 120, 44], rtf: "{\\rtf1\\ansi \\fs48 Heading}" },
          ],
        },
      ]),
      "",
    );
    expect(result.warnings).toEqual([]);
    expect(result.doc.pages[0].textBoxes).toEqual([
      {
        id: "t1",
        // Its text where Goodnotes put it, inside the padding a box keeps.
        x: round2(110 * K - 4),
        y: round2(210 * K - 2),
        w: round2(280 * K + 8),
        text: "Gefährdungen\nzweite Zeile",
        color: "#c80000",
        fontSize: at(24),
        // Courier itself, over the monospace it falls back to (discussion #107).
        font: "mono",
        family: "Courier",
      },
      {
        // One line in Goodnotes: it grows with its text, in whatever font stands in.
        id: "t2",
        x: round2(60 * K - 4),
        y: round2(410 * K - 2),
        w: round2(100 * K + 8),
        text: "Heading",
        color: "#000000",
        fontSize: at(24),
        fit: true,
      },
    ]);
  });

  it("keeps a JPEG 2000 picture as one, and says Obsidian cannot show it", () => {
    const jp2 = new Uint8Array([0, 0, 0, 12, 0x6a, 0x50, 0x20, 0x20, 0x0d, 0x0a, 0x87, 0x0a, 1, 2]);
    const result = readGoodnotes(
      notebook(
        [
          {
            id: PAGE_A,
            template: "T-RULED",
            order: "a",
            images: [{ id: "I", attachment: "A-SCAN", frame: [0, 0, 50, 80] }],
          },
        ],
        { attachments: { "A-RULED": PDF, "A-SCAN": jp2 } },
      ),
      "Scan",
    );
    expect(result.attachments.find((a) => a.name.endsWith(".jp2"))?.mime).toBe("image/jp2");
    expect(result.warnings).toEqual([
      "1 picture is JPEG 2000, which Obsidian cannot show until converted to PNG or JPEG (page 1).",
    ]);
  });

  it("turns a turned picture", () => {
    const result = readGoodnotes(
      notebook([
        {
          id: PAGE_A,
          template: "T-RULED",
          order: "a",
          images: [
            {
              id: "I",
              attachment: "A-PHOTO",
              frame: [100, 100, 50, 80],
              turned: { centre: [125, 140], size: [80, 50], rotation: Math.PI / 2 },
            },
          ],
        },
      ]),
      "",
    );
    const [image] = result.doc.pages[0].images;
    expect(image).toMatchObject({
      x: at(85),
      y: at(115),
      w: at(80),
      h: at(50),
    });
    expect(image.rotation).toBeCloseTo(Math.PI / 2, 3);
  });
});

describe("Goodnotes stroke layouts", () => {
  it("reads both layouts' points", () => {
    expect(penPath(tplStroke([[5, 6, 0.5]])).points).toEqual([{ x: 5, y: 6, half: 0.5 }]);
    expect(penPath(tplStroke([[5, 6, 9]], 7)).points).toEqual([{ x: 5, y: 6, half: 9 }]);
    const newer = penPath(
      tplStroke25(
        [
          [1, 2],
          [3, 4],
          [5, 6],
        ],
        2,
      ),
    );
    expect(newer.points).toEqual([
      { x: 1, y: 2 },
      { x: 3, y: 4 },
      { x: 5, y: 6 },
    ]);
    expect(newer.half).toBe(1);
    const layout = readTplLayout(tplStroke25([[1, 2]], 2));
    expect(layout.scalars.map((s) => s.kind)).toEqual(["v", "u"]);
    expect(layout.arrays[1]).toMatchObject({ kind: "S", count: 1, size: 20, fields: "uuuuu" });
  });

  it("reads the centreline when the samples cannot be read", () => {
    // A sample count that does not divide the samples.
    const ragged = tplStroke([
      [5, 6, 0.5],
      [9, 10, 1.5],
      [13, 14, 0.5],
    ]);
    const view = new DataView(ragged.buffer);
    view.setUint32(ragged.length - 10, 2, true);
    expect(penPath(ragged).points).toEqual([
      { x: 5, y: 6, half: 0.5 },
      { x: 7, y: 8, half: 1 },
      { x: 9, y: 10, half: 1.5 },
      { x: 11, y: 12, half: 1 },
      { x: 13, y: 14, half: 0.5 },
    ]);
  });

  it("reads centrelines as structs: curves by their middle and end, pieces apart", () => {
    const path = penPath(
      tplCentreline({
        width: 2,
        structs: true,
        verbs: [0, 1, 1, 0, 1],
        moves: [0, 0, 100, 100],
        curves: [4, 0, 4, 4, 4, 8, 0, 8, 104, 100, 108, 100],
        tail: true,
      }),
    );
    expect(path.points).toEqual([
      { x: 0, y: 0, half: 1 },
      { x: 3, y: 1, half: 1 },
      { x: 4, y: 4, half: 1 },
      { x: 3, y: 7, half: 1 },
      { x: 0, y: 8, half: 1 },
      { x: 100, y: 100, half: 1 },
      { x: 104, y: 100, half: 1 },
      { x: 108, y: 100, half: 1 },
    ]);
    expect(path.starts).toEqual([5]);
    expect(path.half).toBe(1);
  });

  it("reads flat centrelines whose points carry their own full widths", () => {
    const path = penPath(
      tplCentreline({
        width: -1,
        structs: false,
        verbs: [2, 3],
        moves: [0, 0, 2],
        curves: [2, 0, 4, 0, 4, 6],
      }),
    );
    expect(path.points).toEqual([
      { x: 0, y: 0, half: 1 },
      { x: 2, y: 0, half: 2 },
      { x: 4, y: 0, half: 3 },
    ]);
    expect(path.half).toBeUndefined();
  });

  it("refuses layouts it cannot read", () => {
    // Verbs reading past their points.
    expect(() =>
      penPath(tplCentreline({ width: 2, structs: true, verbs: [0, 1], moves: [1, 2], curves: [] })),
    ).toThrow(GoodnotesError);
    // A verb with widths among structs, which have no room for them.
    expect(() =>
      penPath(tplCentreline({ width: 2, structs: true, verbs: [2], moves: [1, 2], curves: [] })),
    ).toThrow(GoodnotesError);
    // Structs without a start point.
    const noStart = tplStroke25([], 2);
    expect(() => penPath(noStart)).toThrow(GoodnotesError);
    // A struct array whose brackets do not close.
    const open = tplStroke25([[1, 2]], 2);
    open[open.indexOf(0, 8) - 1] = "u".charCodeAt(0);
    expect(() => readTplLayout(open)).toThrow(GoodnotesError);
  });
});

describe("readGoodnotes: what FineNotes cannot hold, approximated", () => {
  const rgba = (r: number, g: number, b: number, a: number): PbField[] =>
    [r, g, b, a].map((v, i): PbField => [i + 1, { f32: v }]);
  /** A text box body (kind 21) with a shape, a border and a fill, and no text. */
  const shapeBody = (spec: {
    origin: [number, number];
    size: [number, number];
    shape?: PbField[];
    border?: number;
    fill?: [number, number, number, number];
  }): Uint8Array =>
    pb([
      [
        21,
        {
          msg: [
            [1, { str: "SHAPE" }],
            [
              20,
              {
                msg: [
                  [
                    1,
                    {
                      msg: [
                        [1, { f32: spec.origin[0] }],
                        [2, { f32: spec.origin[1] }],
                      ],
                    },
                  ],
                ],
              },
            ],
            [
              21,
              {
                msg: [
                  [
                    2,
                    {
                      msg: [
                        [1, { f32: spec.size[0] }],
                        [2, { f32: spec.size[1] }],
                      ],
                    },
                  ],
                ],
              },
            ],
            ...(spec.shape ? [[22, { msg: spec.shape }] as PbField] : []),
            [30, { msg: [[1, { msg: [[1, { msg: rgba(...(spec.fill ?? [0, 0, 0, 0])) }]] }]] }],
            [
              31,
              {
                msg: [
                  ...(spec.border ? [[1, { f32: spec.border }] as PbField] : []),
                  [3, { msg: [[1, { msg: rgba(1, 0, 0, 1) }]] }],
                ],
              },
            ],
          ],
        },
      ],
    ]);
  const vertex = (x: number, y: number): PbField => [
    1,
    {
      msg: [
        [
          1,
          {
            msg: [
              [1, { f32: x }],
              [2, { f32: y }],
            ],
          },
        ],
        [2, { int: 1 }],
      ],
    },
  ];
  const diamond: PbField[] = [
    [
      3,
      {
        msg: [
          [
            1,
            {
              msg: [
                vertex(0.5, 0),
                vertex(1, 0.5),
                vertex(0.5, 1),
                vertex(0, 0.5),
                [2, { int: 1 }],
              ],
            },
          ],
        ],
      },
    ],
  ];
  function withNotes(records: Uint8Array[], extra: Record<string, Uint8Array> = {}) {
    const files = notebook([{ id: PAGE_A, template: "T-RULED", order: "a" }]);
    files.set(`notes/${layerId(PAGE_A)}`, delimited(records));
    for (const [k, v] of Object.entries(extra)) files.set(k, v);
    return readGoodnotes(files, "");
  }

  it("draws polygons as outlines with their fills, and brings rectangles over as boxes with a border", () => {
    const result = withNotes([
      shapeBody({
        origin: [100, 100],
        size: [100, 120],
        shape: diamond,
        border: 6,
        fill: [1, 0, 0, 0.1],
      }),
      shapeBody({
        origin: [10, 10],
        size: [200, 100],
        shape: [[1, { msg: [[1, { f32: 80 }]] }]],
        border: 3,
      }),
      // Narrower than the narrowest box the loader keeps: an outline and a filled box.
      shapeBody({ origin: [300, 300], size: [50, 40], border: 2, fill: [0, 0, 1, 1] }),
      // A frame with neither a border nor a drawn shape: nothing to show.
      shapeBody({ origin: [0, 0], size: [10, 10], shape: [[1, { str: "" }]] }),
    ]);
    const page = result.doc.pages[0];
    expect(page.strokes.map((s) => [s.shape, s.color, s.pts.length / 3])).toEqual([
      ["diamond", "#ff0000", 5],
      ["rect", "#ff0000", 5],
    ]);
    const [d] = page.strokes;
    expect(d.pts[0]).toBeCloseTo(150 * K, 1);
    expect(d.pts[1]).toBeCloseTo(100 * K, 1);
    expect(d.size).toBeCloseTo(6 * K, 1);
    const at = (v: number): number => Math.round(v * K * 100) / 100;
    expect(page.textBoxes).toEqual([
      {
        id: "t1",
        x: at(10),
        y: at(10),
        w: at(200),
        h: at(100),
        text: "",
        color: "#000000",
        fontSize: 22,
        border: { width: at(3), color: "#ff0000" },
        // The radius is capped at half the height, as the outline's was.
        radius: at(50),
      },
      {
        id: "t2",
        x: at(300),
        y: at(300),
        w: at(50),
        h: at(40),
        text: "",
        color: "#000000",
        fontSize: 22,
        fill: "#0000ff",
      },
    ]);
    // The framed box survives a save and a load unchanged: nothing the loader drops.
    expect(decodeDocument(encodeDocument(result.doc)).pages[0].textBoxes[0]).toEqual(
      page.textBoxes[0],
    );
    // The diamond keeps its translucent fill on its outline (alpha 0.1).
    expect(d.fill).toBe("#ff00001a");
    expect(decodeDocument(encodeDocument(result.doc)).pages[0].strokes[0].fill).toBe("#ff00001a");
    expect(result.warnings).toEqual(["2 shapes came over as outlines (page 1)."]);
  });

  // Built as `Test (Goodnotes)` (Joost's export, 2026-10-12) holds its one
  // linked text box: every run of the link carries the URL in attribute 4
  // next to its colour (3), typeface (30) and size (40), and Goodnotes
  // splits runs where the font changes, here mid-word. A page link is
  // `?anchor=` the URL-encoded base64 of "page-<id>", then `#` the base64 of
  // the element on that page it was made from.
  describe("links in typed text", () => {
    const anchor = (pageId: string): string =>
      `https://app.goodnotes.com/documents/?anchor=${encodeURIComponent(btoa(`page-${pageId}`))}` +
      `#${btoa("7C8442C6-96A2-4733-91D2-E360A18EAE1C")}`;
    const run = (str: string, url?: string): PbField => [
      1,
      {
        msg: [
          [1, { str }],
          [
            2,
            {
              msg: [
                [
                  3,
                  {
                    msg: [
                      [1, { f32: 0 }],
                      [2, { f32: 0 }],
                      [3, { f32: 0 }],
                      [4, { f32: 1 }],
                    ],
                  },
                ],
                ...(url ? [[4, { str: url }] as PbField] : []),
                [30, { str: "Helvetica" }],
                [40, { f32: 24 }],
              ],
            },
          ],
        ],
      },
    ];
    const textBox = (runs: PbField[]): Uint8Array =>
      pb([
        [
          21,
          {
            msg: [
              [
                20,
                {
                  msg: [
                    [
                      1,
                      {
                        msg: [
                          [1, { f32: 10 }],
                          [2, { f32: 10 }],
                        ],
                      },
                    ],
                  ],
                },
              ],
              [32, { msg: [[1, { msg: [[2, { bytes: bv4Raw(pb(runs)) }]] }]] }],
            ],
          },
        ],
      ]);
    const read = (...boxes: PbField[][]) => {
      const files = notebook([
        { id: PAGE_A, template: "T-RULED", order: "a" },
        { id: PAGE_B, template: "T-RULED", order: "b" },
      ]);
      files.set(`notes/${layerId(PAGE_A)}`, delimited(boxes.map(textBox)));
      const result = readGoodnotes(files, "Lectures");
      return { texts: result.doc.pages[0].textBoxes.map((b) => b.text), result };
    };

    it("makes a link to a page of this notebook a link inside the note, whatever its runs", () => {
      const { texts, result } = read([
        run("See "),
        run("this pa", anchor(PAGE_B)),
        run("ge ", anchor(PAGE_B)),
        run("first."),
      ]);
      expect(texts).toEqual(["See [[#page=2|this page]] first."]);
      expect(result.warnings).toEqual([]);
      // A tap on it scrolls the notebook it is in to page 2.
      const [, link] = textSegments(texts[0]);
      expect(link).toEqual({ text: "this page", target: "#page=2" });
      expect(pageInThisNotebook(link.target ?? "", 2, () => false)).toBe(1);
    });

    it("makes a web link a markdown link, or leaves an address that is its own words", () => {
      const { texts, result } = read(
        [run("Read "), run("the notes", "https://example.org/notes"), run(".")],
        [run("https://example.org", "https://example.org")],
        [run("Wiki", "https://en.wikipedia.org/wiki/Mercury_(planet)")],
      );
      expect(texts).toEqual([
        "Read [the notes](https://example.org/notes).",
        "https://example.org",
        "[Wiki](https://en.wikipedia.org/wiki/Mercury_%28planet%29)",
      ]);
      expect(texts.map((t) => textLinkTargets(t))).toEqual([
        ["https://example.org/notes"],
        ["https://example.org"],
        ["https://en.wikipedia.org/wiki/Mercury_%28planet%29"],
      ]);
      expect(result.warnings).toEqual([]);
    });

    it("keeps the words of a link to another notebook, and says so", () => {
      const { texts, result } = read([run("Old "), run("summary", anchor("NOT-HERE"))]);
      expect(texts).toEqual(["Old summary"]);
      expect(hasTextLinks(texts[0])).toBe(false);
      expect(result.warnings).toEqual([
        "1 text box links to another Goodnotes notebook; those words came over without the link (page 1).",
      ]);
    });

    it("writes a link out after words that cannot carry one", () => {
      const { texts, result } = read(
        [run("[1]", "https://example.org/ref")],
        [run("line one\nline two", anchor(PAGE_B))],
      );
      expect(texts).toEqual(["[1] (https://example.org/ref)", "line one\nline two (→ page 2)"]);
      expect(result.warnings).toEqual([
        "2 text boxes keep a link written after the words, which cannot hold one (page 1).",
      ]);
    });

    it("reads only Goodnotes page links as pages", () => {
      expect(goodnotesPageLink("https://example.org/?anchor=cGFnZS1Y")).toBeNull();
      expect(goodnotesPageLink("https://app.goodnotes.com/documents/?anchor=%%%")).toBeNull();
      expect(goodnotesPageLink("https://app.goodnotes.com/documents/?anchor=!!")).toBeNull();
      expect(
        goodnotesPageLink(`https://app.goodnotes.com/documents/?anchor=${btoa("note-1")}`),
      ).toBeNull();
      expect(goodnotesPageLink(anchor(PAGE_B))).toBe(PAGE_B);
    });
  });

  it("signs a comment with its author, in its colour and size", () => {
    const comment = (text: string | null, author?: string): Uint8Array =>
      pb([
        [
          20,
          {
            msg: [
              [
                20,
                {
                  msg: [
                    [
                      1,
                      {
                        msg: [
                          [1, { f32: 50 }],
                          [2, { f32: 60 }],
                        ],
                      },
                    ],
                  ],
                },
              ],
              [
                21,
                {
                  msg: [
                    [
                      2,
                      {
                        msg: [
                          [1, { f32: 256 }],
                          [2, { f32: 256 }],
                        ],
                      },
                    ],
                  ],
                },
              ],
              [30, { msg: rgba(0.92, 0.85, 1, 1) }],
              ...(text === null
                ? []
                : [
                    [
                      31,
                      {
                        msg: [
                          [
                            1,
                            {
                              msg: [
                                [2, { bytes: bv4Raw(pb([[1, { msg: [[1, { str: text }]] }]])) }],
                              ],
                            },
                          ],
                        ],
                      },
                    ] as PbField,
                  ]),
              ...(author ? [[33, { str: author }] as PbField] : []),
            ],
          },
        ],
      ]);
    const result = withNotes([
      comment("Check this", "Jj doe"),
      comment(null, "Jj doe"),
      comment(null),
    ]);
    const [signed, bare, nobody] = result.doc.pages[0].textBoxes;
    expect(signed).toMatchObject({ text: "Jj doe: Check this", fill: "#ebd9ff" });
    expect(signed.x).toBeCloseTo(50 * K, 1);
    expect(signed.h).toBeCloseTo(256 * K, 1);
    expect(bare.text).toBe("Comment by Jj doe");
    expect(nobody.text).toBe("Comment by someone");
  });

  it("keeps what Goodnotes' own recognition read, page by page", () => {
    const group = (text: string): PbField => [
      6,
      {
        msg: [
          [3, { str: text }],
          [3, { str: "alt" }],
        ],
      },
    ];
    const index = pb([
      [3, { str: "typed" }],
      group("What"),
      group("'s"),
      group(" "),
      group("up"),
      group("\n"),
      group("  "),
      group("\n"),
      group("next"),
    ]);
    expect(searchText(index)).toBe("What's up\nnext");
    expect(searchText(undefined)).toBe("");
    expect(searchText(new Uint8Array([0xff]))).toBe("");

    const files = notebook([
      { id: PAGE_A, template: "T-RULED", order: "a" },
      { id: PAGE_B, template: "T-RULED", order: "b" },
    ]);
    files.set(`search/${layerId(PAGE_B)}`, index);
    expect(readGoodnotes(files, "").pageText).toEqual(["", "What's up\nnext"]);
    expect(
      readGoodnotes(notebook([{ id: PAGE_A, template: "T-RULED", order: "a" }]), "").pageText,
    ).toBeUndefined();
  });
});

describe("readGoodnotes: shapes (FineNotes#442)", () => {
  /**
   * The header and body records of ten strokes Goodnotes made into shapes,
   * cut byte for byte from two real notebooks (`fixtures/README.md`): a
   * rectangle, a five-point star, a straight highlighter line, two turned
   * ellipses and a triangle, then a curve, a deleted line, a highlighter
   * line and a line. Their point data is empty; the shape is field 9.
   */
  const SHAPES = new Uint8Array(
    readFileSync(join(__dirname, "fixtures", "goodnotes-shapes.notes")),
  );
  const imported = (): Stroke[] => {
    const files = notebook([{ id: PAGE_A, template: "T-RULED", order: "a" }]);
    files.set(`notes/${layerId(PAGE_A)}`, SHAPES);
    const result = readGoodnotes(files, "");
    expect(result.warnings).toEqual([]);
    return result.doc.pages[0].strokes;
  };
  /** A stroke's points back in Goodnotes units. */
  const xy = (s: Stroke): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (let i = 0; i + 1 < s.pts.length; i += 3) out.push([s.pts[i] / K, s.pts[i + 1] / K]);
    return out;
  };
  const box = (s: Stroke): [number, number, number, number] => {
    const p = xy(s);
    const xs = p.map((q) => q[0]);
    const ys = p.map((q) => q[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };

  it("brings every live shape over as a shape stroke, the deleted one left out", () => {
    const strokes = imported();
    expect(strokes.map((s) => s.shape)).toEqual([
      "rect",
      "polygon",
      "line",
      "ellipse",
      "triangle",
      "ellipse",
      "path",
      "line",
      "line",
    ]);
    expect(strokes.map((s) => s.tool)).toEqual([
      "pen",
      "pen",
      "highlighter",
      "pen",
      "pen",
      "pen",
      "pen",
      "highlighter",
      "pen",
    ]);
  });

  it("puts each where Goodnotes drew it, at its width and in its colour", () => {
    const [rect, star, marker, upright, triangle, flat, curve, marker2, line] = imported();
    // The rectangle: centre (53.6, 326.9), 15.6 × 11.51 across.
    const expected = [45.8, 321.145, 61.4, 332.655];
    box(rect).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 1));
    expect(rect.pts).toHaveLength(5 * 3);
    expect(rect.color).toBe("#82218b");
    expect(rect.size).toBeCloseTo(1.039 * K, 1);
    // The star and the triangle keep their corners, closed.
    expect(xy(star)).toHaveLength(6);
    expect(xy(star)[0]).toEqual(xy(star)[5]);
    expect(xy(triangle).map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([
      [90, 322],
      [81, 331],
      [95, 331],
      [90, 322],
    ]);
    // The highlighter lines keep their ends and their full width.
    expect(xy(marker).map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([
      [206, 189],
      [357, 189],
    ]);
    expect(marker.size).toBeCloseTo(36 * K, 1);
    expect(marker2.size).toBeCloseTo(24 * K, 1);
    expect(line.size).toBeCloseTo(1.819 * K, 1);
    // An ellipse is its centre, its radii and its turn: the upright one
    // (turned -1.324 rad) is taller than wide, the flat one (-0.178) wider
    // and, as Goodnotes drew it, higher at its right end.
    expect(xy(upright)).toHaveLength(65);
    const [ux0, uy0, ux1, uy1] = box(upright);
    expect((ux0 + ux1) / 2).toBeCloseTo(115, 0);
    expect((uy0 + uy1) / 2).toBeCloseTo(329.4, 0);
    expect(uy1 - uy0).toBeGreaterThan(2 * 8.5);
    expect(ux1 - ux0).toBeLessThan(2 * 6.5);
    const [fx0, fy0, fx1, fy1] = box(flat);
    expect(fx1 - fx0).toBeGreaterThan(2 * 10.5);
    expect(fy1 - fy0).toBeLessThan(2 * 6.5);
    const rightmost = xy(flat).reduce((a, b) => (b[0] > a[0] ? b : a));
    const leftmost = xy(flat).reduce((a, b) => (b[0] < a[0] ? b : a));
    expect(rightmost[1]).toBeLessThan(leftmost[1]);
    // The curve: from (237.9, 184.7) to (468.6, 196.7), drawn towards its
    // control point (373.9, 109.9); its highest point is about half way there.
    const c = xy(curve);
    expect(c.length).toBeGreaterThanOrEqual(25);
    expect(c[0][0]).toBeCloseTo(237.9, 1);
    expect(c[c.length - 1][0]).toBeCloseTo(468.6, 1);
    expect(Math.min(...c.map((p) => p[1]))).toBeCloseTo(150, 0);
  });

  it("moves a shape by its lasso offset, as Goodnotes draws it", () => {
    // Two real lines from a third notebook, each moved (2.241, 0.4483) with
    // the lasso: its render puts them there, not where field 9 alone says.
    const files = notebook([{ id: PAGE_A, template: "T-RULED", order: "a" }]);
    files.set(
      `notes/${layerId(PAGE_A)}`,
      new Uint8Array(readFileSync(join(__dirname, "fixtures", "goodnotes-shapes-moved.notes"))),
    );
    const result = readGoodnotes(files, "");
    // Field 9's ends and the offset both strokes carry, in Goodnotes units
    // (`xy` reads the import back in them); field 9 alone is 2.2 off in x.
    const field9 = [
      [
        [134.0858, 985.222],
        [142.8357, 985.222],
      ],
      [
        [74.7223, 998.2368],
        [252.3449, 998.2368],
      ],
    ];
    const [dx, dy] = [2.2413, 0.4483];
    const strokes = result.doc.pages[0].strokes;
    expect(strokes).toHaveLength(2);
    strokes.forEach((s, i) => {
      expect(s.shape).toBe("line");
      xy(s).forEach(([x, y], j) => {
        expect(x).toBeCloseTo(field9[i][j][0] + dx, 1);
        expect(y).toBeCloseTo(field9[i][j][1] + dy, 1);
      });
    });
  });

  it("says so when a shape is one it cannot read, rather than drop it", () => {
    // The first fixture stroke, its real (empty) points kept, given a field 9
    // of a kind not seen yet.
    const [, first] = splitDelimited(SHAPES);
    const points = Message.parse(first).message(7)?.bytes(2);
    expect(points?.length).toBe(67);
    const unknown = pb([
      [
        7,
        {
          msg: [
            [1, { str: "UNKNOWN-SHAPE" }],
            [2, { bytes: points as Uint8Array }],
            [9, { msg: [[6, { msg: [[1, { f32: 3 }]] }]] }],
          ],
        },
      ],
    ]);
    const plain = pb([
      [
        7,
        {
          msg: [
            [1, { str: "EMPTY-NINE" }],
            [2, { bytes: points as Uint8Array }],
            [9, { msg: [] }],
          ],
        },
      ],
    ]);
    const files = notebook([{ id: PAGE_A, template: "T-RULED", order: "a" }]);
    files.set(`notes/${layerId(PAGE_A)}`, delimited([unknown, plain]));
    const result = readGoodnotes(files, "");
    expect(result.doc.pages[0].strokes).toEqual([]);
    // The unknown shape is reported; a stroke with nothing in it is still no loss.
    expect(result.warnings).toEqual(["1 stroke could not be read (page 1)."]);
  });

  it("writes shapes FineNotes reads back as the same shapes", () => {
    const files = notebook([{ id: PAGE_A, template: "T-RULED", order: "a" }]);
    files.set(`notes/${layerId(PAGE_A)}`, SHAPES);
    const { doc } = readGoodnotes(files, "");
    // Pressure is kept as a byte, so 0.5 comes back as 128/255: compare the rest.
    const look = (s: Stroke) => ({ ...s, pts: xy(s).flat() });
    const back = decodeDocument(encodeDocument(doc)).pages[0].strokes.map(look);
    expect(back).toEqual(doc.pages[0].strokes.map(look));
  });
});
