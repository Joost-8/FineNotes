import { describe, expect, it } from "vitest";
import { decodeDocument, encodeDocumentWith } from "../../src/model/serialize";
import { pageFileText, readDevicePagesNotebook } from "../../src/model/device-pages";
import { DevicePagesWriter } from "../../src/model/device-pages-writer";
import { DotClock, attachDotClock } from "../../src/model/dot-ids";
import { deflateToBase64 } from "../../src/model/compress";
import { idsAfter } from "../../src/view/id-sequence";
import { blankPage, emptyDocument, type InkDocument } from "../../src/model/document";

const A = "aaaa1111";
const B = "bbbb2222";

/** A stored text box, as a page file holds it. */
function box(id: string, text: string, y: number, d?: string): Record<string, unknown> {
  return { id, ...(d ? { d } : {}), x: 6000, y, w: 60000, text, color: "#1a1a1a", fontSize: 22 };
}

function pageFile(dev: string, lists: Record<string, unknown>, vv: Record<string, number>): string {
  const json = { dev, page: "p1", rev: 1, vv, ...lists };
  return pageFileText(`v2:${deflateToBase64(JSON.stringify(json))}`);
}

function legacy(): string {
  const doc: InkDocument = emptyDocument(1024);
  doc.pages = [blankPage("p1")];
  return encodeDocumentWith(doc, ["device-pages"]);
}

function load(files: Record<string, string>) {
  return readDevicePagesNotebook(legacy(), new Map(Object.entries(files)));
}

function texts(files: Record<string, string>): string[] {
  return load(files).doc.pages[0].textBoxes.map((b) => b.text);
}

/** What Ask AI's practice page wrote (3.2.0): a title and a question, both `tNaN`. */
const broken = () =>
  pageFile(
    A,
    { textBoxes: [box("tNaN", "Title", 80, `${A}.5`), box("tNaN", "Question", 140, `${A}.5`)] },
    { [A]: 5 },
  );

describe("elements that share an id, or have a NaN one", () => {
  it("both come back from a page file, under ids of their own", () => {
    const boxes = load({ [`p1.${A}.md`]: broken() }).doc.pages[0].textBoxes;
    expect(boxes.map((b) => b.text)).toEqual(["Title", "Question"]);
    expect(new Set(boxes.map((b) => b.id)).size).toBe(2);
    expect(boxes[0].id).toBe("tNaN");
  });

  it("get the same ids at every load", () => {
    const ids = () => load({ [`p1.${A}.md`]: broken() }).doc.pages[0].textBoxes.map((b) => b.id);
    expect(ids()).toEqual(ids());
  });

  it("stay two, and no more, after the page is saved and read again", () => {
    const first = load({ [`p1.${A}.md`]: broken() });
    const clock = new DotClock(A, 5);
    attachDotClock(first.doc, clock);
    const writer = DevicePagesWriter.fromRead(A, clock, first.doc, first.sources, first.union);
    const page = first.doc.pages[0];
    page.textBoxes[0] = { ...page.textBoxes[0], x: 90 };
    const writes = writer.save(first.doc, new Set(["p1"]));
    const files = Object.fromEntries(writes.map((w) => [w.name, w.text]));
    expect(texts(files)).toEqual(["Title", "Question"]);
  });

  it("follow another device's erase of either, and leave the other", () => {
    const [first, second] = load({ [`p1.${A}.md`]: broken() }).doc.pages[0].textBoxes;
    expect(first.id).toBe("tNaN");
    for (const [id, left] of [
      [first.id, "Question"],
      [second.id, "Title"],
    ]) {
      const erased = pageFile(
        B,
        { tomb: [{ id, d: `${A}.5`, l: "textBoxes" }] },
        { [A]: 5, [B]: 1 },
      );
      expect(texts({ [`p1.${A}.md`]: broken(), [`p1.${B}.md`]: erased })).toEqual([left]);
    }
  });

  it("leave a lone NaN id alone, so another device's word on it still counts", () => {
    const pasted = (x: number, d: string) => ({
      id: "iNaN",
      d,
      path: "a.png",
      x,
      y: 0,
      w: 9,
      h: 9,
    });
    const own = pageFile(A, { images: [pasted(1000, `${A}.3`)] }, { [A]: 3 });
    const moved = pageFile(B, { images: [pasted(30000, `${B}.1`)] }, { [A]: 3, [B]: 1 });
    const erased = pageFile(
      B,
      { tomb: [{ id: "iNaN", d: `${A}.3`, l: "images" }] },
      { [A]: 3, [B]: 1 },
    );
    const images = (other: string) =>
      load({ [`p1.${A}.md`]: own, [`p1.${B}.md`]: other }).doc.pages[0].images;
    expect(images(moved).map((i) => [i.id, i.x])).toEqual([["iNaN", 30000]]);
    expect(images(erased)).toEqual([]);
  });

  it("are not doubled by a sync conflict copy", () => {
    const conflict = `p1.${A}.sync-conflict-20261222-101010-ABCDEFG.md`;
    expect(texts({ [`p1.${A}.md`]: broken(), [conflict]: broken() })).toEqual([
      "Title",
      "Question",
    ]);
  });

  it("both come back in a notebook kept in one file", () => {
    const doc = emptyDocument(1024);
    doc.pages = [blankPage("p1")];
    const at = { x: 60, y: 80, w: 600, color: "#1a1a1a", fontSize: 22 };
    doc.pages[0].textBoxes.push(
      { ...at, id: "tNaN", text: "Title" },
      { ...at, id: "tNaN", text: "Question", y: 140 },
    );
    const boxes = decodeDocument(encodeDocumentWith(doc, [])).pages[0].textBoxes;
    expect(boxes.map((b) => b.text)).toEqual(["Title", "Question"]);
    expect(new Set(boxes.map((b) => b.id)).size).toBe(2);
  });

  it("keep a note's text on the note that keeps the id", () => {
    const note = (x: number) => ({ id: "iNaN", path: "n.png", x, y: 0, w: 100, h: 100 });
    const on = { ...box("aaaa1111.7", "on it", 0, `${A}.7`), onSticky: "iNaN" };
    const page = load({
      [`p1.${A}.md`]: pageFile(A, { images: [note(0), note(50000)], textBoxes: [on] }, { [A]: 7 }),
    }).doc.pages[0];
    expect(page.images.map((i) => i.id === "iNaN")).toEqual([true, false]);
  });
});

describe("ids for several new elements at once", () => {
  it("are dots in a notebook of page files, never a number read out of one", () => {
    const doc = emptyDocument(1024);
    attachDotClock(doc, new DotClock(A));
    const ids = idsAfter("t", doc, []);
    expect([ids.next(), ids.next()]).toEqual([`${A}.1`, `${A}.2`]);
  });

  it("count on from the ones in use elsewhere", () => {
    const ids = idsAfter("t", emptyDocument(1024), ["t4", "tNaN", `${A}.9`]);
    expect([ids.next(), ids.next()]).toEqual(["t5", "t6"]);
  });
});
