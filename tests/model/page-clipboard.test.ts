/**
 * Copy page and Paste page (FineNotes#387): what the clipboard holds, and the
 * undoable paste into this notebook or another.
 */

import { describe, expect, it } from "vitest";
import {
  type InkDocument,
  type Page,
  type Stroke,
  blankPage,
  emptyDocument,
} from "../../src/model/document";
import { History } from "../../src/model/history";
import { PageClipboard, PastePages, pageForClipboard } from "../../src/model/page-clipboard";
import { buildInkFile, parseInkFile } from "../../src/model/serialize";

function stroke(id: string): Stroke {
  return { id, color: "#1a1a1a", size: 3, tool: "pen", pts: [1, 2, 0.5, 3, 4, 0.5] };
}

/** A notebook of pages p1..pN, page i holding stroke s<i>. */
function notebook(n: number): InkDocument {
  const doc = emptyDocument();
  doc.pages[0].strokes.push(stroke("s1"));
  for (let i = 2; i <= n; i++) {
    const page = blankPage(`p${i}`);
    page.strokes.push(stroke(`s${i}`));
    doc.pages.push(page);
  }
  return doc;
}

/** A lecture slide: a PDF page with ink, a text box and a picture on it. */
function annotatedPdfPage(): Page {
  const page = blankPage("p1");
  page.backdrop = { kind: "pdf", path: "Lectures/Week 1.pdf", page: 4 };
  page.strokes.push(stroke("s7"));
  page.textBoxes.push({
    id: "t3",
    x: 10,
    y: 20,
    w: 200,
    h: 40,
    text: "Note",
    fontSize: 16,
  } as never);
  page.images.push({ id: "i2", path: "Assets/fig.png", x: 0, y: 0, w: 50, h: 50 });
  page.bookmarked = true;
  page.title = "Week 1";
  page.tab = "#e06c75";
  return page;
}

describe("pageForClipboard", () => {
  it("keeps the paper, ink, text boxes and pictures", () => {
    const copy = pageForClipboard(annotatedPdfPage());
    expect(copy.backdrop).toEqual({ kind: "pdf", path: "Lectures/Week 1.pdf", page: 4 });
    expect(copy.strokes).toHaveLength(1);
    expect(copy.textBoxes[0]).toMatchObject({ text: "Note" });
    expect(copy.images[0]).toMatchObject({ path: "Assets/fig.png" });
  });

  it("leaves the bookmark, contents line and tab with the original", () => {
    const copy = pageForClipboard(annotatedPdfPage());
    expect(copy.bookmarked).toBeUndefined();
    expect(copy.title).toBeUndefined();
    expect(copy.tab).toBeUndefined();
  });

  it("leaves handwritten tasks and links with the original, as Duplicate page does", () => {
    const page = annotatedPdfPage();
    page.tasks = [{ id: "k1", strokes: ["s1"], text: "Read ch. 2" }];
    page.links = [{ id: "l1", strokes: ["s1"], target: "Week 2" }];
    const copy = pageForClipboard(page);
    expect(copy.tasks).toBeUndefined();
    expect(copy.links).toBeUndefined();
    expect(page.tasks).toHaveLength(1);
  });
});

describe("PageClipboard", () => {
  it("starts empty and holds what was copied", () => {
    const clipboard = new PageClipboard();
    expect(clipboard.isEmpty).toBe(true);
    clipboard.put([annotatedPdfPage()]);
    expect(clipboard.isEmpty).toBe(false);
    expect(clipboard.pages).toHaveLength(1);
    clipboard.clear();
    expect(clipboard.isEmpty).toBe(true);
  });

  it("holds a copy taken at the moment of copying", () => {
    const clipboard = new PageClipboard();
    const page = annotatedPdfPage();
    clipboard.put([page]);
    page.strokes.length = 0;
    page.textBoxes.length = 0;
    expect(clipboard.pages[0].strokes).toHaveLength(1);
    expect(clipboard.pages[0].textBoxes).toHaveLength(1);
  });

  it("a second copy replaces the first", () => {
    const clipboard = new PageClipboard();
    clipboard.put([notebook(1).pages[0]]);
    clipboard.put([annotatedPdfPage()]);
    expect(clipboard.pages).toHaveLength(1);
    expect(clipboard.pages[0].backdrop.kind).toBe("pdf");
  });
});

describe("PastePages", () => {
  it("pastes after a page, numbered for the notebook it lands in", () => {
    const clipboard = new PageClipboard();
    clipboard.put([annotatedPdfPage()]);
    const dest = notebook(3);
    const paste = new PastePages(clipboard.pages, 2);
    paste.apply(dest);
    expect(dest.pages.map((p) => p.id)).toEqual(["p1", "p2", "p4", "p3"]);
    expect(paste.index).toBe(2);
    const pasted = dest.pages[2];
    expect(pasted.strokes[0].id).toBe("s4");
    expect(pasted.backdrop).toEqual({ kind: "pdf", path: "Lectures/Week 1.pdf", page: 4 });
  });

  it("pastes the same page twice as two pages with their own ids", () => {
    const clipboard = new PageClipboard();
    clipboard.put([annotatedPdfPage()]);
    const dest = notebook(1);
    new PastePages(clipboard.pages, 1).apply(dest);
    new PastePages(clipboard.pages, 2).apply(dest);
    const ids = dest.pages.flatMap((p) => p.strokes.map((s) => s.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(dest.pages.map((p) => p.id)).size).toBe(3);
    expect(dest.pages[1]).not.toBe(dest.pages[2]);
  });

  it("clamps the place to the notebook", () => {
    const dest = notebook(2);
    const paste = new PastePages([annotatedPdfPage()], 99);
    paste.apply(dest);
    expect(paste.index).toBe(2);
    expect(dest.pages).toHaveLength(3);
  });

  it("undoes and redoes as one step, the very same page coming back", () => {
    const dest = notebook(2);
    const history = new History();
    const paste = new PastePages([annotatedPdfPage()], 1);
    history.push(dest, paste);
    const pasted = paste.added[0];
    expect(dest.pages[1]).toBe(pasted);
    history.undo(dest);
    expect(dest.pages.map((p) => p.id)).toEqual(["p1", "p2"]);
    history.redo(dest);
    expect(dest.pages[1]).toBe(pasted);
  });

  it("survives a save and reopen in the notebook it was pasted into", () => {
    const dest = notebook(1);
    new PastePages([annotatedPdfPage()], 1).apply(dest);
    const back = parseInkFile(buildInkFile("", dest), 800).doc;
    expect(back?.pages).toHaveLength(2);
    expect(back?.pages[1].backdrop).toMatchObject({ kind: "pdf", page: 4 });
    expect(back?.pages[1].textBoxes[0]).toMatchObject({ text: "Note" });
    expect(back?.pages[1].images[0]).toMatchObject({ path: "Assets/fig.png" });
  });

  it("names its undo step", () => {
    expect(new PastePages([annotatedPdfPage()], 0).label).toBe("Paste page");
  });
});
