import { describe, expect, it } from "vitest";
import { type Page, blankPage, emptyDocument } from "../../src/model/document";
import { pageToInsertAfter } from "../../src/model/page-commands";
import { scanPaperFor } from "../../src/model/scan-paper";
import { buildInkFile, parseInkFile } from "../../src/model/serialize";

const A4 = { width: 1024, height: 1448 };
const LANDSCAPE = { width: 2000, height: 1400 };
const PATH = "Images/Scan.pdf";

function page(bottom?: number): Page {
  const made = blankPage("p1", A4);
  if (bottom !== undefined) {
    made.images.push({ id: "i1", path: "a.png", x: 100, y: bottom - 50, w: 200, h: 50 });
  }
  return made;
}

describe("scanPaperFor", () => {
  it("makes the scan the whole page, at the page's width", () => {
    expect(scanPaperFor(page(), LANDSCAPE, PATH)).toEqual({
      backdrop: { kind: "pdf", path: PATH, page: 0, scan: true },
      geometry: { width: 1024, height: 717 },
    });
    // What is written on the scan's own part asks for nothing more.
    expect(scanPaperFor(page(600), LANDSCAPE, PATH).geometry.height).toBe(717);
  });

  it("never cuts off what is written lower than the scan reaches", () => {
    const { backdrop, geometry } = scanPaperFor(page(1300), LANDSCAPE, PATH);
    expect(geometry).toEqual({ width: 1024, height: 1300 });
    expect(backdrop.frame).toEqual({ x: 0, y: 0, width: 1024, height: 717 });
  });

  it("does not bring back what was already past the page's foot", () => {
    expect(scanPaperFor(page(9000), LANDSCAPE, PATH).geometry.height).toBe(A4.height);
  });

  it("keeps the page's margin, with the scan where the paper was", () => {
    const noted = page();
    noted.geometry = { width: 1362, height: 1448 };
    noted.backdrop = {
      kind: "ruled-wide",
      frame: { x: 338, y: 0, width: 1024, height: 1448 },
      marginPaper: "lined",
      marginSpacing: 30,
    };
    expect(scanPaperFor(noted, LANDSCAPE, PATH)).toEqual({
      backdrop: {
        kind: "pdf",
        path: PATH,
        page: 0,
        scan: true,
        frame: { x: 338, y: 0, width: 1024, height: 717 },
        marginPaper: "lined",
        marginSpacing: 30,
      },
      geometry: { width: 1362, height: 717 },
    });
  });
});

describe("a page added after a scan", () => {
  const scan = (id: string, height: number): Page => ({
    ...blankPage(id, { width: 1024, height }),
    backdrop: { kind: "pdf", path: PATH, page: 0, scan: true },
  });

  it("takes the notebook's size and paper, not the scan's", () => {
    const doc = emptyDocument(1024);
    const paper = blankPage("p1", A4);
    paper.backdrop = { kind: "ruled-wide", paperColor: "#fdf6e3" };
    doc.pages = [paper, scan("p2", 307), scan("p3", 10240)];
    const added = pageToInsertAfter(doc, 2)!.page;
    expect(added.geometry).toEqual(A4);
    expect(added.backdrop).toEqual({ kind: "ruled-wide", paperColor: "#fdf6e3" });
  });

  it("is an ordinary blank page where every page is a scan", () => {
    const doc = emptyDocument(1024);
    doc.pages = [scan("p1", 307)];
    const added = pageToInsertAfter(doc, 0)!.page;
    expect(added.geometry).toEqual(blankPage().geometry);
    expect(added.backdrop).toEqual({ kind: "blank" });
  });

  it("still does after saving and loading", () => {
    const doc = emptyDocument(1024);
    doc.pages = [blankPage("p1", A4), scan("p2", 307)];
    const loaded = parseInkFile(buildInkFile("", doc)).doc!;
    expect(loaded.pages[1].backdrop).toEqual({ kind: "pdf", path: PATH, page: 0, scan: true });
  });
});
