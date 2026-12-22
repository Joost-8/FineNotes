import { describe, expect, it } from "vitest";
import { blankPage } from "../../src/model/document";
import {
  blockIsResizable,
  isCopyNamed,
  parseBlockTemplate,
  plainBlockGeometry,
  templateOnBlock,
} from "../../src/model/handwrite-paper";
import {
  INLINE_BOTTOM_PAD,
  INLINE_DEFAULT_HEIGHT,
  createInlineSketchPage,
  finishInlineSketchPage,
  lowestInlineContentY,
} from "../../src/model/inline-sketch";
import { paperBackdrop } from "../../src/model/paper-library";

const PLANNER = { path: "Templates/Papers/Planner.pdf", page: 1, width: 595, height: 842 };

/** A block with ink down to `y`. */
function block(y = 0) {
  const page = createInlineSketchPage("hw-00000001", { width: 1024 });
  if (y > 0) {
    page.strokes.push({ id: "s", tool: "pen", color: "#000", size: 0, pts: [5, y, 0.5] });
  }
  return page;
}

describe("a template on a Handwrite here block", () => {
  it("gives the block the note's width and the template's shape", () => {
    const { backdrop, geometry } = templateOnBlock(block(), PLANNER, "A/Paper Planner.pdf");
    expect(geometry).toEqual({ width: 1024, height: Math.round((1024 * 842) / 595) });
    expect(backdrop).toEqual({
      kind: "pdf",
      path: "A/Paper Planner.pdf",
      page: 1,
      template: true,
    });
  });

  it("keeps room for ink below a short template, which stays at the top", () => {
    const strip = { ...PLANNER, width: 1000, height: 200 };
    const { backdrop, geometry } = templateOnBlock(block(900), strip, "A/Paper Strip.pdf");
    expect(geometry.height).toBe(900 + INLINE_BOTTOM_PAD);
    expect(backdrop.frame).toEqual({ x: 0, y: 0, width: 1024, height: 205 });
  });

  it("fits a very tall template whole, unstretched, in the tallest block", () => {
    const tall = { ...PLANNER, width: 500, height: 2000 };
    const { backdrop, geometry } = templateOnBlock(block(), tall, "A/Paper Tall.pdf");
    expect(geometry).toEqual({ width: 1024, height: 1536 });
    expect(backdrop.frame).toEqual({ x: 320, y: 0, width: 384, height: 1536 });
  });

  it("holds its height: only a block on plain paper follows its ink", () => {
    const page = block();
    expect(blockIsResizable(page)).toBe(true);
    page.backdrop = paperBackdrop("A/Paper Planner.pdf", 0);
    expect(blockIsResizable(page)).toBe(false);
    expect(blockIsResizable(blankPage("p1"))).toBe(false);
  });

  it("goes back to a short block, never above its ink", () => {
    const empty = block();
    empty.geometry = { width: 1024, height: 1448 };
    expect(plainBlockGeometry(empty)).toEqual({ width: 1024, height: INLINE_DEFAULT_HEIGHT });
    const written = block(700);
    written.geometry = { width: 1024, height: 1448 };
    expect(plainBlockGeometry(written).height).toBe(700 + INLINE_BOTTOM_PAD);
    // Ink low on a template taller than a block may grow by itself stays in view, on Done too.
    const low = block(1520);
    low.geometry = { width: 1024, height: 1536 };
    low.strokes[0].pts.push(5, 20, 0.5);
    expect(plainBlockGeometry(low).height).toBeGreaterThanOrEqual(1520);
    finishInlineSketchPage(low, null);
    expect(low.geometry.height).toBeGreaterThanOrEqual(lowestInlineContentY(low));
  });

  it("adds no strip under a template whose ink is still on it", () => {
    const { backdrop, geometry } = templateOnBlock(block(1435), PLANNER, "A/Paper Planner.pdf");
    expect(geometry.height).toBe(1449);
    expect(backdrop.frame).toBeUndefined();
  });
});

describe("the template remembered for the next block", () => {
  it("is read back, and anything else is none", () => {
    expect(parseBlockTemplate(JSON.parse(JSON.stringify(PLANNER)))).toEqual(PLANNER);
    for (const bad of [
      null,
      "x",
      {},
      { ...PLANNER, path: " " },
      { ...PLANNER, page: -1 },
      { ...PLANNER, page: 0.5 },
      { ...PLANNER, width: 0 },
      { ...PLANNER, height: Number.NaN },
    ]) {
      expect(parseBlockTemplate(bad)).toBeNull();
    }
  });

  it("is known by the name and page of the notebook's copy", () => {
    const copy = (name: string, page = 1) => paperBackdrop(`A/${name}.pdf`, page);
    expect(isCopyNamed(copy("Paper Planner"), "Paper Planner", 1)).toBe(true);
    expect(isCopyNamed(copy("Paper Planner 2"), "Paper Planner", 1)).toBe(true);
    expect(isCopyNamed(copy("Paper Planner", 0), "Paper Planner", 1)).toBe(false);
    expect(isCopyNamed(copy("Paper Cornell"), "Paper Planner", 1)).toBe(false);
    expect(isCopyNamed({ kind: "blank" }, "Paper Planner", 1)).toBe(false);
    expect(isCopyNamed(copy("Paper Week 2"), "Paper Week 2", 1)).toBe(true);
  });
});
