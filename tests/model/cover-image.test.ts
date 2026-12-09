/**
 * A picture cover made the way Home's Add image makes a page: the cover takes
 * the picture's shape, the picture fills it, locked; and My covers.
 */

import { describe, expect, it } from "vitest";
import {
  SetCoverPicture,
  changeCoverDesign,
  coverHasPicture,
  coverImageOf,
  notebookShape,
  placeCoverPicture,
} from "../../src/model/cover-image";
import { type InkDocument, type SyntheticBackdrop, emptyDocument } from "../../src/model/document";
import { shapePageFor } from "../../src/model/templates";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";
import {
  MAX_MY_COVERS,
  cleanMyCovers,
  forgetCover,
  rememberCover,
} from "../../src/model/my-covers";

const cover: SyntheticBackdrop = { kind: "cover-gradient", paperColor: "#1f3a5f" };

function coveredDoc(): InkDocument {
  const doc = emptyDocument(1024);
  doc.pages[0].backdrop = { ...cover };
  doc.pages[0].geometry = { width: 1024, height: 1448 };
  return doc;
}

describe("a picture cover is a locked image filling a page of the picture's shape", () => {
  it("places a locked image over the whole page, taking the picture's shape", () => {
    const doc = coveredDoc();
    const page = doc.pages[0];
    expect(placeCoverPicture(doc, page, "Covers/sea.jpg", { width: 4000, height: 3000 })).toBe(
      true,
    );
    // The width is the notebook's, the height the picture's: all of it shows, and the pages still fit alike.
    expect(page.geometry).toEqual({ width: 1024, height: 768 });
    expect(page.images).toHaveLength(1);
    expect(page.images[0]).toMatchObject({
      path: "Covers/sea.jpg",
      x: 0,
      y: 0,
      w: 1024,
      h: 768,
      locked: true,
    });
    expect(page.backdrop).toEqual(cover);
    expect(coverImageOf(page)?.path).toBe("Covers/sea.jpg");
  });

  it("keeps the page's shape when the picture's size is not known", () => {
    const doc = coveredDoc();
    placeCoverPicture(doc, doc.pages[0], "a.jpg", null);
    expect(doc.pages[0].geometry).toEqual({ width: 1024, height: 1448 });
    expect(doc.pages[0].images[0]).toMatchObject({ w: 1024, h: 1448, locked: true });
  });

  it("replaces an earlier picture and drops one an older version kept in the backdrop", () => {
    const doc = coveredDoc();
    const page = doc.pages[0];
    page.backdrop = { ...cover, coverImage: "old.jpg" };
    placeCoverPicture(doc, page, "a.jpg", { width: 1000, height: 1000 });
    placeCoverPicture(doc, page, "b.jpg", { width: 1000, height: 1000 });
    expect(page.images.map((i) => i.path)).toEqual(["b.jpg"]);
    expect(page.backdrop).toEqual(cover);
  });

  it("is not a cover picture when it is unlocked, or the page is not a cover", () => {
    const doc = coveredDoc();
    const page = doc.pages[0];
    placeCoverPicture(doc, page, "a.jpg", null);
    delete page.images[0].locked;
    expect(coverImageOf(page)).toBeNull();
    expect(
      placeCoverPicture(doc, { ...page, backdrop: { kind: "ruled-narrow" } }, "a.jpg", null),
    ).toBe(false);
  });

  it("undoes and redoes as one step, shape and picture together", () => {
    const doc = coveredDoc();
    const page = doc.pages[0];
    const command = new SetCoverPicture(page, "a.jpg", { width: 4000, height: 3000 });
    command.apply(doc);
    const placed = page.images[0];
    expect(page.geometry).toEqual({ width: 1024, height: 768 });
    command.invert(doc);
    expect(page.geometry).toEqual({ width: 1024, height: 1448 });
    expect(page.images).toEqual([]);
    command.apply(doc);
    expect(page.images).toEqual([placed]);
  });

  it("a design takes the picture off and gives the page the notebook's shape back", () => {
    const doc = coveredDoc();
    const page = doc.pages[0];
    placeCoverPicture(doc, page, "a.jpg", { width: 4000, height: 3000 });
    expect(coverHasPicture(page)).toBe(true);
    const command = changeCoverDesign(
      page,
      { kind: "cover-orb", paperColor: "#8a2c2c" },
      { width: 1024, height: 1448 },
    );
    command?.apply(doc);
    expect(coverHasPicture(page)).toBe(false);
    expect(page.images).toEqual([]);
    expect(page.geometry).toEqual({ width: 1024, height: 1448 });
    expect(page.backdrop).toMatchObject({ kind: "cover-orb", paperColor: "#8a2c2c" });
    command?.invert(doc);
    expect(coverImageOf(page)?.path).toBe("a.jpg");
    expect(page.geometry).toEqual({ width: 1024, height: 768 });
    expect(page.backdrop).toEqual(cover);
  });

  it("a design on a cover with no picture is the ordinary change", () => {
    const doc = coveredDoc();
    const command = changeCoverDesign(
      doc.pages[0],
      { kind: "cover-orb", paperColor: "#fff" },
      null,
    );
    command?.apply(doc);
    expect(doc.pages[0].images).toEqual([]);
    expect(doc.pages[0].backdrop).toMatchObject({ kind: "cover-orb" });
  });

  it("survives saving and loading, locked", () => {
    const doc = coveredDoc();
    placeCoverPicture(doc, doc.pages[0], "Covers/sea.jpg", { width: 4000, height: 3000 });
    const back = decodeDocument(encodeDocument(doc));
    expect(coverImageOf(back.pages[0])?.path).toBe("Covers/sea.jpg");
    expect(back.pages[0].images[0].locked).toBe(true);
  });
});

describe("the notebook around a picture cover", () => {
  it("keeps its shape: a new page next to the cover does not take the picture's", () => {
    const doc = coveredDoc();
    const ruled = structuredClone(doc.pages[0]);
    ruled.id = "p2";
    ruled.backdrop = { kind: "ruled-narrow" };
    doc.pages.push(ruled);
    placeCoverPicture(doc, doc.pages[0], "a.jpg", { width: 4000, height: 3000 });
    expect(shapePageFor(doc.pages, 0)).toBe(doc.pages[1]);
    expect(notebookShape(doc, doc.pages[0])).toEqual({ width: 1024, height: 1448 });
    expect(notebookShape({ ...doc, pages: [doc.pages[0]] }, doc.pages[0])).toBeNull();
  });
});

describe("My covers", () => {
  it("puts the newest first, once", () => {
    expect(rememberCover(["a", "b"], "b")).toEqual(["b", "a"]);
    expect(rememberCover(["a"], "c")).toEqual(["c", "a"]);
    expect(rememberCover(["a"], "")).toEqual(["a"]);
  });

  it("keeps the newest few", () => {
    const many = Array.from({ length: MAX_MY_COVERS }, (_, i) => `p${i}`);
    const next = rememberCover(many, "new");
    expect(next).toHaveLength(MAX_MY_COVERS);
    expect(next[0]).toBe("new");
    expect(next).not.toContain(`p${MAX_MY_COVERS - 1}`);
  });

  it("forgets one", () => {
    expect(forgetCover(["a", "b"], "a")).toEqual(["b"]);
  });

  it("cleans a settings file that was edited by hand", () => {
    expect(cleanMyCovers(undefined)).toEqual([]);
    expect(cleanMyCovers(["a", "", 3, "a", "b"])).toEqual(["a", "b"]);
  });
});
