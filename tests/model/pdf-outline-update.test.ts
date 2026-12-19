/**
 * The contents following a PDF whose own outline changed, the user's own
 * changes left alone (src/model/pdf-outline-update.ts, discussion #185).
 */
import { describe, expect, it } from "vitest";
import { SetPagesContents, contentsEntries } from "../../src/model/contents";
import { type InkDocument, type Page, emptyDocument } from "../../src/model/document";
import { type OutlineItem, outlineContents } from "../../src/model/pdf-outline";
import { readPdfOutlineEntries, updatedOutline } from "../../src/model/pdf-outline-update";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";

const PATH = "book.pdf";

function book(n: number): InkDocument {
  const doc = emptyDocument();
  doc.pages = Array.from({ length: n }, (_, i): Page => ({
    id: `p${i + 1}`,
    kind: "ink",
    geometry: { width: 1000, height: 1400 },
    backdrop: { kind: "pdf", path: PATH, page: i },
    strokes: [],
    images: [],
    textBoxes: [],
  }));
  return doc;
}

const V1: OutlineItem[] = [
  { title: "Intro", depth: 1, page: 0 },
  { title: "Sets", depth: 1, page: 1 },
  { title: "Unions", depth: 2, page: 1, y: 0.4 },
  { title: "Maps", depth: 1, page: 2 },
];

function imported(items = V1, pages = 4): InkDocument {
  const doc = book(pages);
  new SetPagesContents(outlineContents(doc, PATH, items), "").apply(doc);
  return doc;
}

function update(doc: InkDocument, items: OutlineItem[]): SetPagesContents | null {
  const contents = updatedOutline(doc, PATH, items);
  if (contents.length === 0) return null;
  const command = new SetPagesContents(contents, "");
  command.apply(doc);
  return command;
}

const lines = (doc: InkDocument): string[] =>
  contentsEntries(doc).map((e) => `${e.index + 1} ${"-".repeat(e.level)} ${e.title}`);

describe("a PDF's changed outline", () => {
  it("changes nothing when it is the same, also after a save", () => {
    const doc = imported();
    expect(updatedOutline(doc, PATH, V1)).toEqual([]);
    const again = decodeDocument(encodeDocument(doc));
    expect(again.pages[1].pdfOutline).toEqual([
      { title: "Sets", level: 1 },
      { title: "Unions", level: 2, y: 0.4 },
    ]);
    expect(updatedOutline(again, PATH, V1)).toEqual([]);
  });

  it("brings in new, renamed, moved and removed entries", () => {
    const doc = imported();
    const unions = doc.pages[1].sections![0].id;
    update(doc, [
      { title: "Introduction", depth: 1, page: 0 },
      { title: "Sets", depth: 1, page: 1 },
      { title: "Unions", depth: 3, page: 1, y: 0.6 },
      { title: "Products", depth: 2, page: 1, y: 0.8 },
      { title: "Graphs", depth: 1, page: 3 },
    ]);
    expect(lines(doc)).toEqual([
      "1 - Introduction",
      "2 - Sets",
      "2 --- Unions",
      "2 -- Products",
      "4 - Graphs",
    ]);
    // The same heading, moved: a link to it still holds.
    expect(doc.pages[1].sections![0].id).toBe(unions);
    expect(doc.pages[1].sections![0].y).toBe(840);
  });

  it("leaves what the user renamed, indented or removed", () => {
    const doc = imported();
    doc.pages[0].title = "My intro";
    doc.pages[1].sections![0].level = 3;
    delete doc.pages[2].title;
    update(doc, [
      { title: "Introduction", depth: 1, page: 0 },
      { title: "Sets", depth: 1, page: 1 },
      { title: "Set unions", depth: 2, page: 1, y: 0.4 },
      { title: "Functions", depth: 1, page: 2 },
      { title: "Graphs", depth: 1, page: 3 },
    ]);
    expect(lines(doc)).toEqual(["1 - My intro", "2 - Sets", "2 --- Unions", "4 - Graphs"]);
  });

  it("does not bring a removed entry back when the rest of the PDF changes", () => {
    const doc = imported();
    delete doc.pages[2].title;
    update(doc, [...V1, { title: "Graphs", depth: 1, page: 3 }]);
    expect(lines(doc)).toEqual(["1 - Intro", "2 - Sets", "2 -- Unions", "4 - Graphs"]);
  });

  it("keeps the user's own entries, and their levels when a title goes", () => {
    const doc = imported();
    doc.pages[1].sections!.push({ id: "c9", x: 60, y: 1000, title: "Mine" });
    update(doc, [V1[0], V1[3]]);
    expect(lines(doc)).toEqual(["1 - Intro", "2 -- Mine", "3 - Maps"]);
  });

  it("an entry that moved to another page moves", () => {
    const doc = imported();
    update(doc, [V1[0], V1[1], V1[2], { title: "Maps", depth: 1, page: 3 }]);
    expect(lines(doc)).toEqual(["1 - Intro", "2 - Sets", "2 -- Unions", "4 - Maps"]);
    // Unless the user renamed it where it was: then it is theirs, and not doubled.
    const own = imported();
    own.pages[2].title = "My maps";
    update(own, [V1[0], V1[1], V1[2], { title: "Maps", depth: 1, page: 3 }]);
    expect(lines(own)).toEqual(["1 - Intro", "2 - Sets", "2 -- Unions", "3 - My maps"]);
  });

  it("a title now half way down its page becomes a heading, and back", () => {
    const doc = imported();
    const low = [V1[0], V1[1], V1[2], { title: "Maps", depth: 1, page: 2, y: 0.5 }];
    update(doc, low);
    expect(doc.pages[2].title).toBeUndefined();
    expect(doc.pages[2].sections?.map((s) => [s.title, s.y])).toEqual([["Maps", 700]]);
    update(doc, V1);
    expect(doc.pages[2].title).toBe("Maps");
    expect(doc.pages[2].sections).toBeUndefined();
  });

  it("undo gives back the entries, and the same PDF does not bring them in again", () => {
    const doc = imported();
    const before = lines(doc);
    const next = [...V1, { title: "Graphs", depth: 1, page: 3 }];
    update(doc, next)!.invert(doc);
    expect(lines(doc)).toEqual(before);
    expect(updatedOutline(doc, PATH, next)).toEqual([]);
  });

  it("an outline without entries says nothing: a PDF saved without its bookmarks", () => {
    expect(updatedOutline(imported(), PATH, [])).toEqual([]);
  });

  it("a notebook from before this only gains what it does not have", () => {
    const doc = imported();
    for (const page of doc.pages) delete page.pdfOutline;
    doc.pages[0].title = "My intro";
    expect(updatedOutline(doc, PATH, V1)).toEqual([]);
    update(doc, [V1[0], { title: "Sums", depth: 2, page: 1, y: 0.7 }]);
    expect(lines(doc)).toEqual([
      "1 - My intro",
      "2 - Sets",
      "2 -- Unions",
      "2 -- Sums",
      "3 - Maps",
    ]);
  });

  it("reads back only what it can use", () => {
    expect(readPdfOutlineEntries(undefined)).toEqual({});
    expect(readPdfOutlineEntries([])).toEqual({ pdfOutline: [] });
    expect(
      readPdfOutlineEntries([null, { title: " " }, { title: "A", level: 9, x: -1, y: 0.5 }]),
    ).toEqual({ pdfOutline: [{ title: "A", level: 1, y: 0.5 }] });
  });
});
