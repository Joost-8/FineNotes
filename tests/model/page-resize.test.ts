import { describe, expect, it } from "vitest";
import { pdfToPage } from "../../src/canvas/pdf-text";
import {
  type InkDocument,
  type Page,
  type PdfBackdrop,
  emptyDocument,
} from "../../src/model/document";
import { History } from "../../src/model/history";
import { marginOf, unmarginedGeometry } from "../../src/model/page-margin";
import {
  ResizeImportedPage,
  isImportedPage,
  otherPagesSize,
  resizeStep,
} from "../../src/model/page-resize";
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
