import { describe, expect, it } from "vitest";
import { pdfToPage } from "../../src/canvas/pdf-text";
import {
  type InkDocument,
  type Page,
  type PdfBackdrop,
  emptyDocument,
} from "../../src/model/document";
import { History } from "../../src/model/history";
import { hasOnlyStrips, marginOf, unmarginedGeometry } from "../../src/model/page-margin";
import {
  ResizeImportedPage,
  isImportedPage,
  otherPagesSize,
  resizeStep,
} from "../../src/model/page-resize";
import { TurnPage } from "../../src/model/page-turn";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";
import { sizeGeometry } from "../../src/model/templates";

const PDF: PdfBackdrop = { kind: "pdf", path: "Scan.pdf", page: 0 };
const A4 = sizeGeometry("standard", false);
const WIDE = sizeGeometry("standard", true);

/** A huge scan, 4000 x 5000, with one of everything on it. */
function scan(): { doc: InkDocument; page: Page } {
  const doc = emptyDocument();
  const page = doc.pages[0];
  page.geometry = { width: 4000, height: 5000 };
  page.backdrop = { ...PDF, scan: true };
  page.strokes = [
    { id: "s1", color: "#000", size: 12, tool: "pen", pts: [400, 1000, 0.5, 800, 1400, 0.7] },
    {
      id: "s2",
      color: "#000",
      size: 8,
      tool: "pen",
      shape: "rect",
      radius: 40,
      pts: [100, 100, 1, 300, 300, 1],
    },
    {
      id: "s3",
      color: "#000",
      size: 8,
      tool: "pen",
      shape: "rect",
      pts: [900, 100, 1, 999, 300, 1],
    },
  ];
  page.images = [{ id: "i1", path: "a.png", x: 1000, y: 2000, w: 400, h: 200, rotation: 0.3 }];
  page.textBoxes = [
    { id: "t1", x: 100, y: 200, w: 2000, text: "Title", color: "#000", fontSize: 80, padding: 20 },
    { id: "t2", x: 2000, y: 3000, w: 320, text: "Small", color: "#000", fontSize: 22 },
  ];
  page.comments = [{ id: "c1", x: 2000, y: 2500, text: "?", author: "you", created: 1 }];
  page.sections = [{ id: "h1", x: 100, y: 4000, title: "Part" }];
  page.regions = [{ id: "rg1", name: "r", x: 100, y: 100, w: 200, h: 100 }];
  page.connectors = [
    {
      id: "cn1",
      from: { stroke: "s2", side: "right" },
      to: { stroke: "s3", side: "left" },
      color: "#000000",
      size: 8,
      width: 10,
      bends: [500, 200, 600, 250],
    },
  ];
  return { doc, page };
}

const resize = (doc: InkDocument, page: Page, size: { width: number; height: number }): void =>
  new ResizeImportedPage(page, size).apply(doc);

/** Where page point (x, y) is on the import, as a fraction of it. */
function onImport(page: Page, x: number, y: number): [number, number] {
  const f = page.backdrop.frame ?? { x: 0, y: 0, ...page.geometry };
  return [(x - f.x) / f.width, (y - f.y) / f.height];
}

describe("ResizeImportedPage", () => {
  it("scales the import to fit the new page, centred, with its proportions kept", () => {
    const { doc, page } = scan();
    resize(doc, page, A4);
    expect(page.geometry).toEqual(A4);
    const f = page.backdrop.frame;
    expect(f).toBeDefined();
    if (!f) return;
    expect(page.backdrop).toMatchObject({ ...PDF, scan: true, sheet: true });
    expect(f.width / f.height).toBeCloseTo(4000 / 5000, 3);
    expect(f.width).toBeCloseTo(A4.width, 1);
    expect(f.y).toBeCloseTo((A4.height - f.height) / 2, 1);
  });

  it("keeps everything on the page on its spot of the import, at its scale", () => {
    const { doc, page } = scan();
    const k = A4.width / 4000;
    resize(doc, page, A4);
    const near = (at: [number, number], x: number, y: number): void => {
      expect(at[0]).toBeCloseTo(x / 4000, 4);
      expect(at[1]).toBeCloseTo(y / 5000, 4);
    };
    const [s1, s2] = page.strokes;
    near(onImport(page, s1.pts[0], s1.pts[1]), 400, 1000);
    near(onImport(page, s1.pts[3], s1.pts[4]), 800, 1400);
    expect(s1.pts[2]).toBe(0.5);
    expect(s1.size).toBeCloseTo(12 * k, 6);
    expect(s2.radius).toBeCloseTo(40 * k, 6);
    const [image] = page.images;
    near(onImport(page, image.x, image.y), 1000, 2000);
    expect([image.w, image.h, image.rotation]).toEqual([400 * k, 200 * k, 0.3]);
    const [title] = page.textBoxes;
    near(onImport(page, title.x, title.y), 100, 200);
    expect(title.fontSize).toBeCloseTo(80 * k, 0);
    expect(title.padding).toBeCloseTo(20 * k, 6);
    const [comment] = page.comments ?? [];
    near(onImport(page, comment.x, comment.y), 2000, 2500);
    const [section] = page.sections ?? [];
    near(onImport(page, section.x, section.y), 100, 4000);
    const [region] = page.regions ?? [];
    near(onImport(page, region.x, region.y), 100, 100);
    expect(region.w).toBeCloseTo(200 * k, 6);
    const [connector] = page.connectors ?? [];
    near(onImport(page, connector.bends?.[0] ?? 0, connector.bends?.[1] ?? 0), 500, 200);
    expect(connector.width).toBeCloseTo(10 * k, 6);
  });

  it("keeps text readable: a box at the smallest size stays there, its corner on its spot", () => {
    const { doc, page } = scan();
    resize(doc, page, A4);
    const small = page.textBoxes[1];
    expect(small.fontSize).toBe(12);
    const at = onImport(page, small.x, small.y);
    expect(at[0]).toBeCloseTo(0.5, 4);
    expect(at[1]).toBeCloseTo(0.6, 4);
    // What the loader would change on the next open is a silent lie.
    const back = decodeDocument(encodeDocument(doc)).pages[0].textBoxes[1];
    expect(back.w).toBeCloseTo(small.w, 1);
    expect(back.fontSize).toBe(small.fontSize);
  });

  it("is one undo step that puts everything back exactly, and redoes the same", () => {
    const { doc, page } = scan();
    const before = structuredClone(doc);
    const history = new History();
    history.push(doc, new ResizeImportedPage(page, A4));
    const after = structuredClone(doc);
    history.undo(doc);
    expect(doc).toEqual(before);
    history.redo(doc);
    expect(doc).toEqual(after);
  });

  it("survives saving", () => {
    const { doc, page } = scan();
    resize(doc, page, A4);
    const back = decodeDocument(encodeDocument(doc)).pages[0];
    expect(back.geometry).toEqual(page.geometry);
    expect(back.backdrop).toEqual(page.backdrop);
  });

  it("fills a page of the same shape, without a frame", () => {
    const { doc, page } = scan();
    page.geometry = { width: A4.width * 3, height: A4.height * 3 };
    resize(doc, page, A4);
    expect(page.backdrop.frame).toBeUndefined();
    expect("sheet" in page.backdrop).toBe(false);
    expect(page.strokes[0].pts[0]).toBeCloseTo(400 / 3, 6);
  });

  it("does not shrink the import when the size is changed back and forth", () => {
    const { doc, page } = scan();
    resize(doc, page, A4);
    const frame = page.backdrop.frame;
    const x = page.strokes[0].pts[0];
    for (const size of [WIDE, A4, sizeGeometry("a5", false), WIDE, A4]) resize(doc, page, size);
    expect(page.backdrop.frame?.width).toBeCloseTo(frame?.width ?? 0, 0);
    expect(page.backdrop.frame?.y).toBeCloseTo(frame?.y ?? 0, 0);
    expect(page.strokes[0].pts[0]).toBeCloseTo(x, 0);
  });

  it("keeps what was written in the strips beside the import on the page", () => {
    const { doc, page } = scan();
    resize(doc, page, WIDE);
    const left = page.backdrop.frame?.x ?? 0;
    expect(left).toBeGreaterThan(100);
    page.strokes.push({ id: "n", color: "#000", size: 4, tool: "pen", pts: [20, 500, 1] });
    page.comments?.push({
      id: "c9",
      x: WIDE.width - 10,
      y: 90,
      text: "",
      author: "you",
      created: 2,
    });
    resize(doc, page, A4);
    expect(page.strokes[3].pts[0]).toBeGreaterThan(0);
    expect(page.comments?.[1].x).toBeLessThanOrEqual(A4.width);
  });

  it("scales a margin with the page, its lines under the same words", () => {
    const { doc, page } = scan();
    Object.assign(page, { strokes: [], images: [], textBoxes: [], connectors: [] });
    Object.assign(page, { comments: [], sections: [], regions: [] });
    page.geometry = { width: 1500, height: 1400 };
    page.backdrop = {
      ...PDF,
      frame: { x: 0, y: 0, width: 1000, height: 1400 },
      marginPaper: "lined",
    };
    new ResizeImportedPage(page, { width: 750, height: 1000 }, 40).apply(doc);
    expect(page.backdrop).toMatchObject({
      frame: { x: 0, y: 150, width: 500, height: 700 },
      sheet: true,
      marginPaper: "lined",
      marginSpacing: 20,
    });
    expect(marginOf(page)).toEqual({ left: 0, right: 250, top: 150, bottom: 150 });
    // A second change drops the strips above and below, never the margin.
    new ResizeImportedPage(page, { width: 1500, height: 1400 }).apply(doc);
    expect(page.backdrop.frame).toEqual({ x: 0, y: 0, width: 1000, height: 1400 });
    expect(page.backdrop.marginSpacing).toBe(40);
  });

  /** An empty 16:9 slide, fitted to A4 at 0.5626. */
  function slide(): { doc: InkDocument; page: Page } {
    const doc = emptyDocument();
    doc.pages[0].geometry = { width: 1820, height: 1024 };
    doc.pages[0].backdrop = { ...PDF };
    return { doc, page: doc.pages[0] };
  }
  const K = A4.width / 1820;

  it("keeps ruled margins on both sides", () => {
    const { doc, page } = slide();
    page.geometry = { width: 1536, height: 1448 };
    page.backdrop = {
      ...PDF,
      frame: { x: 256, y: 0, width: 1024, height: 1448 },
      sheet: true,
      marginPaper: "lined",
    };
    resize(doc, page, WIDE);
    resize(doc, page, A4);
    const { left, right } = marginOf(page);
    expect(left).toBeGreaterThan(80);
    expect(right).toBeCloseTo(left, 0);
    expect(page.backdrop.marginPaper).toBe("lined");
  });

  it("leaves a folded note and what is on it as they are, only moved", () => {
    const { doc, page } = slide();
    page.images = [
      {
        id: "n",
        path: "",
        x: 400,
        y: 200,
        w: 300,
        h: 300,
        sticky: { color: "#ffee88", folded: true },
      },
    ] as unknown as Page["images"];
    page.strokes = [
      { id: "s", color: "#000", size: 3, tool: "pen", onSticky: "n", pts: [420, 300, 1] },
    ];
    page.textBoxes = [
      {
        id: "t",
        x: 420,
        y: 300,
        w: 260,
        text: "Hi",
        color: "#000",
        fontSize: 16,
        padding: 10,
        onSticky: "n",
      },
    ];
    resize(doc, page, A4);
    const [note] = page.images;
    const [text] = page.textBoxes;
    expect(note.w).toBe(300);
    expect([text.x - note.x, text.y - note.y]).toEqual([20, 100]);
    expect([text.w, text.fontSize, text.padding]).toEqual([260, 16, 10]);
    expect(page.strokes[0].pts[0] - note.x).toBeCloseTo(20, 6);
  });

  it("keeps text at the smallest size on the page, and on its note", () => {
    const { doc, page } = slide();
    page.images = [
      { id: "n", path: "", x: 400, y: 200, w: 600, h: 300, sticky: { color: "#ffee88" } },
    ] as unknown as Page["images"];
    const text = { text: "Words", color: "#000", fontSize: 16 };
    page.textBoxes = [
      { id: "t1", x: 1000, y: 600, w: 780, ...text },
      { id: "t2", x: 420, y: 220, w: 560, onSticky: "n", ...text },
      { id: "t3", x: 100, y: 600, w: 400, ...text },
    ];
    resize(doc, page, A4);
    const [note] = page.images;
    const [far, noted, free] = page.textBoxes;
    expect(far.fontSize).toBe(12);
    expect(far.x + far.w).toBeCloseTo(A4.width, 6);
    expect(noted.x + noted.w).toBeCloseTo(note.x + note.w, 6);
    // With room beside it, it wraps at the same words.
    expect(free.w).toBeCloseTo(400 * (12 / 16), 6);
  });

  /** Back and forth between two sizes; the import's width on A4 each time. */
  function widthsOnA4(doc: InkDocument, page: Page, other: Page["geometry"]): number[] {
    return [1, 2, 3, 4].map(() => {
      resize(doc, page, A4);
      const width = page.backdrop.frame?.width ?? page.geometry.width;
      expect(hasOnlyStrips(page) || !page.backdrop.frame).toBe(true);
      resize(doc, page, other);
      return Math.round(width);
    });
  }
  const line = { text: "One line", color: "#000", fontSize: 22 };

  it("does not shrink the import over what is at its edge", () => {
    const slideSize = { width: 1820, height: 1024 };
    const foot = slide();
    foot.page.textBoxes = [{ id: "t", x: 100, y: 975, w: 400, ...line }];
    expect(widthsOnA4(foot.doc, foot.page, slideSize)).toEqual([1024, 1024, 1024, 1024]);

    const ink = slide();
    ink.page.strokes = [
      { id: "s", color: "#000", size: 6, tool: "pen", pts: [50, 900, 1, 60, 1022, 1] },
    ];
    expect(widthsOnA4(ink.doc, ink.page, slideSize)).toEqual([1024, 1024, 1024, 1024]);
  });

  it("does not shrink the import over small text or a folded note beside its edge", () => {
    const small = slide();
    small.page.geometry = { ...A4 };
    resize(small.doc, small.page, WIDE);
    resize(small.doc, small.page, A4);
    small.page.textBoxes = [{ id: "t", x: 500, y: 300, w: 500, ...line, fontSize: 14 }];
    resize(small.doc, small.page, WIDE);
    expect(widthsOnA4(small.doc, small.page, WIDE)).toEqual([1024, 1024, 1024, 1024]);

    const note = slide();
    note.page.geometry = { ...A4 };
    note.page.images = [
      {
        id: "n",
        path: "",
        x: 780,
        y: 200,
        w: 240,
        h: 240,
        sticky: { color: "#fe8", folded: true },
      },
    ] as unknown as Page["images"];
    resize(note.doc, note.page, WIDE);
    expect(widthsOnA4(note.doc, note.page, WIDE)).toEqual([1024, 1024, 1024, 1024]);
  });

  it("does not shrink the import over text that is all on it, however long", () => {
    const { doc, page } = slide();
    page.textBoxes = [
      { id: "t", x: 60, y: 610, w: 1100, ...line, fontSize: 40, text: "Long. ".repeat(300) },
    ];
    // As the view measures it: its lines wrap to just above the slide's foot.
    const height = (box: { w: number }): number => 400 * (box.w / 1100);
    const to = (size: Page["geometry"]): void =>
      new ResizeImportedPage(page, size, null, height).apply(doc);
    for (let i = 0; i < 3; i++) {
      to(A4);
      expect(hasOnlyStrips(page)).toBe(true);
      to({ width: 1820, height: 1024 });
      expect(page.backdrop.frame).toBeUndefined();
    }
  });

  it("keeps text typed in a strip on the page by its measured height", () => {
    const { doc, page } = slide();
    resize(doc, page, A4);
    page.textBoxes = [{ id: "t", x: 60, y: 1050, w: 500, ...line, text: "字".repeat(200) }];
    const height = (box: { w: number }): number => 275 * (box.w / 500);
    new ResizeImportedPage(page, WIDE, null, height).apply(doc);
    const [text] = page.textBoxes;
    expect(text.y + height(text)).toBeLessThanOrEqual(WIDE.height + 0.01);
  });

  it("does not shrink the import over a table beside its edge", () => {
    const { doc, page } = slide();
    page.geometry = { ...A4 };
    page.tables = [
      {
        id: "a",
        x: 444,
        y: 100,
        cols: [180, 180, 180],
        rows: [40],
        cells: [["a", "b", "c"]],
        color: "#000",
        size: 1,
        fontSize: 18,
      } as NonNullable<Page["tables"]>[number],
    ];
    expect(widthsOnA4(doc, page, sizeGeometry("a5", true))).toEqual([1024, 1024, 1024, 1024]);
  });

  it("does not shrink the import again and again over a note written in a strip", () => {
    const { doc, page } = slide();
    resize(doc, page, A4);
    page.strokes = [{ id: "s", color: "#000", size: 4, tool: "pen", pts: [300, 1200, 1] }];
    for (let i = 0; i < 4; i++) {
      resize(doc, page, { width: 1820, height: 1024 });
      expect(page.strokes[0].pts[1]).toBeLessThan(1024);
      resize(doc, page, A4);
      expect(page.backdrop.frame?.width).toBeCloseTo(1024, 0);
    }
  });

  it("makes a text box with its own height taller with its text", () => {
    const { doc, page } = slide();
    page.textBoxes = [{ id: "t", x: 100, y: 100, w: 400, h: 100, ...line, fontSize: 16 }];
    resize(doc, page, A4);
    expect(page.textBoxes[0]).toMatchObject({ fontSize: 12, w: 300, h: 75 });
  });

  it("keeps small text on a rotated page wrapping at the same words, and on its note", () => {
    const { doc, page } = slide();
    page.geometry = { ...A4 };
    page.images = [
      { id: "n", path: "", x: 100, y: 700, w: 240, h: 240, sticky: { color: "#fe8" } },
    ] as unknown as Page["images"];
    page.textBoxes = [
      { id: "t", x: 100, y: 100, w: 400, ...line, fontSize: 14 },
      { id: "u", x: 112, y: 712, w: 216, ...line, fontSize: 14, onSticky: "n" },
    ];
    new TurnPage(page.id).apply(doc);
    const before = structuredClone(doc);
    const history = new History();
    history.push(doc, new ResizeImportedPage(page, A4));
    const [free, noted] = page.textBoxes;
    expect(free.w).toBeCloseTo(400 * (12 / 14), 4);
    const [note] = page.images;
    expect(noted.x + noted.w).toBeLessThanOrEqual(note.x + note.w + 0.01);
    history.undo(doc);
    expect(doc).toEqual(before);
  });

  it("scales text in a shape with the shape", () => {
    const { doc, page } = slide();
    page.textBoxes = [
      { id: "t", x: 100, y: 100, w: 122, text: "A", color: "#000", fontSize: 40, onShape: "s" },
    ];
    resize(doc, page, A4);
    expect(page.textBoxes[0].fontSize).toBeCloseTo(40 * K, 1);
  });

  it("keeps a table's cells wrapping at the same words, as far as the page goes", () => {
    const { doc, page } = slide();
    const table = (id: string, x: number): NonNullable<Page["tables"]>[number] =>
      ({
        id,
        x,
        y: 100,
        cols: [200, 200],
        rows: [40],
        cells: [["a", "b"]],
        color: "#000",
        size: 1,
        fontSize: 18,
      }) as NonNullable<Page["tables"]>[number];
    page.tables = [table("a", 100), table("b", 1400)];
    const before = structuredClone(doc);
    const history = new History();
    history.push(doc, new ResizeImportedPage(page, A4));
    const [a, b] = page.tables;
    expect(a.fontSize).toBe(12);
    expect(a.x).toBeCloseTo(100 * K, 6);
    expect(a.cols[0]).toBeCloseTo(200 * (12 / 18), 6);
    expect(b.x + b.cols[0] + b.cols[1]).toBeCloseTo(A4.width, 6);
    history.undo(doc);
    expect(doc).toEqual(before);
  });

  it("leaves strips that are no margin: the page rotates, and new paper fills it", () => {
    const { doc, page } = slide();
    resize(doc, page, A4);
    expect(hasOnlyStrips(page)).toBe(true);
    const frame = page.backdrop.frame;
    const turn = new TurnPage(page.id);
    turn.apply(doc);
    expect(page.geometry).toMatchObject({ width: A4.height, height: A4.width });
    expect(page.backdrop).toMatchObject({
      turn: 1,
      frame: { x: frame?.y, y: 0, width: frame?.height, height: A4.width },
    });
    turn.invert(doc);
    expect(page.backdrop.frame).toEqual(frame);
    page.backdrop = { ...page.backdrop, marginPaper: "lined" };
    expect(hasOnlyStrips(page)).toBe(false);
  });

  it("keeps a rotated page's turn", () => {
    const { doc, page } = scan();
    page.backdrop = { ...PDF, turn: 1 };
    resize(doc, page, A4);
    expect(page.backdrop).toMatchObject({ turn: 1 });
  });

  it("leaves copies of a neighbour's ink to the page that owns it", () => {
    const { doc, page } = scan();
    page.strokes[0].join = "p9/s1";
    resize(doc, page, A4);
    expect(page.strokes[0].pts[0]).toBe(400);
  });

  it("puts the PDF's text where the PDF is drawn", () => {
    const { doc, page } = scan();
    const source = { width: 400, height: 500 };
    const area = (): { x?: number; y?: number; width: number; height: number } =>
      page.backdrop.frame ?? page.geometry;
    const identity: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
    resize(doc, page, A4);
    // The word at (40, 100) of the PDF, under the stroke that began on it.
    const [k, , , , dx, dy] = pdfToPage(identity, source, area());
    expect(40 * k + dx).toBeCloseTo(page.strokes[0].pts[0], 1);
    expect(100 * k + dy).toBeCloseTo(page.strokes[0].pts[1], 1);
  });

  it("changes only an import, and only to another size", () => {
    const { doc, page } = scan();
    expect(resizeStep(page, page.geometry)).toBeNull();
    page.backdrop = { kind: "blank" };
    expect(isImportedPage(page)).toBe(false);
    resize(doc, page, A4);
    expect(page.geometry.width).toBe(4000);
  });

  it("gives the next page the size chosen", () => {
    const { doc, page } = scan();
    resize(doc, page, A4);
    expect(unmarginedGeometry(page)).toEqual(A4);
  });
});

describe("otherPagesSize", () => {
  const page = (width: number, height: number, more: Partial<Page> = {}): Page => ({
    ...structuredClone(emptyDocument().pages[0]),
    backdrop: { ...PDF },
    geometry: { width, height },
    ...more,
  });

  it("is the size most other pages have", () => {
    const odd = page(4000, 5000);
    expect(otherPagesSize([page(100, 200), odd, page(100, 200), page(9, 9)], odd)).toEqual({
      width: 100,
      height: 200,
    });
  });

  it("is nothing without a common size, alone, or when the page has it", () => {
    const odd = page(4000, 5000);
    expect(otherPagesSize([odd], odd)).toBeNull();
    expect(otherPagesSize([odd, page(1, 2), page(3, 4)], odd)).toBeNull();
    expect(otherPagesSize([odd, page(4000, 5000)], odd)).toBeNull();
  });

  it("does not count boards and covers", () => {
    const odd = page(4000, 5000);
    const board = page(7, 7, { board: true });
    const cover = page(8, 8, { backdrop: { kind: "cover-orb" } });
    expect(otherPagesSize([cover, board, odd], odd)).toBeNull();
    expect(otherPagesSize([cover, board, odd, page(5, 6)], odd)).toEqual({ width: 5, height: 6 });
  });
});
