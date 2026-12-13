import { describe, expect, it } from "vitest";
import {
  type ApiSurface,
  type PaperView,
  notebookState,
  onScreen,
  overlaps,
  pagesOnScreen,
  strokeOnScreen,
} from "../../src/api/screen";

const view: PaperView = {
  pane: { left: 100, top: 50, width: 800, height: 600 },
  scale: 2,
  offsetX: 10,
  scrollY: 1000,
};

describe("the paper on screen", () => {
  it("places a layout rect as the surface's toClient does", () => {
    expect(onScreen({ x: 20, y: 1100, width: 30, height: 40 }, view)).toEqual({
      left: 100 + 10 + 40,
      top: 50 + 100 * 2,
      width: 60,
      height: 80,
    });
  });

  it("keeps only the pages that show in the pane", () => {
    const boxes = [
      { x: 0, y: 0, width: 300, height: 400 }, // above: ends at 400 < 1000
      { x: 0, y: 900, width: 300, height: 400 }, // crosses the top edge
      { x: 0, y: 1400, width: 300, height: 400 }, // past the bottom: starts at 50 + 800
    ];
    const shown = pagesOnScreen(boxes, view);
    expect(shown).toHaveLength(1);
    expect(shown[0].top).toBe(50 - 200);
  });

  it("tells overlapping rects from ones that only touch", () => {
    const a = { left: 0, top: 0, width: 10, height: 10 };
    expect(overlaps(a, { left: 5, top: 5, width: 10, height: 10 })).toBe(true);
    expect(overlaps(a, { left: 10, top: 0, width: 10, height: 10 })).toBe(false);
  });

  it("widens a stroke by half its width on every side", () => {
    const rect = strokeOnScreen({ minX: 10, minY: 20, maxX: 30, maxY: 60 }, 0, 1000, 4, view);
    expect(rect).toEqual({
      left: 100 + 10 + 8 * 2,
      top: 50 + 18 * 2,
      width: 24 * 2,
      height: 44 * 2,
    });
  });
});

describe("a notebook as an extension sees it", () => {
  const surface: ApiSurface = {
    view,
    boxes: [{ x: 0, y: 900, width: 300, height: 400 }],
    board: false,
    pen: { tool: "pen", color: "#112233", size: 3 },
  };

  it("gives the pane, the pages shown, the zoom and the pen's width on screen", () => {
    const state = notebookState("n.md", false, surface);
    expect(state.path).toBe("n.md");
    expect(state.pane).toEqual(view.pane);
    expect(state.pages).toHaveLength(1);
    expect(state.zoom).toBe(2);
    expect(state.pen).toEqual({ tool: "pen", color: "#112233", width: 6 });
    expect(state.readOnly).toBe(false);
  });

  it("has no pen in a notebook that cannot be written in", () => {
    expect(notebookState("n.md", true, surface).pen).toBeNull();
  });

  it("takes a board's page to be the whole pane", () => {
    expect(notebookState("b.md", false, { ...surface, board: true, boxes: [] }).pages).toEqual([
      view.pane,
    ]);
  });
});
