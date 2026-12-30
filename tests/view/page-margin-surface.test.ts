/**
 * A margin on a notebook's surface: after the page widens, and after an
 * undo takes the margin back, the surface lays the pages out again
 * (`layoutStale`), so the page's box follows its size instead of keeping the
 * old one on screen (the page stayed wide after Undo on the iPad).
 */
import { PairRoom } from "../../src/canvas/page-pairs";
import { describe, expect, it, vi } from "vitest";
import { emptyDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import { SetPageMargin } from "../../src/model/page-margin";
import { layoutPages } from "../../src/canvas/page-layout";

vi.mock("obsidian", () => ({
  Notice: class {},
  Platform: {},
  setIcon: () => {},
}));

const { InkSurface } = await import("../../src/view/ink-surface");

function layoutStale(surface: object): boolean {
  const fn = (InkSurface.prototype as unknown as Record<string, () => boolean>)["layoutStale"];
  return fn.call(surface);
}

describe("A margin on the surface", () => {
  it("lays the page out again after a margin and after its undo", () => {
    const doc = emptyDocument();
    doc.pages[0].backdrop = { kind: "pdf", path: "Slides.pdf", page: 0 };
    const history = new History();
    const surface = Object.assign(Object.create(InkSurface.prototype) as object, {
      doc,
      history,
      board: false,
      direction: "vertical",
      joined: false,
      pairRoom: new PairRoom(),
      pageLayout: layoutPages(doc.pages),
    }) as Record<string, unknown>;
    const width = doc.pages[0].geometry.width;

    history.push(
      doc,
      new SetPageMargin([
        { page: doc.pages[0], margin: { left: width, right: 0, top: 0, bottom: 0 } },
      ]),
    );
    expect(doc.pages[0].geometry.width).toBe(width * 2);
    expect(layoutStale(surface)).toBe(true);
    surface.pageLayout = layoutPages(doc.pages);
    expect(layoutStale(surface)).toBe(false);

    history.undo(doc);
    expect(doc.pages[0].geometry.width).toBe(width);
    // The box is still the wide one: the surface must lay it out again.
    expect(layoutStale(surface)).toBe(true);
  });
});
