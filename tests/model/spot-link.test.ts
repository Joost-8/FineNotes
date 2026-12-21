/** Links to a spot on a page (src/model/spot-link.ts, discussion #571). */
import { describe, expect, it } from "vitest";
import type { Page, Stroke } from "../../src/model/document";
import { blankPage } from "../../src/model/document";
import { movePageLinks, movedPageTarget, pageMoves } from "../../src/model/page-link-moves";
import {
  anchorOf,
  findSpot,
  parseSpot,
  spotInThisNotebook,
  spotScroll,
  spotSubpath,
  spotWords,
} from "../../src/model/spot-link";
import { pageFromSubpath, pageInThisNotebook } from "../../src/search/notebook-search";
import { embedPageLink, embedTarget } from "../../src/view/page-embed-model";

const stroke = (id: string, x: number, y: number, w = 20, h = 10): Stroke => ({
  id,
  tool: "pen",
  color: "#000000",
  size: 2,
  pts: [x, y, 0.5, x + w, y + h, 0.5],
});
const page = (id: string, ...strokes: Stroke[]): Page => ({ ...blankPage(id), strokes });
const own = (path: string): boolean => path === "" || path === "Biology.notebook";

describe("a link's subpath", () => {
  it("names the page, the place in whole page px, and an element", () => {
    const bounds = { minX: 409.7, minY: 316.2, maxX: 588.1, maxY: 489.6 };
    expect(spotSubpath(2, bounds, "qbyjgzcy.14")).toBe("#page=2&at=409,316,180,174&id=qbyjgzcy.14");
    expect(spotSubpath(2, bounds, null)).toBe("#page=2&at=409,316,180,174");
  });

  it("leaves out an id that would end the link", () => {
    expect(spotSubpath(1, { minX: -3, minY: 0, maxX: 4, maxY: 5 }, "a]b|c")).toBe(
      "#page=1&at=0,0,4,5",
    );
  });

  it("is read back, also as a Markdown link writes it", () => {
    const spot = { page: 2, at: { x: 409, y: 316, w: 180, h: 174 }, id: "qbyjgzcy.14" };
    expect(parseSpot("#page=2&at=409,316,180,174&id=qbyjgzcy.14")).toEqual(spot);
    expect(parseSpot("page=2&id=qbyjgzcy.14&at=409,316,180,174")).toEqual(spot);
    expect(parseSpot("#page=2&at=409%2C316%2C180%2C174&id=qbyjgzcy.14")).toEqual(spot);
  });

  it("is a page link when the place is malformed, never a made-up place", () => {
    for (const at of ["1,2,3", "1,2,,4", "1,2,0,4", "a,b,c,d", ""]) {
      expect(parseSpot(`#page=2&at=${at}`)).toEqual({ page: 2, at: null, id: null });
    }
  });

  it.each(["#page=2", "#Krebs cycle", "#^block", "#id=hw-3", "#page=2&zoom=3", "", "#%"])(
    "%s names no spot",
    (subpath) => expect(parseSpot(subpath)).toBeNull(),
  );
});

describe("where a spot is now", () => {
  const link = "#page=1&at=99,99,60,14&id=s2";

  it("is where it was while its ink is still there", () => {
    const pages = [page("a", stroke("s2", 100, 100), stroke("s3", 135, 102))];
    expect(findSpot(pages, link)).toEqual({ index: 0, rect: { x: 99, y: 99, w: 60, h: 14 } });
  });

  it("follows the ink on its page and onto another, at its size", () => {
    const moved = stroke("s2", 300, 500);
    const rect = { x: 299, y: 499, w: 60, h: 14 };
    expect(findSpot([page("a", moved)], link)).toEqual({ index: 0, rect });
    expect(findSpot([page("a"), page("b", moved)], link)).toEqual({ index: 1, rect });
  });

  it("is the element on the page the link names when two pages have the id", () => {
    const pages = [page("a", stroke("s2", 0, 0)), page("b", stroke("s2", 300, 500))];
    expect(findSpot(pages, "#page=2&at=299,499,22,12&id=s2")?.index).toBe(1);
  });

  it("finds a picture and a text box as it finds ink", () => {
    const box = { id: "t1", x: 10, y: 20, w: 100, h: 30, text: "x", fontSize: 16, color: "#000" };
    const image = { id: "i1", x: 50, y: 60, w: 70, h: 80, path: "a.png" };
    const pages = [{ ...page("a"), textBoxes: [box], images: [image] } as unknown as Page];
    expect(findSpot(pages, "#page=9&id=t1")?.rect).toEqual({ x: 10, y: 20, w: 100, h: 30 });
    expect(findSpot(pages, "#page=9&id=i1")?.rect).toEqual({ x: 50, y: 60, w: 70, h: 80 });
  });

  it("is the place on the page once the ink is erased, or for PDF text", () => {
    const rect = { x: 99, y: 99, w: 60, h: 14 };
    expect(findSpot([page("a")], link)).toEqual({ index: 0, rect });
    expect(findSpot([page("a")], "#page=1&at=99,99,60,14")).toEqual({ index: 0, rect });
  });

  it("is nowhere once ink and page are gone", () => {
    expect(findSpot([page("a")], "#page=4&at=1,2,3,4&id=s2")).toEqual({ index: null, rect: null });
  });

  it("is asked of this notebook's own links alone", () => {
    const pages = [page("a")];
    expect(spotInThisNotebook(link, pages, own)?.index).toBe(0);
    expect(spotInThisNotebook(`Biology.notebook${link}`, pages, own)?.index).toBe(0);
    expect(spotInThisNotebook(`Maths.notebook${link}`, pages, own)).toBeNull();
    expect(spotInThisNotebook("#page=1", pages, own)).toBeNull();
    expect(spotInThisNotebook("Biology.notebook", pages, own)).toBeNull();
  });
});

describe("the element a link follows", () => {
  const bounds = { minX: 99, minY: 99, maxX: 200, maxY: 130 };

  it("is the one nearest the selection's top left, with an id a link can hold", () => {
    const a = page("a", stroke("s1", 150, 110), stroke("s2", 100, 100));
    expect(anchorOf(a, a, bounds)).toBe("s2");
    const b = page("b", stroke("p/s1@b", 100, 100), stroke("s2", 150, 110));
    expect(anchorOf(b, b, bounds)).toBe("s2");
  });

  it("is none for a selection without elements", () => {
    expect(anchorOf(page("a"), {}, bounds)).toBeNull();
  });
});

describe("a link's words", () => {
  it("are the text on one line, without what would end the link", () => {
    expect(spotWords("  Krebs\ncycle ")).toBe("Krebs cycle");
    expect(spotWords("a [b] | c`d`")).toBe("a b c d");
    expect(spotWords("See [[Notes#Part|the notes]]")).toBe("See the notes");
    expect(spotWords("C# costs 5 & more")).toBe("C# costs 5 & more");
    expect(spotWords(" \n ")).toBe("");
  });

  it("are cut at a word, and never inside a character", () => {
    const long = "The mitochondrion has a double membrane, and the inner one is folded";
    expect(spotWords(long)).toBe("The mitochondrion has a double membrane, and the inner one…");
    const wide = spotWords("😀".repeat(40));
    expect(wide).toMatch(/^(😀)+…$/u);
  });
});

describe("readers of page links", () => {
  const spot = "#page=2&at=9,8,7,6&id=ab.14";

  it("take the page of a link to a spot", () => {
    expect(pageFromSubpath(spot, 5)).toBe(1);
    expect(pageInThisNotebook(`Biology.notebook${spot}`, 5, own)).toBe(1);
    expect(pageFromSubpath("#page=2&zoom=3", 5)).toBeNull();
  });

  it("show the page in an embed, and open the spot from it", () => {
    const target = embedTarget(spot);
    expect(target).toEqual({ page: 2, whole: false });
    if (target) expect(embedPageLink(`B.notebook${spot}`, target, 2)).toBe(`B.notebook${spot}`);
  });

  it("move its page number, and only that", () => {
    const cover = pageMoves(["a", "b", "c"], ["x", "a", "b", "c"]);
    expect(movedPageTarget(spot, cover, own)).toBe("#page=3&at=9,8,7,6&id=ab.14");
    const encoded = "Biology.notebook#page=2&at=9%2C8%2C7%2C6&id=ab.14";
    expect(movedPageTarget(encoded, cover, own)).toBe(encoded.replace("page=2", "page=3"));
    const link = (page: number, words: string): string =>
      `[[Biology.notebook#page=${page}&at=9,8,7,6&id=ab.14|${words}]]`;
    expect(movePageLinks(link(2, "Biology, page 2"), cover, own)).toBe(link(3, "Biology, page 3"));
    // An "&" in the notebook's name makes no spot of a plain page link.
    const named = (page: number): string => `[[R&D.notebook#page=${page}|see page ${page}]]`;
    expect(movePageLinks(named(2), cover, () => true)).toBe(named(3));
    // Words from the page itself are not the link's to change.
    expect(movePageLinks(link(2, "see page 2"), cover, own)).toBe(link(3, "see page 2"));
    expect(movePageLinks(link(2, "Biology, page 14"), cover, own)).toBe(
      link(3, "Biology, page 14"),
    );
  });
});

describe("scrolling to a spot", () => {
  const box = { x: 10, y: 1000, width: 800, height: 1100 };
  const rect = { x: 300, y: 500, w: 100, h: 100 };
  const rest = { x: 5, y: 7 };

  it("puts its middle in the middle of a column's pane, and leaves a page that fits across", () => {
    const view = { scale: 1, w: 900, h: 600, row: false };
    expect(spotScroll(box, rect, view, rest)).toEqual({ x: 5, y: 1250 });
  });

  it("goes along both ways zoomed in, no further than the page's sides", () => {
    const view = { scale: 2, w: 900, h: 600, row: false };
    expect(spotScroll(box, rect, view, rest)).toEqual({ x: 270, y: 2800 });
    expect(spotScroll(box, { ...rect, x: 0 }, view, rest).x).toBe(20);
    expect(spotScroll(box, { ...rect, x: 700 }, view, rest).x).toBe(720);
  });

  it("stays on its page in a row", () => {
    const view = { scale: 1, w: 900, h: 600, row: true };
    expect(spotScroll(box, { ...rect, y: 1000 }, view, rest)).toEqual({ x: 5, y: 1500 });
    expect(spotScroll(box, rect, { ...view, h: 1200 }, rest)).toEqual(rest);
  });
});
