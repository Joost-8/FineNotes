/**
 * Rotate page (FineNotes#387): the turn's geometry, and the undoable quarter
 * turn of a page with everything on it.
 */

import { describe, expect, it } from "vitest";
import { type InkDocument, type Page, blankPage, emptyDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import {
  TurnPage,
  composeMatrix,
  mapPoint,
  pageTurnRefusal,
  turnBounds,
  turnMatrix,
  turnOf,
  turnedSize,
  unturnBounds,
  unturnedBackdrop,
} from "../../src/model/page-turn";
import { buildInkFile, parseInkFile } from "../../src/model/serialize";
import { writingLines } from "../../src/canvas/backdrop";

const W = 600;
const H = 800;

/** A lecture slide 600 x 800 with something of every kind on it. */
function slide(): InkDocument {
  const doc = emptyDocument();
  const page = blankPage("p1", { width: W, height: H });
  page.backdrop = { kind: "pdf", path: "Lectures/Week 1.pdf", page: 2 };
  page.strokes.push({
    id: "s1",
    color: "#1a1a1a",
    size: 3,
    tool: "pen",
    pts: [100, 50, 0.5, 120, 60, 0.5],
  });
  page.images.push({ id: "i1", path: "fig.png", x: 10, y: 20, w: 100, h: 50 });
  page.textBoxes.push({
    id: "t1",
    x: 40,
    y: 30,
    w: 200,
    h: 40,
    text: "Note",
    fontSize: 16,
  } as never);
  page.comments = [{ id: "c1", x: 500, y: 700, text: "?", author: "you", created: 0 }];
  page.sections = [{ id: "h1", x: 0, y: 400, title: "Part 2" }];
  page.regions = [{ id: "r1", name: "box", x: 50, y: 60, w: 30, h: 20 }];
  doc.pages = [page];
  return doc;
}

describe("turn geometry", () => {
  it("turns a source's corners a quarter turn clockwise into the turned area", () => {
    const m = turnMatrix(1, W, H);
    // The source's top left goes to the turned area's top right, and so on round.
    expect(mapPoint(m, 0, 0)).toEqual({ x: H, y: 0 });
    expect(mapPoint(m, W, 0)).toEqual({ x: H, y: W });
    expect(mapPoint(m, W, H)).toEqual({ x: 0, y: W });
    expect(mapPoint(m, 0, H)).toEqual({ x: 0, y: 0 });
  });

  it("turns by two and three quarters the same way", () => {
    expect(mapPoint(turnMatrix(2, W, H), 0, 0)).toEqual({ x: W, y: H });
    expect(mapPoint(turnMatrix(3, W, H), 0, 0)).toEqual({ x: 0, y: W });
    // Four quarter turns are none.
    const four = composeMatrix(
      turnMatrix(1, H, W),
      composeMatrix(turnMatrix(1, W, H), composeMatrix(turnMatrix(1, H, W), turnMatrix(1, W, H))),
    );
    expect(mapPoint(four, 123, 45)).toEqual({ x: 123, y: 45 });
  });

  it("takes a region back to the source's px and out again", () => {
    const region = { minX: 10, minY: 20, maxX: 300, maxY: 100 };
    for (const turn of [0, 1, 2, 3]) {
      const turned = turnedSize({ width: W, height: H }, turn);
      const source = unturnBounds(region, turn, W, H);
      expect(source.maxX).toBeLessThanOrEqual(W);
      expect(source.maxY).toBeLessThanOrEqual(H);
      expect(turnBounds(source, turn, W, H)).toEqual(region);
      expect(turned.width * turned.height).toBe(W * H);
    }
  });

  it("gives a turned page's backdrop as its source lies", () => {
    const at = unturnedBackdrop(
      { kind: "pdf", path: "a.pdf", page: 0, turn: 1 },
      { width: H, height: W },
    );
    expect(at).toEqual({
      backdrop: { kind: "pdf", path: "a.pdf", page: 0 },
      geometry: { width: W, height: H },
      turn: 1,
    });
    expect(turnOf({ kind: "blank", turn: 7 as never })).toBe(0);
  });
});

describe("TurnPage", () => {
  it("swaps the page's sides and records the backdrop's turn", () => {
    const doc = slide();
    new TurnPage("p1").apply(doc);
    const page = doc.pages[0];
    expect(page.geometry).toEqual({ width: H, height: W });
    expect(page.backdrop).toEqual({ kind: "pdf", path: "Lectures/Week 1.pdf", page: 2, turn: 1 });
  });

  it("turns everything on the page with it: (x, y) goes to (old height - y, x)", () => {
    const doc = slide();
    new TurnPage("p1").apply(doc);
    const page = doc.pages[0];
    expect(page.strokes[0].pts).toEqual([H - 50, 100, 0.5, H - 60, 120, 0.5]);
    // A picture's middle (60, 45) goes to (755, 60); it turns a quarter.
    const image = page.images[0];
    expect(image.x + image.w / 2).toBeCloseTo(H - 45);
    expect(image.y + image.h / 2).toBeCloseTo(60);
    expect(image.rotation).toBeCloseTo(Math.PI / 2);
    // A text box turns rigidly: its top left corner goes where the page takes it.
    const box = page.textBoxes[0];
    expect(box.rotation).toBeCloseTo(Math.PI / 2);
    expect(box.x).toBeCloseTo(H - 30);
    expect(box.y).toBeCloseTo(40);
    expect(page.comments?.[0]).toMatchObject({ x: H - 700, y: 500 });
    expect(page.sections?.[0]).toMatchObject({ x: H - 400, y: 0 });
    expect(page.regions?.[0]).toMatchObject({ x: H - 60 - 20, y: 50, w: 20, h: 30 });
  });

  it("turns an arrow's sides with the shapes it joins", () => {
    const doc = slide();
    doc.pages[0].connectors = [
      {
        id: "cn1",
        from: { stroke: "s1", side: "top" },
        to: { stroke: "s1", side: "left" },
        color: "#000",
        size: 2,
      },
    ];
    new TurnPage("p1").apply(doc);
    expect(doc.pages[0].connectors?.[0]).toMatchObject({
      from: { side: "right" },
      to: { side: "top" },
    });
  });

  it("comes back to where it began after four turns, with no turn stored", () => {
    const doc = slide();
    const before = structuredClone(doc.pages[0]);
    for (let i = 0; i < 4; i++) new TurnPage("p1").apply(doc);
    const page = doc.pages[0];
    expect(page.geometry).toEqual(before.geometry);
    expect(page.backdrop).toEqual(before.backdrop);
    page.strokes[0].pts.forEach((v, i) => expect(v).toBeCloseTo(before.strokes[0].pts[i]));
    expect(page.textBoxes[0].x).toBeCloseTo(before.textBoxes[0].x);
    expect(page.textBoxes[0].rotation).toBeUndefined();
    expect(page.images[0].rotation).toBeUndefined();
  });

  it("is one undo step that puts back exactly what was there, and redoes", () => {
    const doc = slide();
    const before = structuredClone(doc.pages[0]);
    const history = new History();
    history.push(doc, new TurnPage("p1"));
    const turned = structuredClone(doc.pages[0]);
    history.undo(doc);
    expect(doc.pages[0]).toEqual(before);
    history.redo(doc);
    expect(doc.pages[0]).toEqual(turned);
  });

  it("keeps the turn through a save and a reopen", () => {
    const doc = slide();
    new TurnPage("p1").apply(doc);
    const text = buildInkFile("", doc);
    expect(text).toContain("page-turn");
    const back = parseInkFile(text, 800).doc;
    expect(back?.pages[0].backdrop).toMatchObject({ turn: 1 });
    expect(back?.pages[0].geometry).toEqual({ width: H, height: W });
    // A notebook with no rotated page keeps the label older builds read.
    expect(buildInkFile("", slide())).not.toContain("page-turn");
  });

  it("turns a ruled page's paper too", () => {
    const doc = slide();
    doc.pages[0].backdrop = { kind: "ruled-wide" };
    new TurnPage("p1").apply(doc);
    expect(doc.pages[0].backdrop).toEqual({ kind: "ruled-wide", turn: 1 });
  });

  it("leaves the line tools no lines on turned paper, whose lines run down it", () => {
    const doc = slide();
    doc.pages[0].backdrop = { kind: "ruled-wide" };
    expect(writingLines(doc.pages[0].backdrop, doc.pages[0].geometry).length).toBeGreaterThan(0);
    new TurnPage("p1").apply(doc);
    expect(writingLines(doc.pages[0].backdrop, doc.pages[0].geometry)).toEqual([]);
  });
});

describe("pageTurnRefusal", () => {
  const page = (): Page => slide().pages[0];

  it("lets an ordinary page turn", () => {
    expect(pageTurnRefusal(slide(), page())).toBeNull();
  });

  it("refuses boards, practice sets, joined pages and a page with a margin", () => {
    const board = slide();
    board.endless = true;
    expect(pageTurnRefusal(board, board.pages[0])).toMatch(/board/i);
    const practice = slide();
    practice.practice = {} as never;
    expect(pageTurnRefusal(practice, practice.pages[0])).toMatch(/practice/i);
    const joined = slide();
    joined.joined = true;
    expect(pageTurnRefusal(joined, joined.pages[0])).toMatch(/Join pages/);
    const margin = slide();
    margin.pages[0].backdrop = {
      kind: "pdf",
      path: "a.pdf",
      page: 0,
      frame: { x: 0, y: 0, width: 400, height: 800 },
    };
    expect(pageTurnRefusal(margin, margin.pages[0])).toMatch(/margin/i);
  });

  it("leaves a refused page as it was", () => {
    const doc = slide();
    doc.joined = true;
    const before = structuredClone(doc.pages[0]);
    new TurnPage("p1").apply(doc);
    expect(doc.pages[0]).toEqual(before);
  });
});
