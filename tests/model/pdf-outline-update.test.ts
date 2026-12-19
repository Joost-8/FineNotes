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
  const { contents, keep } = updatedOutline(doc, PATH, items);
  for (const [page, entries] of keep) page.pdfOutline = entries;
  if (contents.length === 0) return null;
  const command = new SetPagesContents(contents, "");
  command.apply(doc);
  return command;
}

const NOTHING = { contents: [], keep: new Map() };

const lines = (doc: InkDocument): string[] =>
  contentsEntries(doc).map((e) => `${e.index + 1} ${"-".repeat(e.level)} ${e.title}`);

describe("a PDF's changed outline", () => {
  it("changes nothing when it is the same, also after a save", () => {
    const doc = imported();
    expect(updatedOutline(doc, PATH, V1)).toEqual(NOTHING);
    const again = decodeDocument(encodeDocument(doc));
    expect(again.pages[1].pdfOutline).toEqual([
      { title: "Sets", level: 1 },
      { title: "Unions", level: 2, y: 0.4 },
    ]);
    expect(updatedOutline(again, PATH, V1)).toEqual(NOTHING);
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
    expect(updatedOutline(doc, PATH, next)).toEqual(NOTHING);
  });

  it("an outline without entries says nothing: a PDF saved without its bookmarks", () => {
    expect(updatedOutline(imported(), PATH, [])).toEqual(NOTHING);
  });

  it("changes nothing in a notebook from before this, and follows the PDF from there", () => {
    const doc = imported();
    for (const page of doc.pages) delete page.pdfOutline;
    delete doc.pages[2].title;
    const before = lines(doc);
    // A page put in front: compared with nothing, every entry would come in twice.
    const shifted = V1.map((item) => ({ ...item, page: item.page + 1 }));
    expect(update(doc, shifted)).toBeNull();
    expect(lines(doc)).toEqual(before);
    update(doc, [...shifted, { title: "Graphs", depth: 1, page: 3, y: 0.5 }]);
    expect(lines(doc)).toEqual([...before, "4 - Graphs"]);
  });

  it("a PDF that had no outline gets its first entries", () => {
    const doc = book(4);
    expect(update(doc, [])).toBeNull();
    expect(doc.pages[0].pdfOutline).toEqual([]);
    update(doc, V1);
    expect(lines(doc)).toEqual(["1 - Intro", "2 - Sets", "2 -- Unions", "3 - Maps"]);
  });

  describe("a page put in front", () => {
    const CHAPTERS: OutlineItem[] = [0, 2, 4].flatMap((page, n) => [
      { title: `Chapter ${n + 1}`, depth: 1, page },
      { title: "Exercises", depth: 2, page: page + 1 },
    ]);
    const SHIFTED = CHAPTERS.map((item) => ({ ...item, page: item.page + 1 }));

    it("moves every entry along", () => {
      const doc = imported(CHAPTERS, 8);
      update(doc, SHIFTED);
      expect(lines(doc)).toEqual([
        "2 - Chapter 1",
        "3 -- Exercises",
        "4 - Chapter 2",
        "5 -- Exercises",
        "6 - Chapter 3",
        "7 -- Exercises",
      ]);
      update(doc, CHAPTERS);
      expect(lines(doc)).toEqual(lines(imported(CHAPTERS, 8)));
    });

    it("loses only the one the user removed, others of its title and its neighbours kept", () => {
      const doc = imported(CHAPTERS, 8);
      delete doc.pages[1].title;
      update(doc, SHIFTED);
      expect(lines(doc)).toEqual([
        "2 - Chapter 1",
        "4 - Chapter 2",
        "5 -- Exercises",
        "6 - Chapter 3",
        "7 -- Exercises",
      ]);
    });
  });

  it("adds a new entry that only looks a little like one the user removed or renamed", () => {
    const at = (title: string, depth: number, page: number): OutlineItem => ({
      title,
      depth,
      page,
    });
    const removed = imported([at("Ch1", 1, 0), at("Ch2", 1, 1), at("References", 1, 2)], 8);
    delete removed.pages[2].title;
    update(removed, [at("Ch1", 1, 0), at("Ch2", 1, 1), at("Ch3", 1, 5)]);
    expect(lines(removed)).toEqual(["1 - Ch1", "2 - Ch2", "6 - Ch3"]);

    const renamed = imported([at("Ch1", 1, 0), at("Ex", 2, 1), at("Ch2", 1, 2)], 8);
    renamed.pages[1].title = "My ex";
    update(renamed, [at("Ch1", 1, 0), at("Ch2", 1, 2), at("Ch3", 1, 3), at("Ex", 2, 4)]);
    expect(lines(renamed)).toEqual(["1 - Ch1", "2 -- My ex", "3 - Ch2", "4 - Ch3", "5 -- Ex"]);
  });

  it("reads as a fresh import where the user changed nothing", () => {
    const page = 1;
    const cases: [OutlineItem[], OutlineItem[]][] = [
      // A part put above a chapter: the part is the page's title now.
      [
        [
          { title: "Chapter 1", depth: 1, page, y: 0.05 },
          { title: "S", depth: 2, page, y: 0.5 },
        ],
        [
          { title: "Part I", depth: 1, page, y: 0.02 },
          { title: "Chapter 1", depth: 2, page, y: 0.05 },
          { title: "S", depth: 3, page, y: 0.5 },
        ],
      ],
      // Two headings of one title.
      [
        [{ title: "Example", depth: 1, page, y: 0.3 }],
        [
          { title: "Example", depth: 1, page, y: 0.3 },
          { title: "Example", depth: 1, page, y: 0.7 },
        ],
      ],
      [
        [
          { title: "Example", depth: 1, page, y: 0.3 },
          { title: "Example", depth: 1, page: 2, y: 0.3 },
        ],
        [
          { title: "Example", depth: 1, page, y: 0.3 },
          { title: "Example", depth: 1, page, y: 0.7 },
        ],
      ],
    ];
    for (const [was, is] of cases) {
      const doc = imported(was);
      update(doc, is);
      expect(lines(doc)).toEqual(lines(imported(is)));
    }
  });

  it("random outlines read as a fresh import of them, and settle", () => {
    let seed = 7;
    const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const outline = (): OutlineItem[] =>
      Array.from({ length: rnd(9) + 1 }, () => ({
        title: "ABCDE"[rnd(5)],
        depth: rnd(3) + 1,
        page: rnd(4),
        y: rnd(10) / 10,
      })).sort((a, b) => a.page - b.page || a.y - b.y);
    for (let i = 0; i < 1500; i++) {
      const doc = imported(outline());
      const is = outline();
      update(doc, is);
      // Two at one spot may come in either order.
      expect(lines(doc).sort()).toEqual(lines(imported(is)).sort());
      expect(updatedOutline(doc, PATH, is)).toEqual(NOTHING);
    }
  });

  it("a title the user gave or took away leaves the PDF's headings the PDF's", () => {
    const without = imported();
    delete without.pages[1].title;
    update(without, [V1[0], V1[1], V1[3]]);
    expect(lines(without)).toEqual(["1 - Intro", "3 - Maps"]);

    const low: OutlineItem = { title: "Low", depth: 1, page: 1, y: 0.5 };
    const given = imported([low]);
    given.pages[1].title = "Mine";
    update(given, [{ ...low, page: 2 }]);
    expect(lines(given)).toEqual(["2 - Mine", "3 - Low"]);
  });

  it("compares the page that keeps the entries, not a copy of it dragged in front", () => {
    const doc = imported();
    const copy = { ...structuredClone(doc.pages[1]), id: "p9" };
    for (const key of ["title", "titleLevel", "sections", "pdfOutline"] as const) delete copy[key];
    doc.pages.unshift(copy);
    expect(updatedOutline(doc, PATH, V1)).toEqual(NOTHING);
  });

  it("aligns a long outline", () => {
    const long = Array.from({ length: 1500 }, (_, n): OutlineItem => ({
      title: `S${n % 40}`,
      depth: 1,
      page: n,
    }));
    const doc = imported(long, 1501);
    update(
      doc,
      long.map((item) => ({ ...item, page: item.page + 1 })),
    );
    expect(lines(doc)).toHaveLength(1500);
    expect(lines(doc)[0]).toBe("2 - S0");
  });

  it("reads back only what it can use", () => {
    expect(readPdfOutlineEntries(undefined)).toEqual({});
    expect(readPdfOutlineEntries([])).toEqual({ pdfOutline: [] });
    expect(
      readPdfOutlineEntries([null, { title: " " }, { title: "A", level: 9, x: -1, y: 0.5 }]),
    ).toEqual({ pdfOutline: [{ title: "A", level: 1, y: 0.5 }] });
  });
});
