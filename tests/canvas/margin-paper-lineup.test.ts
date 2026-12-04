/**
 * A top margin, and a frame moved sideways, keep the margin paper's lines
 * level with the page's (`marginPaper(page, strip)`).
 */

import { describe, expect, it } from "vitest";
import { marginPaper } from "../../src/canvas/margin-paper";
import { emptyDocument, type Backdrop, type Page } from "../../src/model/document";
import { SetPageMargin, marginStrips } from "../../src/model/page-margin";

const mod = (n: number, m: number): number => Math.round((((n % m) + m) % m) * 100) / 100;

function framed(
  backdrop: Backdrop,
  paper: "lined" | "grid",
  margin: { left: number; right: number; top: number; bottom: number },
): Page {
  const doc = emptyDocument();
  const page = doc.pages[0];
  page.geometry = { width: 1000, height: 1400 };
  page.backdrop = backdrop;
  page.strokes = [];
  page.images = [];
  page.textBoxes = [];
  new SetPageMargin([{ page, margin, paper }]).apply(doc);
  return page;
}

describe("a top margin and a moved frame keep the lines level", () => {
  it("lined page, top margin not a multiple of the pitch: every strip's lines meet the page's", () => {
    const page = framed({ kind: "ruled-wide", spacing: 40 }, "lined", {
      left: 0,
      right: 0,
      top: 55,
      bottom: 70,
    });
    const frame = page.backdrop.frame;
    if (!frame) throw new Error("no frame");
    expect(frame.y).toBe(55);
    const strips = marginStrips(page);
    expect(strips).toHaveLength(2);
    for (const strip of strips) {
      const paper = marginPaper(page, strip);
      const first = strip.y + (paper?.margins?.top ?? 0);
      // The margin's lines lie at frame.y + n * pitch, in page px.
      expect(mod(first, 40)).toBe(mod(frame.y, 40));
    }
    // The room above starts its rules 15 px down, so they meet the page's at 55 + 40 n.
    expect(marginPaper(page, { x: 0, y: 0 })?.margins).toEqual({ top: 15 });
  });

  it("grid page with room left and above: rows and columns meet", () => {
    const page = framed({ kind: "squared", spacing: 40 }, "grid", {
      left: 130,
      right: 90,
      top: 55,
      bottom: 30,
    });
    const frame = page.backdrop.frame;
    if (!frame) throw new Error("no frame");
    for (const strip of marginStrips(page)) {
      const paper = marginPaper(page, strip);
      expect(mod(strip.x + (paper?.margins?.left ?? 0), 40)).toBe(mod(frame.x, 40));
      expect(mod(strip.y + (paper?.margins?.top ?? 0), 40)).toBe(mod(frame.y, 40));
    }
  });

  it("a PDF page keeps the margin paper's own lines", () => {
    const page = framed({ kind: "pdf", path: "Slides.pdf", page: 0 }, "lined", {
      left: 0,
      right: 0,
      top: 55,
      bottom: 0,
    });
    expect(marginPaper(page, { x: 0, y: 0 })?.margins).toBeUndefined();
  });
});
