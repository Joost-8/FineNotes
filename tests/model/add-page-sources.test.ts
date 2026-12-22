import { describe, expect, it } from "vitest";
import { type InkDocument, blankPage, emptyDocument } from "../../src/model/document";
import { PAGE_SOURCE_ACCEPT, pagePlaceFor, pageSourceKind } from "../../src/model/add-page-sources";
import { buildScanInsert } from "../../src/model/scan-commands";

const A4 = { width: 1024, height: 1448 };

function notebook(pages = 3): InkDocument {
  const doc = emptyDocument(1024);
  doc.pages = Array.from({ length: pages }, (_, i) => blankPage(`p${i + 1}`, A4));
  doc.pages[1].backdrop = { kind: "ruled-wide", paperColor: "#fdf6e3" };
  return doc;
}

const scan = {
  kind: "pdf" as const,
  path: "Scan 1.pdf",
  pages: [{ width: 1448, height: 2048 }],
  fit: "width" as const,
};
const pdf = {
  kind: "pdf" as const,
  path: "deck.pdf",
  pages: [
    { width: 595, height: 842, page: 0 },
    { width: 595, height: 842, page: 1 },
  ],
};

describe("pagePlaceFor", () => {
  const pages = notebook().pages;

  it("puts pages before, after or at the end, shaped like the page it was opened on", () => {
    expect(pagePlaceFor("before", 1, pages)).toEqual({ ref: 1, at: 1 });
    expect(pagePlaceFor("after", 1, pages)).toEqual({ ref: 1, at: 2 });
    expect(pagePlaceFor("last", 1, pages)).toEqual({ ref: 1, at: 3 });
  });

  it("can go before the first page", () => {
    expect(pagePlaceFor("before", 0, pages)).toEqual({ ref: 0, at: 0 });
  });

  it("keeps a page that is gone inside the notebook", () => {
    expect(pagePlaceFor("after", 9, pages)).toEqual({ ref: 2, at: 3 });
    expect(pagePlaceFor("before", -4, pages)).toEqual({ ref: 0, at: 0 });
  });

  it("beside a board, takes the shape of the nearest page that is not one", () => {
    const doc = notebook();
    doc.pages[2] = { ...doc.pages[2], board: true, geometry: { width: 5600, height: 5600 } };
    expect(pagePlaceFor("last", 2, doc.pages)).toEqual({ ref: 1, at: 3 });
    const place = pagePlaceFor("after", 2, doc.pages);
    const insert = buildScanInsert(doc, place.ref, [scan, pdf], undefined, place.at)!;
    insert.command.apply(doc);
    expect(doc.pages.slice(3).map((p) => p.geometry.width)).toEqual([1024, 1024, 1024]);
  });
});

describe("pageSourceKind", () => {
  it("knows a PDF by its type or its name", () => {
    expect(pageSourceKind({ name: "deck", type: "application/pdf" })).toBe("pdf");
    expect(pageSourceKind({ name: "Deck.PDF", type: "" })).toBe("pdf");
  });

  it("knows a picture by its type or its name", () => {
    expect(pageSourceKind({ name: "IMG_0001", type: "image/heic" })).toBe("image");
    expect(pageSourceKind({ name: "photo.JPG", type: "" })).toBe("image");
    expect(pageSourceKind({ name: "a.png", type: "image/png; charset=binary" })).toBe("image");
  });

  it("refuses anything else", () => {
    expect(pageSourceKind({ name: "notes.txt", type: "text/plain" })).toBeNull();
    expect(pageSourceKind({ name: "noname", type: "" })).toBeNull();
  });

  it("offers PDFs and pictures in the picker", () => {
    expect(PAGE_SOURCE_ACCEPT.split(",")).toEqual(["application/pdf", ".pdf", "image/*"]);
  });
});

describe("buildScanInsert at Add page's place", () => {
  it("puts a picture's page before the page", () => {
    const doc = notebook();
    const place = pagePlaceFor("before", 1, doc.pages);
    const insert = buildScanInsert(doc, place.ref, [scan], undefined, place.at)!;
    insert.command.apply(doc);
    expect(doc.pages.map((p) => p.id)).toEqual(["p1", "p4", "p2", "p3"]);
    expect(insert.placed[0].pageIndex).toBe(1);
    expect(doc.pages[1].backdrop).toEqual({
      kind: "pdf",
      path: "Scan 1.pdf",
      page: 0,
      scan: true,
    });
  });

  it("puts a PDF's pages before the first page", () => {
    const doc = notebook();
    const place = pagePlaceFor("before", 0, doc.pages);
    const insert = buildScanInsert(doc, place.ref, [pdf], "Import PDF", place.at)!;
    insert.command.apply(doc);
    expect(doc.pages.map((p) => p.id)).toEqual(["p4", "p5", "p1", "p2", "p3"]);
    expect(insert.placed.map((p) => p.pageIndex)).toEqual([0, 1]);
    expect(doc.pages[0].backdrop).toMatchObject({ kind: "pdf", path: "deck.pdf", page: 0 });
  });

  it("puts pages at the end for Last page, and after the page by default", () => {
    const last = notebook();
    const atEnd = pagePlaceFor("last", 0, last.pages);
    buildScanInsert(last, atEnd.ref, [scan], undefined, atEnd.at)!.command.apply(last);
    expect(last.pages.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4"]);

    const after = notebook();
    buildScanInsert(after, 0, [scan])!.command.apply(after);
    expect(after.pages.map((p) => p.id)).toEqual(["p1", "p4", "p2", "p3"]);
  });

  it("is one undo step wherever it went", () => {
    const doc = notebook();
    const before = JSON.stringify(doc);
    const place = pagePlaceFor("before", 0, doc.pages);
    const insert = buildScanInsert(doc, place.ref, [scan, pdf], undefined, place.at)!;
    insert.command.apply(doc);
    expect(doc.pages).toHaveLength(6);
    insert.command.invert(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("keeps an index past either end inside the notebook", () => {
    const doc = notebook();
    buildScanInsert(doc, 0, [scan], undefined, 99)!.command.apply(doc);
    expect(doc.pages.at(-1)?.backdrop).toMatchObject({ path: "Scan 1.pdf" });
    const early = notebook();
    buildScanInsert(early, 0, [scan], undefined, -5)!.command.apply(early);
    expect(early.pages[0].backdrop).toMatchObject({ path: "Scan 1.pdf" });
  });
});
