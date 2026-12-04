import { describe, expect, it } from "vitest";
import { emptyDocument, pdfFrameOf, type InkDocument, type Page } from "../../src/model/document";
import {
  NO_MARGIN,
  SetPageMargin,
  a4BelowPercent,
  floorOfPages,
  notesRoomMargin,
  withNotesRoom,
  contentCutBy,
  hasMargin,
  marginHasContent,
  withoutMargins,
  keepContent,
  marginFloor,
  marginFor,
  marginBackdrop,
  marginSpacingOf,
  marginOf,
  marginPaperOf,
  marginStrips,
  marginPercentOf,
  marginSideOf,
  unmarginedGeometry,
  withoutFrame,
} from "../../src/model/page-margin";
import { History } from "../../src/model/history";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";
import { planPdfRaster } from "../../src/canvas/pdf-raster";
import { pdfToPage } from "../../src/canvas/pdf-text";

function pdfDoc(pages = 1): { doc: InkDocument; page: Page } {
  const doc = emptyDocument();
  doc.pages = [];
  for (let i = 0; i < pages; i++) {
    const page = { ...emptyDocument().pages[0], id: `p${i}` };
    page.geometry = { width: 1000, height: 1400 };
    page.backdrop = { kind: "pdf", path: "Slides.pdf", page: i };
    page.strokes = [];
    page.images = [];
    page.textBoxes = [];
    doc.pages.push(page);
  }
  const page = doc.pages[0];
  page.strokes.push({ id: "s1", color: "#000", size: 4, tool: "pen", pts: [100, 200, 0.5] });
  page.textBoxes.push({ id: "t1", x: 50, y: 60, w: 200, h: 40, text: "Note" } as never);
  page.comments = [{ id: "c1", x: 300, y: 400, text: "?", author: "you", created: 1 }];
  return { doc, page };
}

describe("SetPageMargin", () => {
  it("widens a page on the right and keeps the PDF and ink where they were", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 330, top: 0, bottom: 0 } }]).apply(doc);
    expect(page.geometry).toEqual({ width: 1330, height: 1400 });
    expect(page.backdrop.frame).toEqual({ x: 0, y: 0, width: 1000, height: 1400 });
    expect(page.strokes[0].pts[0]).toBe(100);
    expect(marginOf(page)).toEqual({ left: 0, right: 330, top: 0, bottom: 0 });
  });

  it("moves everything right with a margin on the left, and undo puts it back", () => {
    const { doc, page } = pdfDoc();
    const history = new History();
    history.push(
      doc,
      new SetPageMargin([{ page, margin: { left: 400, right: 0, top: 0, bottom: 0 } }]),
    );
    expect(page.backdrop.frame?.x).toBe(400);
    expect(page.strokes[0].pts[0]).toBe(500);
    expect(page.textBoxes[0].x).toBe(450);
    expect(page.comments?.[0].x).toBe(700);
    history.undo(doc);
    expect(page.geometry.width).toBe(1000);
    expect(page.backdrop.frame).toBeUndefined();
    expect(page.strokes[0].pts[0]).toBe(100);
    expect(page.textBoxes[0].x).toBe(50);
    expect(page.comments?.[0].x).toBe(300);
    history.redo(doc);
    expect(page.strokes[0].pts[0]).toBe(500);
  });

  it("changes a margin from one side to the other, moving the ink only by the left's change", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([{ page, margin: { left: 300, right: 0, top: 0, bottom: 0 } }]).apply(doc);
    new SetPageMargin([{ page, margin: { left: 0, right: 300, top: 0, bottom: 0 } }]).apply(doc);
    expect(page.backdrop.frame?.x).toBe(0);
    expect(page.geometry.width).toBe(1300);
    expect(page.strokes[0].pts[0]).toBe(100);
  });

  it("removes the frame when the margin goes back to none", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([{ page, margin: { left: 200, right: 200, top: 0, bottom: 0 } }]).apply(doc);
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }]).apply(doc);
    expect(page.backdrop.frame).toBeUndefined();
    expect(page.geometry.width).toBe(1000);
    expect(encodeDocument(doc).startsWith("v2:")).toBe(true);
  });

  it("never makes a margin narrower than the ink in it", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 400, top: 0, bottom: 0 } }]).apply(doc);
    page.strokes.push({ id: "s2", color: "#000", size: 4, tool: "pen", pts: [1250, 500, 0.5] });
    expect(marginFloor(page)).toEqual({ left: 0, right: 252, top: 0, bottom: 0 });
    const command = new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }]);
    command.apply(doc);
    expect(marginOf(page)).toEqual({ left: 0, right: 252, top: 0, bottom: 0 });
    expect(keepContent(page, { left: 0, right: 100, top: 0, bottom: 0 })).toEqual({
      left: 0,
      right: 252,
      top: 0,
      bottom: 0,
    });
  });

  it("does nothing, and keeps no step, when the margin asked for is the one there", () => {
    const { doc, page } = pdfDoc();
    const command = new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }]);
    command.apply(doc);
    expect(command.changedAny).toBe(false);
  });

  it("gives every page its margin in one undo step", () => {
    const { doc } = pdfDoc(3);
    const history = new History();
    const targets = doc.pages.map((page) => ({ page, margin: marginFor(page, "right", 33) }));
    history.push(doc, new SetPageMargin(targets));
    expect(doc.pages.map((p) => p.geometry.width)).toEqual([1330, 1330, 1330]);
    history.undo(doc);
    expect(doc.pages.map((p) => p.geometry.width)).toEqual([1000, 1000, 1000]);
  });

  it("frames a paper page too, so its ruling stays its size", () => {
    const doc = emptyDocument();
    const page = doc.pages[0];
    page.backdrop = { kind: "ruled-wide" };
    const width = page.geometry.width;
    new SetPageMargin([{ page, margin: { left: 0, right: 100, top: 0, bottom: 0 } }]).apply(doc);
    expect(page.backdrop).toMatchObject({ kind: "ruled-wide", frame: { x: 0, width } });
  });
});

describe("closing a margin with ink in it", () => {
  it("deletes what lies wholly in the margin, keeps what reaches onto the page, and undo brings both back", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([{ page, margin: { left: 300, right: 400, top: 0, bottom: 0 } }]).apply(doc);
    // In the left margin, in the right margin, and an arrow from the right margin onto the slide.
    page.strokes.push({
      id: "l",
      color: "#000",
      size: 4,
      tool: "pen",
      pts: [50, 100, 0.5, 200, 120, 0.5],
    });
    page.strokes.push({
      id: "r",
      color: "#000",
      size: 4,
      tool: "pen",
      pts: [1400, 100, 0.5, 1600, 90, 0.5],
    });
    page.strokes.push({
      id: "a",
      color: "#000",
      size: 4,
      tool: "pen",
      pts: [1500, 300, 0.5, 1200, 310, 0.5],
    });
    page.textBoxes.push({ id: "t2", x: 1350, y: 500, w: 200, h: 40, text: "Note" } as never);
    expect(contentCutBy(page, { left: 0, right: 0, top: 0, bottom: 0 })).toBe(3);
    const history = new History();
    history.push(
      doc,
      new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }], true),
    );
    expect(marginOf(page)).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
    expect(page.geometry.width).toBe(1000);
    expect(page.strokes.map((s) => s.id)).toEqual(["s1", "a"]);
    expect(page.textBoxes.map((t) => t.id)).toEqual(["t1"]);
    // What stayed moved left with the slide: the arrow now runs off its right edge.
    expect(page.strokes[1].pts[0]).toBe(1200);
    history.undo(doc);
    expect(marginOf(page)).toEqual({ left: 300, right: 400, top: 0, bottom: 0 });
    expect(page.strokes.map((s) => s.id)).toEqual(["s1", "l", "r", "a"]);
    expect(page.strokes[1].pts[0]).toBe(50);
    expect(page.textBoxes.map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  it("keeps the margin as wide as its ink unless told to delete", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 400, top: 0, bottom: 0 } }]).apply(doc);
    page.strokes.push({
      id: "r",
      color: "#000",
      size: 4,
      tool: "pen",
      pts: [1100, 100, 0.5, 1200, 90, 0.5],
    });
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }]).apply(doc);
    expect(marginOf(page).right).toBe(202);
    expect(page.strokes.map((s) => s.id)).toContain("r");
  });
});

describe("a page without its margins, for an export", () => {
  it("is a copy as the page was before its margins, and the page keeps them", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([
      { page, margin: { left: 200, right: 0, top: 0, bottom: 0 }, paper: "lined" },
    ]).apply(doc);
    expect(hasMargin(page)).toBe(true);
    expect(marginHasContent(page)).toBe(false);
    page.strokes.push({ id: "m", color: "#000", size: 4, tool: "pen", pts: [50, 100, 0.5] });
    expect(marginHasContent(page)).toBe(true);
    const plain = withoutMargins(page);
    expect(plain).not.toBe(page);
    expect(plain.geometry.width).toBe(1000);
    expect(plain.backdrop.frame).toBeUndefined();
    expect(plain.backdrop.marginPaper).toBeUndefined();
    expect(plain.strokes.map((s) => s.id)).toEqual(["s1"]);
    expect(plain.strokes[0].pts[0]).toBe(100);
    // The notebook's own page is untouched.
    expect(page.geometry.width).toBe(1200);
    expect(page.strokes.map((s) => s.id)).toEqual(["s1", "m"]);
    expect(page.strokes[0].pts[0]).toBe(300);
  });

  it("is the page itself when it has no margin", () => {
    const { page } = pdfDoc();
    expect(withoutMargins(page)).toBe(page);
  });
});

describe("margin paper", () => {
  it("keeps the paper with the margin, draws it in each margin, and drops it with the margin", () => {
    const { doc, page } = pdfDoc();
    const history = new History();
    history.push(
      doc,
      new SetPageMargin([
        { page, margin: { left: 200, right: 300, top: 0, bottom: 0 }, paper: "grid" },
      ]),
    );
    expect(marginPaperOf(page)).toBe("grid");
    expect(marginBackdrop(page)).toEqual({ kind: "squared" });
    expect(marginStrips(page)).toEqual([
      { x: 0, y: 0, width: 200, height: 1400 },
      { x: 1200, y: 0, width: 300, height: 1400 },
    ]);
    // Absent paper keeps the one there; a new width keeps the grid.
    new SetPageMargin([{ page, margin: { left: 0, right: 300, top: 0, bottom: 0 } }]).apply(doc);
    expect(marginPaperOf(page)).toBe("grid");
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }]).apply(doc);
    expect(page.backdrop.marginPaper).toBeUndefined();
    expect(marginBackdrop(page)).toBeNull();
  });

  it("changes the paper alone as a step, and plain stores nothing", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([
      { page, margin: { left: 0, right: 300, top: 0, bottom: 0 }, paper: "lined" },
    ]).apply(doc);
    const plain = new SetPageMargin([
      { page, margin: { left: 0, right: 300, top: 0, bottom: 0 }, paper: "plain" },
    ]);
    plain.apply(doc);
    expect(plain.changedAny).toBe(true);
    expect(page.backdrop.marginPaper).toBeUndefined();
    plain.invert(doc);
    expect(page.backdrop.marginPaper).toBe("lined");
  });

  it("takes a paper page's colour into its margin", () => {
    const doc = emptyDocument();
    const page = doc.pages[0];
    page.backdrop = { kind: "ruled-wide", paperColor: "#fdf3d8" };
    new SetPageMargin([
      { page, margin: { left: 0, right: 100, top: 0, bottom: 0 }, paper: "dotted" },
    ]).apply(doc);
    expect(marginBackdrop(page)).toEqual({ kind: "dotted", paperColor: "#fdf3d8" });
  });

  it("round-trips, and is dropped without a frame or when unknown", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([
      { page, margin: { left: 0, right: 300, top: 0, bottom: 0 }, paper: "lined" },
    ]).apply(doc);
    expect(decodeDocument(encodeDocument(doc)).pages[0].backdrop.marginPaper).toBe("lined");
    page.backdrop = { ...page.backdrop, marginPaper: "wavy" as never };
    expect(decodeDocument(encodeDocument(doc)).pages[0].backdrop.marginPaper).toBeUndefined();
    page.backdrop = { kind: "pdf", path: "Slides.pdf", page: 0, marginPaper: "grid" };
    expect(decodeDocument(encodeDocument(doc)).pages[0].backdrop.marginPaper).toBeUndefined();
  });

  it("keeps a margin pitch exactly, only with a margin paper, and lets null follow again", () => {
    const { doc, page } = pdfDoc();
    const set = new SetPageMargin([
      {
        page,
        margin: { left: 0, right: 300, top: 0, bottom: 0 },
        paper: "lined",
        spacing: 34.1333,
      },
    ]);
    set.apply(doc);
    expect(page.backdrop.marginSpacing).toBe(34.13);
    expect(marginSpacingOf(page)).toBe(34.13);
    expect(marginBackdrop(page)).toEqual({ kind: "ruled-wide", spacing: 34.13 });
    // Saved and read back to the hundredth: the field reopens on what was typed.
    expect(decodeDocument(encodeDocument(doc)).pages[0].backdrop.marginSpacing).toBe(34.13);
    // Absent keeps it; a new width or paper does too.
    new SetPageMargin([
      { page, margin: { left: 0, right: 400, top: 0, bottom: 0 }, paper: "grid" },
    ]).apply(doc);
    expect(page.backdrop.marginSpacing).toBe(34.13);
    // Plain paper and no margin keep no pitch.
    new SetPageMargin([
      { page, margin: { left: 0, right: 400, top: 0, bottom: 0 }, paper: "plain" },
    ]).apply(doc);
    expect(page.backdrop.marginSpacing).toBeUndefined();
    new SetPageMargin([
      { page, margin: { left: 0, right: 400, top: 0, bottom: 0 }, paper: "dotted", spacing: 30 },
    ]).apply(doc);
    const follow = new SetPageMargin([
      { page, margin: { left: 0, right: 400, top: 0, bottom: 0 }, spacing: null },
    ]);
    follow.apply(doc);
    expect(follow.changedAny).toBe(true);
    expect(page.backdrop.marginSpacing).toBeUndefined();
    follow.invert(doc);
    expect(page.backdrop.marginSpacing).toBe(30);
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 0 } }]).apply(doc);
    expect(page.backdrop.marginSpacing).toBeUndefined();
  });

  it("drops a nonsense or orphaned pitch on load", () => {
    const { doc, page } = pdfDoc();
    const frame = { x: 0, y: 0, width: 1000, height: 1400 };
    for (const bad of [-4, 0, "40", Number.NaN]) {
      page.backdrop = {
        kind: "pdf",
        path: "Slides.pdf",
        page: 0,
        frame,
        marginPaper: "lined",
        marginSpacing: bad as never,
      };
      const back = decodeDocument(encodeDocument(doc)).pages[0].backdrop;
      expect(back.marginPaper).toBe("lined");
      expect(back.marginSpacing).toBeUndefined();
    }
    page.backdrop = { kind: "pdf", path: "Slides.pdf", page: 0, frame, marginSpacing: 30 };
    expect(decodeDocument(encodeDocument(doc)).pages[0].backdrop.marginSpacing).toBeUndefined();
    expect(withoutFrame({ kind: "ruled-wide", marginSpacing: 30 })).toEqual({ kind: "ruled-wide" });
  });

  it("is not carried to a new page", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([
      { page, margin: { left: 0, right: 300, top: 0, bottom: 0 }, paper: "grid" },
    ]).apply(doc);
    expect(withoutFrame(page.backdrop)).toEqual({ kind: "pdf", path: "Slides.pdf", page: 0 });
  });
});

describe("margin helpers", () => {
  it("names the sides and the share of a margin", () => {
    const { doc, page } = pdfDoc();
    expect(marginSideOf(marginOf(page))).toBe("none");
    new SetPageMargin([{ page, margin: marginFor(page, "both", 25) }]).apply(doc);
    expect(marginSideOf(marginOf(page))).toBe("both");
    expect(marginPercentOf(page)).toBe(25);
    // The share is of the frame, not of the wider page.
    expect(marginFor(page, "left", 50)).toEqual({ left: 500, right: 0, top: 0, bottom: 0 });
  });

  it("gives a new page the page's first size and an unframed backdrop", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 300, top: 0, bottom: 0 } }]).apply(doc);
    expect(unmarginedGeometry(page)).toEqual({ width: 1000, height: 1400 });
    expect(withoutFrame(page.backdrop).frame).toBeUndefined();
  });
});

describe("a margin on disk", () => {
  it("round-trips, labelled so older builds open it read-only", () => {
    const { doc, page } = pdfDoc();
    new SetPageMargin([{ page, margin: { left: 300, right: 0, top: 0, bottom: 0 } }]).apply(doc);
    const text = encodeDocument(doc);
    expect(text.startsWith("v2+side-space:")).toBe(true);
    const read = decodeDocument(text).pages[0];
    expect(read.backdrop.frame).toEqual({ x: 300, y: 0, width: 1000, height: 1400 });
    expect(read.geometry.width).toBe(1300);
  });

  it("drops a frame that is not usable when reading", () => {
    const { doc, page } = pdfDoc();
    page.backdrop = {
      kind: "pdf",
      path: "Slides.pdf",
      page: 0,
      frame: { x: 0, y: 0, width: -5, height: 10 },
    };
    expect(decodeDocument(encodeDocument(doc)).pages[0].backdrop.frame).toBeUndefined();
  });
});

describe("a PDF fitted into its frame", () => {
  const source = { width: 500, height: 700 };

  it("is drawn at the frame, not centred on the wider page", () => {
    const geometry = { width: 2000, height: 1400 };
    const frame = { x: 1000, y: 0, width: 1000, height: 1400 };
    const plan = planPdfRaster(source, 1, { geometry, frame });
    expect(plan.sourceScale).toBeCloseTo(2);
    expect(plan.transform[4]).toBeCloseTo(1000);
    expect(plan.transform[5]).toBeCloseTo(0);
    const centred = planPdfRaster(source, 1, { geometry });
    expect(centred.transform[4]).toBeCloseTo(500);
  });

  it("puts its text where it is drawn", () => {
    const m = pdfToPage([1, 0, 0, 1, 0, 0], source, { x: 1000, y: 0, width: 1000, height: 1400 });
    expect(m[4]).toBeCloseTo(1000);
    expect(m[0]).toBeCloseTo(2);
  });

  it("is the whole page when there is no frame", () => {
    expect(
      pdfFrameOf({ kind: "pdf", path: "a.pdf", page: 0 }, { width: 800, height: 600 }),
    ).toEqual({ x: 0, y: 0, width: 800, height: 600 });
  });
});

/** A 16:9 slide deck, 1280 x 720 page px a slide (discussion #383). */
function slideDoc(pages = 1): { doc: InkDocument; page: Page } {
  const made = pdfDoc(pages);
  for (const page of made.doc.pages) page.geometry = { width: 1280, height: 720 };
  return made;
}

describe("room below a slide (discussion #383)", () => {
  it("grows the page downward and keeps the slide and its ink where they were", () => {
    const { doc, page } = slideDoc();
    const history = new History();
    history.push(doc, new SetPageMargin([{ page, margin: marginFor(page, "below", 85) }]));
    expect(page.geometry).toEqual({ width: 1280, height: 720 + 1088 });
    expect(page.backdrop.frame).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
    expect(page.strokes[0].pts.slice(0, 2)).toEqual([100, 200]);
    expect(page.textBoxes[0].y).toBe(60);
    expect(marginOf(page)).toEqual({ left: 0, right: 0, top: 0, bottom: 1088 });
    expect(marginSideOf(marginOf(page))).toBe("below");
    expect(marginPercentOf(page)).toBe(85);
    expect(hasMargin(page)).toBe(true);
    history.undo(doc);
    expect(page.geometry).toEqual({ width: 1280, height: 720 });
    expect(page.backdrop.frame).toBeUndefined();
  });

  it("closes again to the slide alone", () => {
    const { doc, page } = slideDoc();
    new SetPageMargin([{ page, margin: marginFor(page, "below", 50) }]).apply(doc);
    new SetPageMargin([{ page, margin: NO_MARGIN }]).apply(doc);
    expect(page.geometry).toEqual({ width: 1280, height: 720 });
    expect(page.backdrop.frame).toBeUndefined();
  });

  it("paints its paper in a strip below the slide, between any side margins", () => {
    const { doc, page } = slideDoc();
    new SetPageMargin([
      { page, margin: { left: 0, right: 0, top: 0, bottom: 640 }, paper: "lined" },
    ]).apply(doc);
    expect(marginStrips(page)).toEqual([{ x: 0, y: 720, width: 1280, height: 640 }]);
    expect(marginBackdrop(page)?.kind).toBe("ruled-wide");
    new SetPageMargin([{ page, margin: { left: 0, right: 200, top: 0, bottom: 640 } }]).apply(doc);
    expect(marginStrips(page)).toEqual([
      { x: 1280, y: 0, width: 200, height: 1360 },
      { x: 0, y: 720, width: 1280, height: 640 },
    ]);
  });

  it("is never made shorter than the notes written in it", () => {
    const { doc, page } = slideDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 640 } }]).apply(doc);
    page.strokes.push({ id: "n1", color: "#000", size: 4, tool: "pen", pts: [300, 1000, 0.5] });
    expect(marginFloor(page)).toEqual({ left: 0, right: 0, top: 0, bottom: 1000 + 2 - 720 });
    expect(marginHasContent(page)).toBe(true);
    new SetPageMargin([{ page, margin: NO_MARGIN }]).apply(doc);
    expect(marginOf(page).bottom).toBe(282);
    expect(page.strokes).toHaveLength(2);
  });

  it("deletes only what lies wholly below the slide when told to, and undo brings it back", () => {
    const { doc, page } = slideDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 640 } }]).apply(doc);
    page.strokes.push({ id: "below", color: "#000", size: 4, tool: "pen", pts: [300, 1000, 0.5] });
    page.strokes.push({
      id: "across",
      color: "#000",
      size: 4,
      tool: "pen",
      pts: [300, 600, 0.5, 300, 900, 0.5],
    });
    expect(contentCutBy(page, NO_MARGIN)).toBe(1);
    const history = new History();
    history.push(doc, new SetPageMargin([{ page, margin: NO_MARGIN }], true));
    expect(page.strokes.map((s) => s.id)).toEqual(["s1", "across"]);
    expect(page.geometry.height).toBe(720);
    history.undo(doc);
    expect(page.strokes.map((s) => s.id)).toEqual(["s1", "below", "across"]);
    expect(page.geometry.height).toBe(1360);
  });

  it("is left out of an export without margins, and a new page takes the slide's size", () => {
    const { doc, page } = slideDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 640 } }]).apply(doc);
    expect(withoutMargins(page).geometry).toEqual({ width: 1280, height: 720 });
    expect(page.geometry.height).toBe(1360);
    expect(unmarginedGeometry(page)).toEqual({ width: 1280, height: 720 });
  });

  it("reaches every slide of a deck in one step", () => {
    const { doc } = slideDoc(3);
    const history = new History();
    history.push(
      doc,
      new SetPageMargin(doc.pages.map((p) => ({ page: p, margin: marginFor(p, "below", 85) }))),
    );
    expect(doc.pages.map((p) => p.geometry.height)).toEqual([1808, 1808, 1808]);
    history.undo(doc);
    expect(doc.pages.map((p) => p.geometry.height)).toEqual([720, 720, 720]);
  });

  it("round-trips on disk", () => {
    const { doc, page } = slideDoc();
    new SetPageMargin([
      { page, margin: { left: 0, right: 0, top: 0, bottom: 640 }, paper: "dotted" },
    ]).apply(doc);
    const read = decodeDocument(encodeDocument(doc)).pages[0];
    expect(read.geometry).toEqual({ width: 1280, height: 1360 });
    expect(read.backdrop.frame).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
    expect(read.backdrop.marginPaper).toBe("dotted");
    expect(marginOf(read)).toEqual({ left: 0, right: 0, top: 0, bottom: 640 });
  });

  it("tells the Margin popover which sides the ink holds open, over every page in reach", () => {
    const { doc } = slideDoc(2);
    const [first, second] = doc.pages;
    new SetPageMargin([{ page: second, margin: { left: 0, right: 0, top: 0, bottom: 640 } }]).apply(
      doc,
    );
    second.strokes.push({ id: "n", color: "#000", size: 4, tool: "pen", pts: [300, 1000, 0.5] });
    expect(floorOfPages([first])).toEqual({
      left: false,
      right: false,
      bottom: false,
      percent: 0,
      belowPercent: 0,
      top: false,
      topPercent: 0,
    });
    // The room below has its own least share, so a side margin is not held to it.
    expect(floorOfPages([first, second])).toEqual({
      left: false,
      right: false,
      bottom: true,
      percent: 0,
      belowPercent: 23,
      top: false,
      topPercent: 0,
    });
  });

  it("counts no ink past the page's foot, as a joined page's can be", () => {
    const { doc, page } = slideDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 640 } }]).apply(doc);
    page.strokes.push({ id: "far", color: "#000", size: 4, tool: "pen", pts: [300, 1900, 0.5] });
    expect(marginFloor(page).bottom).toBe(640);
  });

  it("holds the room open for a text box whose wrapped lines reach into it", () => {
    const { doc, page } = slideDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 640 } }]).apply(doc);
    // No stored height: 100 characters of 20 px type wrap to about seven lines in 200 px.
    page.textBoxes.push({
      id: "long",
      x: 50,
      y: 700,
      w: 200,
      fontSize: 20,
      text: "x".repeat(100),
    } as never);
    expect(marginFloor(page).bottom).toBeGreaterThan(200);
  });

  it("measures a turned picture in radians", () => {
    const { doc, page } = slideDoc();
    new SetPageMargin([{ page, margin: { left: 0, right: 0, top: 0, bottom: 400 } }]).apply(doc);
    // 400 x 20, a quarter turn about its centre (600, 710): 400 tall, so 190 below the slide.
    page.images.push({
      id: "i1",
      path: "a.png",
      x: 400,
      y: 700,
      w: 400,
      h: 20,
      rotation: Math.PI / 2,
    });
    expect(marginFloor(page).bottom).toBe(190);
  });
});

describe("the share below that makes a page A4-shaped", () => {
  it("is 85 % under a 16:9 slide and 66 % under a 4:3 one", () => {
    expect(a4BelowPercent(1280, 720)).toBe(85);
    expect(a4BelowPercent(1024, 768)).toBe(66);
  });

  it("sizes the room for notes chosen at import", () => {
    expect(notesRoomMargin(1280, 720, "below")).toEqual({
      left: 0,
      right: 0,
      top: 0,
      bottom: 1088,
    });
    // An A4 page is already that tall: the default share.
    expect(notesRoomMargin(1000, 1414, "below")).toEqual({
      left: 0,
      right: 0,
      top: 0,
      bottom: 330,
    });
    expect(notesRoomMargin(1000, 1414, "beside")).toEqual({
      left: 0,
      right: 1000,
      top: 0,
      bottom: 0,
    });
    expect(notesRoomMargin(1280, 720, "beside")).toEqual({
      left: 0,
      right: 422,
      top: 0,
      bottom: 0,
    });
    expect(notesRoomMargin(1280, 720, "none")).toEqual(NO_MARGIN);
    const plain = { kind: "pdf" as const, path: "a.pdf", page: 0 };
    expect(withNotesRoom({ width: 10, height: 10 }, plain, "none").backdrop).toBe(plain);
  });

  it("is none for a page already as tall as A4, or nonsense", () => {
    expect(a4BelowPercent(1000, 1414)).toBeNull();
    expect(a4BelowPercent(0, 720)).toBeNull();
  });
});
