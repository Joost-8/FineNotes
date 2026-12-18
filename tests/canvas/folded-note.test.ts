import { describe, expect, it } from "vitest";
import { moveShown, shownFrame, shownOf, tapOpensNote } from "../../src/canvas/folded-note";
import { boxInLasso, polygonOf, selectionBounds } from "../../src/canvas/lasso";
import type { ImageElement, Stroke, TextBoxElement } from "../../src/model/document";
import { FOLDED_SIDE, foldedFrame, newStickyNote } from "../../src/model/sticky-notes";

const PAGE = { width: 1024, height: 1448 };

function note(folded: boolean, extra: Partial<ImageElement> = {}): ImageElement {
  return {
    ...newStickyNote("n1", { x: 300, y: 400, w: 240, h: 240 }, "#fff59d"),
    sticky: folded ? { color: "#fff59d", folded: true } : { color: "#fff59d" },
    ...extra,
  };
}

/** A square loop round (`x`, `y`), reaching `r` each way. */
function loop(x: number, y: number, r: number) {
  const poly = polygonOf([x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r]);
  if (!poly) throw new Error("no loop");
  return poly;
}

const ink = (onSticky?: string): Stroke => ({
  id: `s-${onSticky ?? "page"}`,
  tool: "pen",
  color: "#000000",
  size: 2,
  pts: [500, 600, 0.5, 520, 620, 0.5],
  ...(onSticky ? { onSticky } : {}),
});

const text = (onSticky?: string): TextBoxElement => ({
  id: `t-${onSticky ?? "page"}`,
  x: 320,
  y: 450,
  w: 200,
  text: "Call",
  color: "#000000",
  fontSize: 16,
  ...(onSticky ? { onSticky } : {}),
});

describe("a folded sticky note in the lasso (#533)", () => {
  it("is taken by a loop round its icon, and not by one over the paper it hides", () => {
    const round = loop(320, 420, 40);
    const beside = loop(480, 580, 40);
    expect(boxInLasso(shownFrame(note(true)), round)).toBe(true);
    expect(boxInLasso(shownFrame(note(true)), beside)).toBe(false);
    // The bug: by its whole frame, the small loop round the icon missed it.
    expect(boxInLasso(note(true), round)).toBe(false);
  });

  it("is framed as its icon, without the ink and text folded away in it", () => {
    const sel = { strokes: [ink("n1")], images: [note(true)], textBoxes: [text("n1")] };
    const shown = shownOf(sel);
    expect(shown.strokes).toEqual([]);
    expect(shown.textBoxes).toEqual([]);
    expect(selectionBounds(shown.strokes, shown.images, [])).toEqual({
      minX: 300,
      minY: 400,
      maxX: 300 + FOLDED_SIDE,
      maxY: 400 + FOLDED_SIDE,
    });
  });

  it("leaves the page's own ink, and an open note, as they are", () => {
    const mixed = {
      strokes: [ink("n1"), ink()],
      images: [note(true)],
      textBoxes: [text("n1"), text()],
    };
    expect(shownOf(mixed).strokes.map((s) => s.id)).toEqual(["s-page"]);
    expect(shownOf(mixed).textBoxes.map((b) => b.id)).toEqual(["t-page"]);
    const open = { strokes: [ink("n1")], images: [note(false)], textBoxes: [text("n1")] };
    expect(shownOf(open)).toBe(open);
  });

  it("goes as far as its icon may: into the corner, where the open note stops short", () => {
    for (const rotation of [0, Math.PI / 2]) {
      const folded = note(true, { rotation });
      const icon = foldedFrame(moveShown(folded, folded, 5000, 5000, PAGE));
      expect(icon.x + icon.w / 2).toBeCloseTo(PAGE.width);
      expect(icon.y + icon.h / 2).toBeCloseTo(PAGE.height);
    }
    const open = moveShown(note(false), note(false), 5000, 5000, PAGE);
    expect(open.x + open.w / 2).toBe(PAGE.width);
    expect(moveShown(note(true), note(true), 10, -20, PAGE)).toMatchObject({ x: 310, y: 380 });
  });

  it("opens on a tap of its frame, not on a drag, a second finger or an open note", () => {
    expect(tapOpensNote({ image: note(true), lifted: false })).toBe(true);
    expect(tapOpensNote({ image: note(true), lifted: true })).toBe(false);
    expect(tapOpensNote({ image: note(true), lifted: false, crowded: true })).toBe(false);
    expect(tapOpensNote({ image: note(false), lifted: false })).toBe(false);
  });
});
