import { describe, expect, it } from "vitest";
import { type InkDocument, blankPage, emptyDocument } from "../../src/model/document";
import {
  SCAN_MARGIN,
  buildScanInsert,
  pdfPageGeometry,
  scanFileName,
  scanImageBox,
} from "../../src/model/scan-commands";

const A4 = { width: 1024, height: 1448 };

function notebook(pages = 3): InkDocument {
  const doc = emptyDocument(1024);
  doc.pages = Array.from({ length: pages }, (_, i) => blankPage(`p${i + 1}`, A4));
  const second = doc.pages[1];
  if (second) {
    second.backdrop = { kind: "ruled-wide", paperColor: "#fdf6e3" };
    second.images.push({ id: "i4", path: "old.png", x: 0, y: 0, w: 10, h: 10 });
  }
  return doc;
}

const snapshot = (doc: InkDocument): string => JSON.stringify(doc);

describe("scanFileName", () => {
  it("stamps the time, and numbers the pages of a multi-page scan", () => {
    const at = new Date(2026, 8, 22, 9, 5, 7);
    expect(scanFileName(at)).toBe("Scan 20260922-090507");
    expect(scanFileName(at, 1, 3)).toBe("Scan 20260922-090507 p2");
  });
});

describe("pdfPageGeometry", () => {
  it("takes the PDF page's shape at the notebook's short side", () => {
    expect(pdfPageGeometry(A4, { width: 595, height: 842 })).toEqual({ width: 1024, height: 1449 });
    expect(pdfPageGeometry({ width: 1448, height: 1024 }, { width: 842, height: 595 })).toEqual({
      width: 1449,
      height: 1024,
    });
  });

  it("falls back to the current page for a page with no size", () => {
    expect(pdfPageGeometry(A4, { width: 0, height: 792 })).toEqual(A4);
    expect(pdfPageGeometry(A4, { width: Number.NaN, height: 1 })).toEqual(A4);
  });
});

describe("scanImageBox", () => {
  it("fills the page inside the margin, aspect kept, centred", () => {
    const m = 1024 * SCAN_MARGIN;
    const box = scanImageBox({ width: 1448, height: 2048 }, A4);
    expect(box.w / box.h).toBeCloseTo(1448 / 2048, 9);
    // Width-limited: exactly the margin on each side.
    expect(box.x).toBeCloseTo(m, 9);
    expect(box.x + box.w).toBeCloseTo(1024 - m, 9);
    expect(box.y).toBeGreaterThanOrEqual(m - 1e-9);
    expect(box.y + box.h).toBeLessThanOrEqual(1448 - m + 1e-9);
    expect(box.y + box.h / 2).toBeCloseTo(724, 9);
  });

  it("enlarges a small scan to the page, and survives a nonsense size", () => {
    const small = scanImageBox({ width: 100, height: 50 }, A4);
    expect(small.w).toBeCloseTo(1024 - 2 * 1024 * SCAN_MARGIN, 9);
    const odd = scanImageBox({ width: 0, height: Number.NaN }, A4);
    expect(odd.w).toBeCloseTo(odd.h, 9);
  });
});

describe("buildScanInsert", () => {
  const scans = [
    { path: "Scan 1.jpg", width: 1448, height: 2048 },
    { path: "Scan 2.jpg", width: 2048, height: 1448 },
    { path: "Scan 3.png", width: 1400, height: 2000 },
  ];

  /** What the view makes of three photos scanned in one go. */
  const session = {
    kind: "pdf" as const,
    path: "Scan 1.pdf",
    pages: scans.map(({ width, height }) => ({ width, height })),
    fit: "width" as const,
  };

  it("makes each scan the page itself, as wide as the page beside it (FineNotes#443)", () => {
    const doc = notebook();
    const before = snapshot(doc);
    const insert = buildScanInsert(doc, 1, [session])!;
    insert.command.apply(doc);
    expect(insert.addedPages).toBe(true);
    expect(doc.pages.map((p) => p.id)).toEqual(["p1", "p2", "p4", "p5", "p6", "p3"]);
    expect(doc.pages.slice(2, 5).map((p) => p.backdrop)).toEqual(
      [0, 1, 2].map((page) => ({ kind: "pdf", path: "Scan 1.pdf", page, scan: true })),
    );
    expect(doc.pages.slice(2, 5).every((p) => p.images.length === 0)).toBe(true);
    // Always the notebook's width, the height by the scan's shape: a landscape scan is lower.
    expect(doc.pages.slice(2, 5).map((p) => p.geometry)).toEqual([
      { width: 1024, height: 1448 },
      { width: 1024, height: 724 },
      { width: 1024, height: 1463 },
    ]);
    expect(insert.command.label).toBe("Scan 3 pages");
    const after = snapshot(doc);
    insert.command.invert(doc);
    expect(snapshot(doc)).toBe(before);
    insert.command.apply(doc);
    expect(snapshot(doc)).toBe(after);
  });

  it("shows a tiny, a huge and an odd picture at the same width", () => {
    const doc = notebook(1);
    const pages = [
      { width: 40, height: 30 },
      { width: 9000, height: 6000 },
      { width: 300, height: 3000 },
    ];
    buildScanInsert(doc, 0, [{ ...session, pages }])!.command.apply(doc);
    expect(doc.pages.slice(1).map((p) => p.geometry)).toEqual([
      { width: 1024, height: 768 },
      { width: 1024, height: 683 },
      { width: 1024, height: 10240 },
    ]);
  });

  it("never adds a page to a single-page document", () => {
    const doc = notebook(1);
    doc.single = true;
    const before = snapshot(doc);
    const insert = buildScanInsert(doc, 0, scans.slice(0, 2))!;
    insert.command.apply(doc);
    expect(insert.addedPages).toBe(false);
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0].images.map((i) => i.path)).toEqual(["Scan 1.jpg", "Scan 2.jpg"]);
    expect(new Set(doc.pages[0].images.map((i) => i.id)).size).toBe(2);
    expect(insert.placed.every((p) => p.pageIndex === 0 && p.pageId === "p1")).toBe(true);
    insert.command.invert(doc);
    expect(snapshot(doc)).toBe(before);
  });

  it("adds a PDF as one PDF-backed page per PDF page, shaped like each page", () => {
    const doc = notebook();
    const before = snapshot(doc);
    const pdf = {
      kind: "pdf" as const,
      path: "Scanned Document.pdf",
      pages: [
        { width: 612, height: 792 }, // Letter, portrait
        { width: 842, height: 595 }, // A4, landscape
      ],
    };
    const insert = buildScanInsert(doc, 0, [pdf])!;
    insert.command.apply(doc);
    expect(doc.pages.map((p) => p.id)).toEqual(["p1", "p4", "p5", "p2", "p3"]);
    expect(doc.pages[1].backdrop).toEqual({ kind: "pdf", path: "Scanned Document.pdf", page: 0 });
    expect(doc.pages[2].backdrop).toEqual({ kind: "pdf", path: "Scanned Document.pdf", page: 1 });
    expect(doc.pages[1].geometry).toEqual({ width: 1024, height: 1325 });
    expect(doc.pages[2].geometry).toEqual({ width: 1449, height: 1024 });
    expect(doc.pages[1].images).toEqual([]);
    expect(insert.placed).toEqual([
      { pageId: "p4", pageIndex: 1 },
      { pageId: "p5", pageIndex: 2 },
    ]);
    expect(insert.command.label).toBe("Scan 2 pages");
    insert.command.invert(doc);
    expect(snapshot(doc)).toBe(before);
  });

  it("gives each slide room for notes below it, in the same undo step (discussion #383)", () => {
    const doc = notebook();
    const before = snapshot(doc);
    const deck = {
      kind: "pdf" as const,
      path: "Lecture 7.pdf",
      pages: [
        { width: 960, height: 540 },
        { width: 960, height: 540 },
      ],
      room: "below" as const,
    };
    const insert = buildScanInsert(doc, 0, [deck])!;
    insert.command.apply(doc);
    const slide = doc.pages[1];
    // The slide at the notebook's short side (1820 x 1024), then 85 % of its width below: A4-shaped.
    expect(slide.geometry).toEqual({ width: 1820, height: 1024 + 1547 });
    expect(slide.backdrop).toEqual({
      kind: "pdf",
      path: "Lecture 7.pdf",
      page: 0,
      frame: { x: 0, y: 0, width: 1820, height: 1024 },
      marginPaper: "lined",
    });
    expect(doc.pages[2].geometry).toEqual(slide.geometry);
    // A second deck imported after a slide with room keeps the slide's size, not the grown page's.
    const again = buildScanInsert(doc, 1, [deck])!;
    again.command.apply(doc);
    expect(doc.pages[2].geometry).toEqual(slide.geometry);
    expect(doc.pages[2].backdrop.frame).toEqual({ x: 0, y: 0, width: 1820, height: 1024 });
    again.command.invert(doc);
    insert.command.invert(doc);
    expect(snapshot(doc)).toBe(before);
  });

  it("puts the room beside an upright page, and none when none is chosen", () => {
    const doc = notebook();
    const sheet = { width: 595, height: 842 };
    const beside = buildScanInsert(doc, 0, [
      { kind: "pdf", path: "Sheet.pdf", pages: [sheet], room: "beside" },
    ])!;
    beside.command.apply(doc);
    expect(doc.pages[1].geometry).toEqual({ width: 2048, height: 1449 });
    expect(doc.pages[1].backdrop.frame).toEqual({ x: 0, y: 0, width: 1024, height: 1449 });
    const none = buildScanInsert(doc, 0, [
      { kind: "pdf", path: "Sheet.pdf", pages: [sheet], room: "none" },
    ])!;
    none.command.apply(doc);
    expect(doc.pages[1].backdrop).toEqual({ kind: "pdf", path: "Sheet.pdf", page: 0 });
  });

  it("places each page on the sheet an arrangement describes, in one undo step", () => {
    const doc = notebook();
    const before = snapshot(doc);
    const slide = { width: 960, height: 540 };
    const arrangement = {
      sheet: { width: 1000, height: 1400 },
      frameShare: 0.8,
      alignX: 0.5,
      alignY: 0,
    };
    const insert = buildScanInsert(doc, 0, [
      {
        kind: "pdf",
        path: "Deck.pdf",
        pages: [slide, slide],
        room: { arrangement, paper: "dotted" },
      },
    ])!;
    insert.command.apply(doc);
    const page = doc.pages[1];
    const frame = page.backdrop.frame!;
    // The slide is drawn into a frame at 80 % of the sheet, a sheet the user chose.
    expect(frame.width).toBe(800);
    expect(page.geometry.width).toBe(1000);
    expect(page.backdrop).toMatchObject({ sheet: true });
    expect(frame.x).toBeGreaterThan(0);
    expect(frame.y).toBe(0);
    expect(page.geometry.width).toBeGreaterThan(frame.width);
    expect(page.geometry.height).toBeGreaterThan(frame.height);
    expect(page.backdrop.marginPaper).toBe("dotted");
    expect(doc.pages[2].backdrop.frame).toEqual(frame);
    insert.command.invert(doc);
    expect(snapshot(doc)).toBe(before);
  });

  it("imports selected source pages in range order and restores exact bytes on undo/redo", () => {
    const doc = notebook();
    const before = snapshot(doc);
    const insert = buildScanInsert(doc, 1, [
      {
        kind: "pdf",
        path: "Lecture.pdf",
        pages: [
          { width: 842, height: 595, page: 4 },
          { width: 595, height: 842, page: 0 },
          { width: 612, height: 792, page: 2 },
        ],
      },
    ])!;
    insert.command.apply(doc);
    expect(doc.pages.slice(2, 5).map((page) => page.backdrop)).toEqual([
      { kind: "pdf", path: "Lecture.pdf", page: 4 },
      { kind: "pdf", path: "Lecture.pdf", page: 0 },
      { kind: "pdf", path: "Lecture.pdf", page: 2 },
    ]);
    const after = snapshot(doc);
    insert.command.invert(doc);
    expect(snapshot(doc)).toBe(before);
    insert.command.apply(doc);
    expect(snapshot(doc)).toBe(after);
  });

  it("leaves a PDF out of a single page, which can take no pages", () => {
    const doc = notebook(1);
    doc.single = true;
    const pdf = { kind: "pdf" as const, path: "a.pdf", pages: [{ width: 612, height: 792 }] };
    expect(buildScanInsert(doc, 0, [pdf])).toBeNull();
    const mixed = buildScanInsert(doc, 0, [pdf, scans[0]])!;
    mixed.command.apply(doc);
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0].images.map((i) => i.path)).toEqual(["Scan 1.jpg"]);
  });

  it("builds nothing for no scans or a page that is not there", () => {
    const doc = notebook();
    expect(buildScanInsert(doc, 1, [])).toBeNull();
    expect(buildScanInsert(doc, 7, [session])).toBeNull();
    // A loose photo is only for a single page.
    expect(buildScanInsert(doc, 1, scans)).toBeNull();
  });

  it("does not touch the document until applied", () => {
    const doc = notebook();
    const before = snapshot(doc);
    buildScanInsert(doc, 2, [session]);
    expect(snapshot(doc)).toBe(before);
  });
});
