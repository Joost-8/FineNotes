import { describe, expect, it } from "vitest";
import { type Page, blankPage } from "../../src/model/document";
import { type PageFilter, pageStepFrom } from "../../src/model/page-step";

/** Twenty pages; those at `titled` (page numbers) are in the contents. */
function book(titled: readonly number[], extra: Record<number, Partial<Page>> = {}): Page[] {
  return Array.from({ length: 20 }, (_, i) => ({
    ...blankPage(`p${i + 1}`),
    ...(titled.includes(i + 1) ? { title: `Chapter ${i + 1}` } : {}),
    ...extra[i + 1],
  }));
}

/** The page numbers reached by stepping from page `from` until nothing moves. */
function walk(pages: Page[], from: number, step: -1 | 1, filter: PageFilter): number[] {
  const seen: number[] = [];
  let at = from - 1;
  for (;;) {
    const next = pageStepFrom(pages, at, step, filter);
    if (next === at) return seen;
    seen.push(next + 1);
    at = next;
  }
}

describe("stepping through a filtered notebook (#546)", () => {
  const pages = book([10, 12, 14, 19]);

  it("goes to the next page the filter shows, both ways", () => {
    expect(walk(pages, 12, 1, "contents")).toEqual([14, 19]);
    expect(walk(pages, 14, -1, "contents")).toEqual([12, 10]);
  });

  it("finds its way in from a page the filter leaves out", () => {
    expect(walk(pages, 13, 1, "contents")).toEqual([14, 19]);
    expect(walk(pages, 13, -1, "contents")).toEqual([12, 10]);
  });

  it("steps page by page with no filter, or one no page passes", () => {
    expect(pageStepFrom(pages, 11, 1)).toBe(12);
    expect(pageStepFrom(pages, 11, 1, "bookmarks")).toBe(12);
  });

  it("stays put at the last page shown", () => {
    expect(pageStepFrom(pages, 18, 1, "contents")).toBe(18);
  });

  it("never lands on a board, in the contents or not", () => {
    const withBoard = book([10, 12, 14], { 12: { title: "Sketch", board: true } });
    expect(walk(withBoard, 10, 1, "contents")).toEqual([14]);
    expect(walk(withBoard, 11, 1, "all")[0]).toBe(13);
  });
});
