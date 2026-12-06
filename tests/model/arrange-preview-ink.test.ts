import { describe, expect, it } from "vitest";
import { ArrangePages, marginInkOf, placeMarginInk } from "../../src/model/arrange-command";
import { PASS_PIXELS, passScale } from "../../src/model/arrange-layout";
import { emptyDocument, type Stroke } from "../../src/model/document";
import { arrangementFrom } from "../../src/model/page-arrange";

const stroke = (id: string, pts: number[]): Stroke => ({
  id,
  color: "#000",
  size: 4,
  tool: "pen",
  pts,
});

function deck() {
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
  page.strokes = [
    stroke("slide", [200, 200, 0.5, 400, 300, 0.5]),
    stroke("note", [100, 900, 0.5, 900, 900, 0.5]),
  ];
  page.images = [];
  page.textBoxes = [];
  return { doc, page };
}

describe("the preview's margin ink", () => {
  it("holds only what lies off the slide", () => {
    const { page } = deck();
    const ink = marginInkOf(page);
    expect(ink?.strokes.map((s) => s.id)).toEqual(["note"]);
    // The page itself is not touched.
    expect(page.strokes).toHaveLength(2);
  });

  it("is null where there is no note", () => {
    const { page } = deck();
    page.strokes = page.strokes.slice(0, 1);
    expect(marginInkOf(page)).toBeNull();
  });

  it("is placed where Done puts it", () => {
    const { doc, page } = deck();
    const ink = marginInkOf(page)!;
    const arrangement = arrangementFrom(
      { width: 1000, height: 1414 },
      { x: 60, y: 0, width: 500, height: 281 },
    );
    const preview = placeMarginInk(ink, arrangement);
    new ArrangePages([{ page, arrangement, paper: "lined" }]).apply(doc);
    const done = page.strokes.find((s) => s.id === "note")!;
    expect(preview.strokes[0].pts).toEqual(done.pts);
    expect(preview.geometry).toEqual(page.geometry);
    // Not drawn on any paper of its own: only the ink.
    expect(preview.backdrop.kind).toBe("blank");
  });
});

describe("the preview's pass", () => {
  it("is page scale up to the cap, then smaller", () => {
    expect(passScale({ width: 1024, height: 1448 })).toBe(1);
    const big = { width: 6000, height: 6000 };
    const scale = passScale(big);
    expect(scale).toBeLessThan(1);
    expect(big.width * scale * (big.height * scale)).toBeLessThanOrEqual(PASS_PIXELS + 1);
  });
});
