import { describe, expect, it } from "vitest";
import { ArrangePages } from "../../src/model/arrange-command";
import { dragSheet, layoutFromMargins } from "../../src/model/arrange-layout";
import type { ArrangeLimits } from "../../src/model/arrange-snap";
import { emptyDocument, type InkDocument, type Page, type Stroke } from "../../src/model/document";
import { History } from "../../src/model/history";
import {
  arrangeMinSheet,
  slideScaleRange,
  type PageArrangement,
} from "../../src/model/page-arrange";

function stroke(id: string, pts: number[]): Stroke {
  return { id, color: "#000", size: 4, tool: "pen", pts };
}

/** A 1000 x 1414 sheet, the slide's frame at x 30, 940 wide and 529 tall, a PDF page. */
function sheetPage(): { doc: InkDocument; page: Page } {
  const doc = emptyDocument();
  const page = doc.pages[0];
  page.geometry = { width: 1000, height: 1414 };
  page.backdrop = {
    kind: "pdf",
    path: "Deck.pdf",
    page: 0,
    frame: { x: 30, y: 0, width: 940, height: 529 },
    marginPaper: "lined",
  };
  page.strokes = [];
  page.images = [];
  page.textBoxes = [];
  return { doc, page };
}

const xs = (s: Stroke): number[] => s.pts.filter((_, i) => i % 3 === 0);
const ys = (s: Stroke): number[] => s.pts.filter((_, i) => i % 3 === 1);

function expectOnSheet(page: Page, sheet: { width: number; height: number }): void {
  for (const s of page.strokes) {
    expect(Math.min(...xs(s))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs(s))).toBeLessThanOrEqual(sheet.width);
    expect(Math.min(...ys(s))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys(s))).toBeLessThanOrEqual(sheet.height);
  }
}

function run(page: Page, doc: InkDocument, arrangement: PageArrangement): void {
  new ArrangePages([{ page, arrangement, paper: "lined" }]).apply(doc);
}

describe("margin ink across the frame stays on the sheet", () => {
  it("a note below the slide, as wide as the sheet, keeps the sheet that wide", () => {
    const { doc, page } = sheetPage();
    page.strokes = [stroke("below", [5, 800, 0.5, 995, 800, 0.5])];
    expect(arrangeMinSheet(page).width).toBe(994);
    // The right pill dragged in to the frame: sheet 970 wide.
    run(page, doc, {
      sheet: { width: 970, height: 1414 },
      frameShare: 940 / 970,
      alignX: 1,
      alignY: 0,
    });
    expectOnSheet(page, page.geometry);
    expect(page.geometry.width).toBeGreaterThanOrEqual(994);
  });

  it("moving the frame 30 right does not push it off the page", () => {
    const { doc, page } = sheetPage();
    page.strokes = [stroke("below", [5, 800, 0.5, 995, 800, 0.5])];
    run(page, doc, {
      sheet: { width: 1000, height: 1414 },
      frameShare: 0.94,
      alignX: 1,
      alignY: 0,
    });
    expect(page.backdrop.frame?.x).toBe(60);
    expectOnSheet(page, page.geometry);
  });

  it("shrinking the frame to 500, centred, does not push it off the page", () => {
    const { doc, page } = sheetPage();
    page.strokes = [stroke("below", [5, 800, 0.5, 995, 800, 0.5])];
    run(page, doc, {
      sheet: { width: 1000, height: 1414 },
      frameShare: 0.5,
      alignX: 0.5,
      alignY: 0,
    });
    expect(page.backdrop.frame?.width).toBeCloseTo(500, 0);
    expectOnSheet(page, page.geometry);
  });

  it("a note beside the slide, as tall as the sheet, is kept whole the same way", () => {
    const { doc, page } = sheetPage();
    page.backdrop = { ...page.backdrop, frame: { x: 0, y: 30, width: 600, height: 1354 } } as never;
    page.strokes = [stroke("beside", [800, 5, 0.5, 800, 1409, 0.5])];
    expect(arrangeMinSheet(page).height).toBe(1408);
    run(page, doc, {
      sheet: { width: 1000, height: 1200 },
      frameShare: 0.5,
      alignX: 0,
      alignY: 0.5,
    });
    expectOnSheet(page, page.geometry);
    expect(page.geometry.height).toBeGreaterThanOrEqual(1408);
  });

  it("undo puts the note back", () => {
    const { doc, page } = sheetPage();
    page.strokes = [stroke("below", [5, 800, 0.5, 995, 800, 0.5])];
    const history = new History();
    history.push(
      doc,
      new ArrangePages([
        {
          page,
          arrangement: {
            sheet: { width: 1000, height: 1414 },
            frameShare: 0.5,
            alignX: 0.5,
            alignY: 0,
          },
          paper: "lined",
        },
      ]),
    );
    history.undo(doc);
    expect(page.strokes[0].pts).toEqual([5, 800, 0.5, 995, 800, 0.5]);
  });
});

describe("a corner drag's sheet shape", () => {
  const limits: ArrangeLimits = {
    floor: { left: 0, right: 0, top: 0, bottom: 0 },
    resizable: false,
    aspect: 1000 / 562,
    minShare: 0.25,
    scale: null,
    lines: null,
  };

  it("never shows a shape guide on a sheet that is not that shape", () => {
    const start = layoutFromMargins(
      { width: 1000, height: 562 },
      { left: 0, right: 0, top: 0, bottom: 438 },
    );
    expect(start.sheet).toEqual({ width: 1000, height: 1000 });
    const { layout, guides } = dragSheet(
      start,
      ["right", "bottom"],
      { x: 1100, y: 1424 },
      limits,
      8,
    );
    const ratio = layout.sheet.width / layout.sheet.height;
    for (const guide of Object.values(guides)) {
      if (guide?.kind === "shape") {
        expect([0.7071, 1.4142, 0.7727, 1.2941].some((r) => Math.abs(ratio - r) < 0.003)).toBe(
          true,
        );
      }
    }
    // Near enough to A4 that it pulls: the sheet is exactly A4-shaped when it says so.
    const near = dragSheet(start, ["right", "bottom"], { x: 1100, y: 1555 }, limits, 8);
    expect(near.guides.bottom?.kind).toBe("shape");
    expect(near.layout.sheet.width / near.layout.sheet.height).toBeCloseTo(1024 / 1448, 3);
  });
});

describe("the slide's smallest scale", () => {
  it("keeps a text box on the slide at the loader's floors", () => {
    const { page } = sheetPage();
    page.textBoxes = [
      { id: "t", x: 100, y: 100, w: 160, h: 40, text: "Small", fontSize: 24 } as never,
    ];
    const range = slideScaleRange(page);
    expect(range).not.toBeNull();
    expect(range!.min).toBeGreaterThanOrEqual(80 / 160 - 1e-9);
    expect(range!.min).toBeGreaterThanOrEqual(24 / 40 - 1e-9);
  });
});
