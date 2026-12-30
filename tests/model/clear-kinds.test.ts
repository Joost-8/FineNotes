/** `src/model/clear-kinds.ts`: the caret beside Clear page (discussion #612). */

import { describe, expect, it } from "vitest";
import {
  CLEAR_KINDS,
  type ClearKind,
  INK_CLEAR_KINDS,
  clearChoiceOf,
  clearKindOfStroke,
  clearKindsCommand,
  writingGone,
} from "../../src/model/clear-kinds";
import type { InkDocument, Page } from "../../src/model/document";
import { History } from "../../src/model/history";
import { ClearPage } from "../../src/model/page-commands";

const any = (): boolean => true;
const stroke = (id: string, more: object = {}): object => ({
  id,
  color: "#000000",
  size: 2,
  tool: "pen",
  pts: [0, 0, 0.5, 10, 10, 0.5],
  ...more,
});
const box = (id: string, more: object = {}): object => ({ id, x: 0, y: 0, w: 50, h: 50, ...more });

/** A page with one or more of everything, the kinds mixed in each list. */
function fullPage(): Page {
  return {
    id: "p1",
    kind: "ink",
    geometry: { width: 1024, height: 1448 },
    backdrop: { type: "blank" },
    strokes: [
      stroke("s1"),
      stroke("s2", { shape: "rect" }),
      stroke("s3", { tool: "highlighter" }),
      stroke("s4", { shape: "ellipse" }),
      stroke("s5", { onSticky: "i2" }),
      stroke("s6", { shape: "arrow" }),
      stroke("s7", { tool: "tape" }),
      stroke("s8"),
    ],
    images: [
      box("i1", { path: "a.png" }),
      box("i2", { path: "", sticky: { color: "#ffee88" } }),
      box("i3", { path: "b.png", locked: true }),
    ],
    textBoxes: [box("t1", { text: "page" }), box("t2", { text: "note", onSticky: "i2" })],
    tables: [box("g1")],
    graphs: [box("f1")],
    equations: [box("q1")],
    connectors: [
      {
        id: "cn1",
        from: { stroke: "s2", side: "right" },
        to: { stroke: "s4", side: "left" },
        color: "#000000",
        size: 2,
      },
    ],
  } as unknown as Page;
}

const docOf = (...pages: Page[]): InkDocument => ({ pages }) as unknown as InkDocument;
const ids = (list: ReadonlyArray<{ id: string }> | undefined): string[] =>
  (list ?? []).map((element) => element.id);
const everything = (page: Page): Record<string, string[]> => ({
  strokes: ids(page.strokes),
  images: ids(page.images),
  textBoxes: ids(page.textBoxes),
  tables: ids(page.tables),
  graphs: ids(page.graphs),
  equations: ids(page.equations),
  connectors: ids(page.connectors),
});

function clear(page: Page, ...kinds: ClearKind[]): { history: History; doc: InkDocument } {
  const doc = docOf(page);
  const history = new History();
  const command = clearKindsCommand(page, new Set(kinds), any);
  if (command) history.push(doc, command);
  return { history, doc };
}

describe("clearKindOfStroke", () => {
  it("sorts a highlighter by its tool whatever its shape, and tape on its own", () => {
    expect(clearKindOfStroke({ tool: "highlighter", shape: "line" })).toBe("highlighter");
    expect(clearKindOfStroke({ tool: "tape" })).toBe("tape");
    expect(clearKindOfStroke({ tool: "pen" })).toBe("handwriting");
    expect(clearKindOfStroke({ tool: "pen", shape: "arrow" })).toBe("arrows");
    expect(clearKindOfStroke({ tool: "pen", shape: "rect" })).toBe("shapes");
  });
});

describe("clearChoiceOf", () => {
  it("lists every kind on a full page, in order, and says something is locked", () => {
    expect(clearChoiceOf(fullPage(), any)).toEqual({
      pageId: "p1",
      kinds: [...CLEAR_KINDS],
      locked: true,
    });
  });

  it("lists only what is there: a locked picture is no kind to clear", () => {
    const page = fullPage();
    page.strokes = page.strokes.slice(0, 1);
    page.images = page.images.slice(2);
    page.textBoxes = [];
    delete page.tables;
    delete page.graphs;
    page.equations = [];
    expect(clearChoiceOf(page, any)).toEqual({
      pageId: "p1",
      kinds: ["handwriting"],
      locked: true,
    });
  });

  it("counts an arrow joining two shapes as an arrow, while both shapes are there", () => {
    const page = fullPage();
    page.strokes = page.strokes.filter((s) => s.id === "s2" || s.id === "s4");
    expect(clearChoiceOf(page, any).kinds).toContain("arrows");
    page.strokes = page.strokes.slice(0, 1);
    expect(clearChoiceOf(page, any).kinds).not.toContain("arrows");
  });

  it("leaves out what may not be touched: another layer, a mirror", () => {
    const may = (element: { layer?: string }): boolean => element.layer === "L2";
    const page = fullPage();
    page.textBoxes[0].layer = "L2";
    expect(clearChoiceOf(page, may)).toEqual({ pageId: "p1", kinds: ["textBoxes"], locked: false });
  });
});

describe("writingGone", () => {
  const list = (...more: object[]): Page["strokes"] =>
    more.map((m, i) => stroke(`s${i}`, m)) as unknown as Page["strokes"];
  const pen = {};
  const marker = { tool: "highlighter" };
  const mirror = { join: "p0/s9" };

  it("is so when the page's own handwriting went, though a mirror of the page above stays", () => {
    expect(writingGone(list(pen, mirror), list(mirror))).toBe(true);
    expect(writingGone(list(pen, marker), list(marker))).toBe(true);
  });

  it("is so when the last ink went, handwriting or not", () => {
    expect(writingGone(list(marker), list())).toBe(true);
  });

  it("is not so while handwriting is left, or when no ink was there", () => {
    expect(writingGone(list(pen, marker), list(pen))).toBe(false);
    expect(writingGone(list(marker, { shape: "rect" }), list(marker))).toBe(false);
    expect(writingGone(list(mirror), list(mirror))).toBe(false);
  });
});

describe("clearKindsCommand", () => {
  it("leaves a locked note with its text", () => {
    const page = fullPage();
    page.images[1].locked = true;
    clear(page, ...CLEAR_KINDS);
    expect(ids(page.images)).toEqual(["i2", "i3"]);
    expect(ids(page.textBoxes)).toEqual(["t2"]);
  });

  it.each(CLEAR_KINDS)("%s alone goes, everything else stays, and undo restores it", (kind) => {
    const page = fullPage();
    const before = structuredClone(page);
    const { history, doc } = clear(page, kind);
    expect(clearChoiceOf(page, any).kinds).not.toContain(kind);
    const gone: Record<ClearKind, Record<string, string[]>> = {
      handwriting: { strokes: ["s1", "s5", "s8"] },
      highlighter: { strokes: ["s3"] },
      shapes: { strokes: ["s2", "s4"] },
      arrows: { strokes: ["s6"], connectors: ["cn1"] },
      tape: { strokes: ["s7"] },
      images: { images: ["i1"] },
      // With the ink and the text on the note.
      stickyNotes: { images: ["i2"], strokes: ["s5"], textBoxes: ["t2"] },
      // Not the text on the note, which goes with its note.
      textBoxes: { textBoxes: ["t1"] },
      tables: { tables: ["g1"] },
      graphs: { graphs: ["f1"] },
      equations: { equations: ["q1"] },
    };
    const expected = everything(before);
    for (const [list, taken] of Object.entries(gone[kind])) {
      expected[list] = expected[list].filter((id) => !taken.includes(id));
    }
    expect(everything(page)).toEqual(expected);
    history.undo(doc);
    expect(page).toEqual(before);
    expect(history.canUndo()).toBe(false);
    history.redo(doc);
    expect(everything(page)).toEqual(expected);
  });

  it("takes every kind in one step, but never a locked picture", () => {
    const page = fullPage();
    const before = structuredClone(page);
    const { history, doc } = clear(page, ...CLEAR_KINDS);
    expect(Object.values(everything(page)).flat()).toEqual(["i3"]);
    history.undo(doc);
    expect(page).toEqual(before);
    expect(history.canUndo()).toBe(false);
  });

  it("with the kinds ticked at first, leaves the strokes and objects Clear page leaves", () => {
    const mine = fullPage();
    const theirs = fullPage();
    clear(mine, ...INK_CLEAR_KINDS);
    new ClearPage("p1").apply(docOf(theirs));
    const { connectors: _a, ...left } = everything(mine);
    const { connectors: _b, ...leaves } = everything(theirs);
    expect(left).toEqual(leaves);
  });

  it("is no step when there is nothing of the kind, or it may not be touched", () => {
    const page = fullPage();
    page.tables = [];
    expect(clearKindsCommand(page, new Set<ClearKind>(["tables"]), any)).toBeNull();
    expect(clearKindsCommand(page, new Set(CLEAR_KINDS), () => false)).toBeNull();
    expect(clearKindsCommand(page, new Set<ClearKind>(), any)).toBeNull();
  });
});
