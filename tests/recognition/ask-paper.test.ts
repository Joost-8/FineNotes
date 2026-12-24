import { describe, expect, it } from "vitest";
import type { Backdrop, InkDocument } from "../../src/model/document";
import { DotClock, attachDotClock } from "../../src/model/dot-ids";
import type { Command } from "../../src/model/commands";
import { paperColorOf, sizeGeometry, templateBackdrop } from "../../src/model/templates";
import { addNewPages, changePapers } from "../../src/recognition/ask-pages";
import {
  changedPaper,
  grantPaper,
  newPagesSchema,
  paperId,
  parsePaper,
  spanOf,
} from "../../src/recognition/ask-paper";
import { docOf, pageOf, word } from "./ask-page-fixtures";

const a4 = sizeGeometry("standard", false);
const lined: Backdrop = { ...templateBackdrop("ruled-wide", "yellow"), spacing: 50 };
const on = (backdrop: Backdrop) => pageOf([], { geometry: a4, backdrop });
const none = new Set<string>();

function bookOf(doc: InkDocument) {
  const made: Command[] = [];
  const apply = (command: Command): void => {
    command.apply(doc);
    made.push(command);
  };
  return { book: { doc, templates: none, apply }, made };
}

describe("the paper asked for", () => {
  it("leaves what is not asked for", () => {
    const turned = grantPaper(on(lined), { landscape: true });
    expect(turned).toEqual({
      backdrop: lined,
      geometry: { width: a4.height, height: a4.width },
    });
    const dark = grantPaper(on(lined), { color: "dark" });
    if (typeof dark === "string") throw new Error(dark);
    expect(dark.backdrop).toMatchObject({ kind: "ruled-wide", spacing: 50 });
    expect(paperColorOf(dark.backdrop)).toBe("dark");
    const grid = grantPaper(on(lined), { paper: "squared" });
    if (typeof grid === "string") throw new Error(grid);
    expect(grid.backdrop).toEqual(templateBackdrop("squared", "yellow"));
  });

  it("knows a cover's colours from a page's", () => {
    expect(typeof grantPaper(on(lined), { paper: "cover-orb", color: "teal" })).toBe("object");
    expect(grantPaper(on(lined), { paper: "cover-orb", color: "dark" })).toMatch(/A cover's/);
    expect(grantPaper(on(lined), { color: "teal" })).toMatch(/white, yellow or dark/);
    expect(paperId(" Ruled narrow")).toBe("ruled-narrow");
    expect(paperId("My own")).toBeNull();
  });

  it("changes a PDF put there as paper, never a PDF's own page", () => {
    const pdf = (template: boolean) =>
      on({ kind: "pdf", path: "Lab.pdf", page: 0, ...(template ? { template: true } : {}) });
    expect(typeof changedPaper(pdf(true), { paper: "squared" }, none)).toBe("object");
    expect(changedPaper(pdf(true), { size: "a5" }, none)).toMatch(/name a "paper" too/);
    expect(changedPaper(pdf(false), { paper: "squared" }, none)).toMatch(/page of a PDF/);
  });

  it("takes one of the user's own at the page's width, in its own shape", () => {
    const given = {
      backdrop: { kind: "pdf", path: "Paper Lab.pdf", page: 1, template: true } as Backdrop,
      geometry: { width: 100, height: 200 },
    };
    expect(grantPaper(on(lined), { own: "Lab", given })).toEqual({
      backdrop: given.backdrop,
      geometry: { width: a4.width, height: a4.width * 2 },
    });
    expect(grantPaper(on(lined), { own: "Lab", given, color: "dark" })).toMatch(/leave those out/);
  });

  it("reads one of the app's by name, and the user's own by theirs", () => {
    expect(parsePaper({ paper: "Squared" })).toEqual({ paper: "squared" });
    expect(parsePaper({ paper: "own:squared" })).toEqual({ own: "squared" });
    expect(JSON.stringify(newPagesSchema(true, "x"))).toContain("ruled-wide");
    expect([spanOf(4, 1), spanOf(4, 3)]).toEqual(["page 4", "pages 4 to 6"]);
  });
});

describe("new pages", () => {
  it("adds each on its paper with its title and text, and one by one back", () => {
    for (const dots of [false, true]) {
      const doc = docOf(on(lined), pageOf([]));
      if (dots) attachDotClock(doc, new DotClock("abcdefgh"));
      const before = JSON.stringify(doc);
      const { book, made } = bookOf(doc);
      const added = addNewPages(
        book,
        [{ paper: "squared", title: "Lab", text: "Aim" }, {}, { color: "dark", text: "Night" }],
        1,
      );
      expect(added).toEqual({ first: 2, count: 3, error: null });
      expect(doc.pages.map((p) => p.backdrop.kind)).toEqual([
        "ruled-wide",
        "squared",
        "squared",
        "squared",
        "blank",
      ]);
      expect(new Set(doc.pages.map((p) => p.id)).size).toBe(5);
      expect(doc.pages[1].title).toBe("Lab");
      expect(doc.pages[1].textBoxes[0]).toMatchObject({ text: "Aim", color: "#1a1a1a" });
      // Dark paper gets light text.
      expect(doc.pages[3].textBoxes[0].color).toBe("#f1f1f1");
      for (const command of [...made].reverse()) command.invert(doc);
      expect(JSON.stringify(doc)).toBe(before);
    }
  });

  it("goes before the first page, and stops where one cannot be made", () => {
    const doc = docOf(on(lined));
    const { book } = bookOf(doc);
    expect(addNewPages(book, [{ paper: "dots" as never }, { color: "teal" }], 0)).toMatchObject({
      first: 1,
      count: 1,
      error: expect.stringMatching(/color/),
    });
    expect(doc.pages[1].backdrop).toEqual(lined);
  });

  it("changes the paper under what is written, and says which pages it could not", () => {
    const doc = docOf(
      pageOf(word("s1", 10, 10), { geometry: a4, backdrop: lined }),
      on({ kind: "pdf", path: "Slides.pdf", page: 0 }),
    );
    const { book, made } = bookOf(doc);
    const { done, text } = changePapers(book, [1, 2, 7], { paper: "squared" });
    expect(done).toEqual([1]);
    expect(text).toMatch(/one page\.\nPage 2: it shows a page of a PDF.*\nPage 7: it is not/);
    expect(doc.pages[0].strokes).toHaveLength(2);
    expect(doc.pages[0].backdrop.kind).toBe("squared");
    made[0].invert(doc);
    expect(doc.pages[0].backdrop).toEqual(lined);
  });
});
