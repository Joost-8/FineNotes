/** A cover in front of a notebook made without one (src/model/add-cover.ts, discussion #530). */
import { describe, expect, it } from "vitest";
import { canAddCover, coverPageFor } from "../../src/model/add-cover";
import { AddPage } from "../../src/model/commands";
import { changeCoverDesign, placeCoverPicture } from "../../src/model/cover-image";
import { type InkDocument, blankPage } from "../../src/model/document";
import { entryFromDoc } from "../../src/model/library";
import {
  DEFAULT_NOTEBOOK_CHOICES,
  buildNewDocument,
  buildPdfNotebook,
} from "../../src/model/new-notebook";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";

const CHOICES = { ...DEFAULT_NOTEBOOK_CHOICES, cover: "cover-plain", coverColor: "sage" } as const;

/** Two 16:9 slides. */
function slides(room?: "beside"): InkDocument {
  const size = { width: 960, height: 540 };
  return buildPdfNotebook(
    DEFAULT_NOTEBOOK_CHOICES,
    "Lecture 3",
    undefined,
    "Lecture 3.pdf",
    [size, size],
    false,
    room ? { room } : {},
  );
}

describe("canAddCover", () => {
  it("is the first page of a notebook without a cover", () => {
    const doc = slides();
    expect(canAddCover(doc)).toBe(true);
    expect(canAddCover(doc, 1)).toBe(false);
    expect(canAddCover(buildNewDocument({ ...CHOICES, cover: "none" }, "Plain"))).toBe(true);
  });

  it("is not a notebook with one, a single page or a board", () => {
    expect(canAddCover(buildNewDocument(CHOICES, "Covered"))).toBe(false);
    expect(canAddCover(buildNewDocument({ ...CHOICES, type: "single" }, "Page"))).toBe(false);
    expect(canAddCover(buildNewDocument({ ...CHOICES, type: "endless" }, "Board"))).toBe(false);
    const blocks = buildNewDocument({ ...CHOICES, cover: "none" }, "Note");
    blocks.pages = [blankPage("hw-abc")];
    expect(canAddCover(blocks)).toBe(false);
  });
});

describe("coverPageFor", () => {
  it("puts a titled cover in the slides' shape in front, which Home then shows; undo takes it out", () => {
    const doc = slides();
    const before = structuredClone(doc.pages);
    const page = coverPageFor(doc, "Lecture 3", CHOICES);
    const add = new AddPage(0, page);
    add.apply(doc);
    expect(doc.pages.map((p) => p.backdrop.kind)).toEqual(["cover-plain", "pdf", "pdf"]);
    expect(page.geometry).toEqual(before[0].geometry);
    expect(page.textBoxes.map((box) => box.text)).toEqual(["Lecture 3"]);
    expect(new Set(doc.pages.map((p) => p.id)).size).toBe(3);
    const again = decodeDocument(encodeDocument(doc));
    expect(again.pages[0].backdrop).toEqual(page.backdrop);
    expect(entryFromDoc("L.notebook.md", 0, again)).toMatchObject({ covered: true, pages: 2 });
    add.invert(doc);
    expect(doc.pages).toEqual(before);
  });

  it("takes the page's own shape, not the room beside a slide", () => {
    const plain = coverPageFor(slides(), "A", CHOICES).geometry;
    expect(coverPageFor(slides("beside"), "A", CHOICES).geometry).toEqual(plain);
  });

  it("takes a design when the last new notebook had none, and the notebook's default name", () => {
    const page = coverPageFor(slides(), " ", { cover: "none", coverColor: "sage" });
    expect(page.backdrop.kind).toBe(DEFAULT_NOTEBOOK_CHOICES.cover);
    expect(page.textBoxes[0].text).not.toBe("");
  });

  it("gives its text ids no other box has, big letter included", () => {
    const doc = slides();
    const own = coverPageFor(doc, "Own", CHOICES).textBoxes[0];
    doc.pages[1].textBoxes.push({ ...own, id: "t7" });
    const page = coverPageFor(doc, "Maths", { cover: "cover-monogram", coverColor: "sage" });
    expect(page.textBoxes).toHaveLength(2);
    expect(new Set(["t7", ...page.textBoxes.map((box) => box.id)]).size).toBe(3);
  });

  it("is a cover like any other: a picture, then a design again", () => {
    const doc = slides();
    const page = coverPageFor(doc, "Lecture 3", CHOICES);
    new AddPage(0, page).apply(doc);
    const shape = { ...page.geometry };
    expect(placeCoverPicture(doc, page, "sea.jpg", { width: 300, height: 400 })).toBe(true);
    expect(page.geometry).not.toEqual(shape);
    changeCoverDesign(page, { kind: "cover-linen", paperColor: "#1f3a5f" }, shape)?.apply(doc);
    expect(page.images).toEqual([]);
    expect(page.geometry).toEqual(shape);
  });

  it("has a size of its own in front of a board", () => {
    const doc = buildNewDocument({ ...CHOICES, cover: "none" }, "Boards");
    doc.pages = [{ ...blankPage("p1"), geometry: { width: 9000, height: 9000 }, board: true }];
    expect(coverPageFor(doc, "Boards", CHOICES).geometry.width).toBeLessThan(3000);
  });
});
