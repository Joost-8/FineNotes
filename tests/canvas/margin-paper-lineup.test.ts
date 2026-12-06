/**
 * The room's strips draw their lines on one grid (`marginGrid`,
 * `marginPhase`): level with the page's own lines on a paper page, from the
 * slide's corner on a PDF page, and meeting where two strips meet.
 */

import { describe, expect, it } from "vitest";
import { patternStart } from "../../src/canvas/backdrop";
import { marginGrid, marginPhase } from "../../src/canvas/margin-paper";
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

/** Where the painter draws a strip's lines along one axis, page px. */
function linesOf(start: number, length: number, spacing: number, offset: number): number[] {
  const out: number[] = [];
  for (let at = patternStart(spacing, offset); at < length; at += spacing) out.push(start + at);
  return out;
}

/** Every strip's lines on both axes fall on `origin + n·pitch`, and none is left out at a strip's start. */
function expectOnGrid(page: Page, origin: { x: number; y: number }, pitch: number): void {
  const strips = marginStrips(page);
  expect(strips.length).toBeGreaterThan(0);
  for (const strip of strips) {
    const phase = marginPhase(page, strip);
    if (!phase) throw new Error("no phase");
    const ys = linesOf(strip.y, strip.height, pitch, phase.y);
    const xs = linesOf(strip.x, strip.width, pitch, phase.x);
    for (const y of ys) expect(mod(y, pitch)).toBe(mod(origin.y, pitch));
    for (const x of xs) expect(mod(x, pitch)).toBe(mod(origin.x, pitch));
    // The first line is within one pitch of the strip's start: no line missing there.
    if (strip.height >= pitch) expect(ys[0] - strip.y).toBeLessThan(pitch);
    if (strip.width >= pitch) expect(xs[0] - strip.x).toBeLessThan(pitch);
  }
}

describe("the room's strips draw their lines on one grid", () => {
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
    expect(marginStrips(page)).toHaveLength(2);
    expect(marginGrid(page)?.origin.y).toBe(55);
    expectOnGrid(page, frame, 40);
  });

  it("grid page with room on every side: rows and columns meet", () => {
    const page = framed({ kind: "squared", spacing: 40 }, "grid", {
      left: 130,
      right: 90,
      top: 55,
      bottom: 30,
    });
    const frame = page.backdrop.frame;
    if (!frame) throw new Error("no frame");
    expectOnGrid(page, frame, 40);
  });

  it("on a PDF page the strips beside and below meet: all count from the slide's corner", () => {
    const page = framed({ kind: "pdf", path: "Slides.pdf", page: 0 }, "grid", {
      left: 131,
      right: 0,
      top: 0,
      bottom: 167,
    });
    const frame = page.backdrop.frame;
    const grid = marginGrid(page);
    if (!frame || !grid) throw new Error("no frame");
    expect(marginStrips(page).length).toBeGreaterThan(1);
    expect(grid.origin).toEqual({ x: frame.x, y: frame.y });
    expectOnGrid(page, frame, grid.spacing);
  });

  it("a strip that starts on a line draws that line: where two strips meet, the line is there", () => {
    const page = framed({ kind: "pdf", path: "Slides.pdf", page: 0 }, "grid", {
      left: 120,
      right: 0,
      top: 0,
      bottom: 200,
    });
    const frame = page.backdrop.frame;
    const grid = marginGrid(page);
    if (!frame || !grid) throw new Error("no frame");
    // The strip below the slide starts at the slide's left edge, which is on the grid.
    const below = marginStrips(page).find((s) => s.x === frame.x && s.y >= frame.y + frame.height);
    if (!below) throw new Error("no strip below");
    const phase = marginPhase(page, below);
    if (!phase) throw new Error("no phase");
    expect(linesOf(below.x, below.width, grid.spacing, phase.x)[0]).toBe(below.x);
  });
});
