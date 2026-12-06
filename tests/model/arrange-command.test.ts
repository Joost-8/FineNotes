import { describe, expect, it } from "vitest";
import { ArrangePages } from "../../src/model/arrange-command";
import {
  emptyDocument,
  type Backdrop,
  type InkDocument,
  type Page,
} from "../../src/model/document";
import { History } from "../../src/model/history";
import { arrangePage, defaultArrangement } from "../../src/model/page-arrange";
import { pdfToPage } from "../../src/canvas/pdf-text";
import {
  marginOf,
  unmarginedGeometry,
  withoutFrame,
  withoutMargins,
} from "../../src/model/page-margin";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";

const PDF: Backdrop = { kind: "pdf", path: "Deck.pdf", page: 0 };

/** A 1000 x 1400 PDF page with a slide's ink on it, and a margin of 100 right and 300 below. */
function deckPage(): { doc: InkDocument; page: Page } {
  const doc = emptyDocument();
  const page = doc.pages[0];
  page.geometry = { width: 1100, height: 1700 };
  page.backdrop = {
    ...PDF,
    frame: { x: 0, y: 0, width: 1000, height: 1400 },
    marginPaper: "lined",
  };
  page.strokes = [
    { id: "slide", color: "#000", size: 6, tool: "pen", pts: [200, 400, 0.5, 300, 500, 0.5] },
    { id: "note", color: "#000", size: 6, tool: "pen", pts: [1050, 300, 0.5] },
    { id: "below", color: "#000", size: 6, tool: "pen", pts: [400, 1500, 0.5] },
  ];
  page.images = [];
  page.textBoxes = [
    { id: "t1", x: 100, y: 100, w: 300, h: 60, text: "Title", fontSize: 40 } as never,
    { id: "t2", x: 100, y: 1450, w: 300, h: 60, text: "Mine", fontSize: 20 } as never,
  ];
  page.comments = [
    { id: "c1", x: 500, y: 500, text: "?", author: "you", created: 1 },
    { id: "c2", x: 1050, y: 900, text: "!", author: "you", created: 2 },
  ];
  page.regions = [{ id: "rg1", name: "r", x: 100, y: 100, w: 200, h: 100 }];
  return { doc, page };
}

const ARRANGEMENT = {
  sheet: { width: 800, height: 1200 },
  frameShare: 0.5,
  alignX: 0.25,
  alignY: 0,
};

describe("ArrangePages", () => {
  it("scales and moves what is on the slide with the frame, and keeps margin notes by their frame edge", () => {
    const { doc, page } = deckPage();
    const plan = arrangePage(page, ARRANGEMENT);
    const s = plan.scale;
    expect(s).toBeLessThan(1);
    new ArrangePages([{ page, arrangement: ARRANGEMENT, paper: "lined" }]).apply(doc);
    expect(page.geometry).toMatchObject({
      width: plan.geometry.width,
      height: plan.geometry.height,
    });
    expect(page.backdrop.frame).toEqual(plan.frame);
    expect(page.backdrop).toMatchObject({ sheet: true, marginPaper: "lined" });
    const f = plan.frame;
    // The slide's stroke: scaled about the frame's corner, then moved with it; its width scales too.
    const slide = page.strokes[0];
    expect(slide.pts[0]).toBeCloseTo(f.x + 200 * s, 6);
    expect(slide.pts[1]).toBeCloseTo(f.y + 400 * s, 6);
    expect(slide.size).toBeCloseTo(6 * s, 6);
    // A text box on the slide scales with its font (never under the loader's floor).
    expect(page.textBoxes[0].fontSize).toBeCloseTo(40 * s, 0);
    expect(page.textBoxes[0].fontSize).toBeGreaterThanOrEqual(12);
    // Beside the frame: keeps its distance from the frame's right edge, and its size.
    const note = page.strokes[1];
    expect(note.pts[0]).toBeCloseTo(f.x + f.width + 50, 6);
    expect(note.size).toBe(6);
    // Below the frame: keeps its distance from the frame's foot.
    expect(page.strokes[2].pts[1]).toBeCloseTo(f.y + f.height + 100, 6);
    // Comments and regions are placed by their point.
    expect(page.comments?.[0].x).toBeCloseTo(f.x + 500 * s, 6);
    expect(page.comments?.[1].x).toBeCloseTo(f.x + f.width + 50, 6);
    expect(page.regions?.[0].w).toBeCloseTo(200 * s, 6);
    // Nothing written in a margin is left outside the sheet.
    for (const stroke of page.strokes) {
      expect(stroke.pts[0]).toBeLessThanOrEqual(page.geometry.width);
      expect(stroke.pts[1]).toBeLessThanOrEqual(page.geometry.height);
    }
  });

  it("is one undo step for every page, restoring exactly", () => {
    const { doc, page } = deckPage();
    const other = structuredClone(page);
    other.id = "p2";
    doc.pages.push(other);
    const before = JSON.stringify(doc);
    const history = new History();
    history.push(
      doc,
      new ArrangePages([
        { page, arrangement: ARRANGEMENT, paper: "grid" },
        { page: other, arrangement: ARRANGEMENT, paper: "grid" },
      ]),
    );
    expect(JSON.stringify(doc)).not.toBe(before);
    expect(doc.pages[0].geometry).toEqual(doc.pages[1].geometry);
    history.undo(doc);
    expect(JSON.stringify(doc)).toBe(before);
    history.redo(doc);
    expect(doc.pages[0].backdrop.marginPaper).toBe("grid");
    history.undo(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("keeps a paper page's size and ink scale, moving it with the frame", () => {
    const doc = emptyDocument();
    const page = doc.pages[0];
    page.geometry = { width: 1000, height: 1400 };
    page.backdrop = { kind: "ruled-wide" };
    page.strokes = [{ id: "s", color: "#000", size: 4, tool: "pen", pts: [100, 100, 0.5] }];
    const command = new ArrangePages([
      {
        page,
        arrangement: { sheet: { width: 1300, height: 1400 }, frameShare: 1, alignX: 1, alignY: 0 },
        paper: "lined",
      },
    ]);
    command.apply(doc);
    expect(page.backdrop.frame).toEqual({ x: 300, y: 0, width: 1000, height: 1400 });
    expect(page.backdrop).not.toHaveProperty("sheet");
    expect(page.strokes[0].pts.slice(0, 2)).toEqual([400, 100]);
    expect(page.strokes[0].size).toBe(4);
    command.invert(doc);
    expect(page.strokes[0].pts.slice(0, 2)).toEqual([100, 100]);
    expect(page.backdrop).toEqual({ kind: "ruled-wide" });
  });

  it("never leaves a margin narrower than what is written in it", () => {
    const { doc, page } = deckPage();
    new ArrangePages([
      {
        page,
        arrangement: { sheet: { width: 300, height: 400 }, frameShare: 0.25, alignX: 0, alignY: 0 },
        paper: "plain",
      },
    ]).apply(doc);
    const m = marginOf(page);
    expect(m.right).toBeGreaterThanOrEqual(53);
    expect(page.geometry.width).toBeGreaterThanOrEqual(
      page.backdrop.frame!.x + page.backdrop.frame!.width + 53,
    );
  });

  it("does nothing, and is no step, where the arrangement is what the page has", () => {
    const { doc, page } = deckPage();
    const same = {
      sheet: { ...page.geometry },
      frameShare: 1000 / 1100,
      alignX: 0,
      alignY: 0,
    };
    const command = new ArrangePages([{ page, arrangement: same, paper: "lined" }]);
    command.apply(doc);
    expect(command.changedAny).toBe(false);
  });

  it("a frame that fills the sheet is no margin at all", () => {
    const { doc, page } = deckPage();
    page.strokes = [];
    page.textBoxes = [];
    page.comments = [];
    page.regions = [];
    new ArrangePages([
      {
        page,
        arrangement: { sheet: { width: 1000, height: 1400 }, frameShare: 1, alignX: 0, alignY: 0 },
        paper: "lined",
      },
    ]).apply(doc);
    expect(page.backdrop).toEqual(PDF);
    expect(page.geometry).toMatchObject({ width: 1000, height: 1400 });
  });
});

describe("a page after an arranged page", () => {
  it("takes the sheet's size when the frame was scaled, the frame's when it was not", () => {
    const { doc, page } = deckPage();
    // Only margins: the frame is the page's own size.
    expect(unmarginedGeometry(page)).toMatchObject({ width: 1000, height: 1400 });
    new ArrangePages([{ page, arrangement: ARRANGEMENT, paper: "lined" }]).apply(doc);
    expect(unmarginedGeometry(page)).toMatchObject(page.geometry);
    expect(unmarginedGeometry(page).width).toBe(800);
  });

  it("forgets the mark when the margins are closed, and exports without margins", () => {
    const { doc, page } = deckPage();
    new ArrangePages([{ page, arrangement: ARRANGEMENT, paper: "lined" }]).apply(doc);
    const bare = withoutMargins(page);
    expect(bare.backdrop).not.toHaveProperty("sheet");
    expect(bare.geometry.width).toBeCloseTo(page.backdrop.frame!.width, 6);
    expect(withoutFrame(page.backdrop)).not.toHaveProperty("sheet");
  });

  it("round-trips through the file, and an older reader's page without it is the same page", () => {
    const { doc, page } = deckPage();
    new ArrangePages([{ page, arrangement: ARRANGEMENT, paper: "lined" }]).apply(doc);
    const back = decodeDocument(encodeDocument(doc));
    expect(back.pages[0].backdrop).toMatchObject({ sheet: true, frame: page.backdrop.frame });
    // A stray mark without a frame is dropped, never trusted.
    const stray = structuredClone(back);
    delete (stray.pages[0].backdrop as { frame?: unknown }).frame;
    expect(decodeDocument(encodeDocument(stray)).pages[0].backdrop).not.toHaveProperty("sheet");
    // A page written before the mark existed has none.
    const old = deckPage();
    expect(decodeDocument(encodeDocument(old.doc)).pages[0].backdrop).not.toHaveProperty("sheet");
  });
});

describe("a scaled frame and the PDF's text", () => {
  // pdf.js `getViewport({ scale: 1 }).transform`: y flipped, 600 x 800 pt.
  const VIEWPORT: [number, number, number, number, number, number] = [1, 0, 0, -1, 0, 800];
  const SOURCE = { width: 600, height: 800 };

  it("maps a point of the PDF into the frame at any size, aspect kept", () => {
    for (const frame of [
      { x: 0, y: 0, width: 600, height: 800 },
      { x: 120, y: 40, width: 300, height: 400 },
      { x: 10, y: 5, width: 1200, height: 1600 },
    ]) {
      const m = pdfToPage(VIEWPORT, SOURCE, frame);
      const k = frame.width / SOURCE.width;
      // The PDF's top-left (0, 800 in user space) and bottom-right (600, 0).
      const apply = (x: number, y: number): [number, number] => [
        m[0] * x + m[2] * y + m[4],
        m[1] * x + m[3] * y + m[5],
      ];
      expect(apply(0, 800)[0]).toBeCloseTo(frame.x, 6);
      expect(apply(0, 800)[1]).toBeCloseTo(frame.y, 6);
      expect(apply(600, 0)[0]).toBeCloseTo(frame.x + frame.width, 6);
      expect(apply(600, 0)[1]).toBeCloseTo(frame.y + frame.height, 6);
      expect(apply(300, 400)[0]).toBeCloseTo(frame.x + 300 * k, 6);
    }
  });
});

describe("the default for a fresh import", () => {
  it("is the notebook's page size, the frame at 94 % of it", () => {
    const a = defaultArrangement({ width: 1448, height: 1024 });
    expect(a.sheet).toEqual({ width: 1448, height: 1024 });
    expect(a.frameShare).toBe(0.94);
  });
});
