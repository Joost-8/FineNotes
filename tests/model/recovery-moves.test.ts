/**
 * Local recovery and ink that changed pages: the journal holds each page as it
 * was last edited, the file may hold any older mix of them (a notebook reopened
 * or killed before, or half way through, its save). Something moved to another
 * page must come back once, where it was moved to, and never be lost.
 */
import { describe, expect, it } from "vitest";
import { type InkDocument, type Page, blankPage, emptyDocument } from "../../src/model/document";
import { decodeDocument, encodeDocument, storedPage } from "../../src/model/serialize";
import {
  type UnsavedJournalEntry,
  mergeJournalIntoDocument,
  mergeSnapshotMissingInk,
} from "../../src/model/recovery-plan";

const stroke = (id: string, x = 10) => ({
  id,
  tool: "pen" as const,
  color: "#000000",
  size: 2,
  pts: [x, 10, 0.5, x + 20, 20, 0.5],
});
const textBox = (id: string, x = 10) => ({
  id,
  x,
  y: 20,
  w: 300,
  text: "Buy milk",
  fontSize: 16,
  color: "#000000",
});
const image = (id: string, x = 10) => ({ id, path: "a.png", x, y: 20, w: 100, h: 80, rotation: 0 });
const table = (id: string, x = 10) => ({
  id,
  x,
  y: 20,
  cols: [100, 100],
  rows: [40, 40],
  color: "#000000",
  cells: [
    ["a", "b"],
    ["c", "d"],
  ],
});

function page(id: string, parts: Partial<Page> = {}): Page {
  return { ...blankPage(id), ...parts };
}
/** A notebook as the view has it: read from what was stored. */
function notebook(...pages: Page[]): InkDocument {
  return decodeDocument(encodeDocument({ ...emptyDocument(), pages }));
}
function entry(of: Page, ts = 1000): UnsavedJournalEntry {
  return {
    notebookKey: "nb",
    pageId: of.id,
    payload: JSON.stringify({ pages: [storedPage(of)] }),
    ts,
  };
}
const ids = (doc: InkDocument) => doc.pages.map((p) => p.strokes.map((s) => s.id));

describe("journal recovery of what moved to another page", () => {
  const before = () => [page("p1", { strokes: [stroke("s1")] }), page("p2")] as const;
  const after = () => [page("p1"), page("p2", { strokes: [stroke("s1", 60)] })] as const;

  it("moves the stroke when the file still has it on the old page", () => {
    const [a, b] = after();
    const merged = mergeJournalIntoDocument(notebook(...before()), [entry(a), entry(b)]);
    expect(ids(merged.doc)).toEqual([[], ["s1"]]);
    expect(merged.doc.pages[1].strokes[0].pts[0]).toBe(60);
    // Both pages need saving, or the old one stays as it was in the file.
    expect([...merged.recoveredPages].sort()).toEqual(["p1", "p2"]);
    expect(merged.recoveredStrokes).toBe(1);
  });

  it("does so whichever page's entry is read first", () => {
    const [a, b] = after();
    const merged = mergeJournalIntoDocument(notebook(...before()), [entry(b, 1), entry(a, 2)]);
    expect(ids(merged.doc)).toEqual([[], ["s1"]]);
  });

  it("takes it off the old page when only the new page's file was written (killed mid-save)", () => {
    const [a, b] = after();
    const merged = mergeJournalIntoDocument(notebook(before()[0], b), [entry(a), entry(b)]);
    expect(ids(merged.doc)).toEqual([[], ["s1"]]);
    expect(merged.recoveredPages).toEqual(["p1"]);
  });

  it("puts it back when only the old page's file was written (killed mid-save)", () => {
    const [a, b] = after();
    const merged = mergeJournalIntoDocument(notebook(a, before()[1]), [entry(a), entry(b)]);
    expect(ids(merged.doc)).toEqual([[], ["s1"]]);
    expect(merged.recoveredPages).toEqual(["p2"]);
  });

  it("changes nothing when the save landed", () => {
    const [a, b] = after();
    const merged = mergeJournalIntoDocument(notebook(a, b), [entry(a), entry(b)]);
    expect(ids(merged.doc)).toEqual([[], ["s1"]]);
    expect(merged.recoveredPages).toEqual([]);
    expect(merged.recoveredStrokes).toBe(0);
  });

  it("moves it onto a page the file does not have yet", () => {
    const [a, b] = after();
    const merged = mergeJournalIntoDocument(notebook(before()[0]), [entry(a), entry(b)]);
    expect(ids(merged.doc)).toEqual([[], ["s1"]]);
  });

  it("keeps the old page's stroke when the new page's entry cannot be read", () => {
    const [a, b] = after();
    const broken = { ...entry(b), payload: "{cut" };
    const merged = mergeJournalIntoDocument(notebook(...before()), [entry(a), broken]);
    expect(ids(merged.doc)).toEqual([["s1"], []]);
  });

  it("leaves a stroke where the file has it when nothing says it left that page", () => {
    // Moved from p2 to p1 and saved there; p2's entry is from before.
    const merged = mergeJournalIntoDocument(
      notebook(page("p1", { strokes: [stroke("s1", 60)] }), page("p2")),
      [entry(page("p2", { strokes: [stroke("s1")] }))],
    );
    expect(ids(merged.doc)).toEqual([["s1"], []]);
    expect(merged.recoveredPages).toEqual([]);
  });

  it("keeps two different strokes that share an id (old notebooks)", () => {
    const other = { ...stroke("s1"), pts: [5, 5, 0.5, 90, 7, 0.5, 12, 80, 0.5] };
    const merged = mergeJournalIntoDocument(
      notebook(page("p1", { strokes: [other] }), page("p2")),
      [entry(page("p2", { strokes: [stroke("s1")] }))],
    );
    expect(ids(merged.doc)).toEqual([["s1"], ["s1"]]);
  });

  it("keeps ink the entry never saw (it came from another device)", () => {
    const [a, b] = after();
    const old = page("p1", { strokes: [stroke("s1"), stroke("theirs", 200)] });
    const merged = mergeJournalIntoDocument(notebook(old, before()[1]), [entry(a), entry(b)]);
    expect(ids(merged.doc)).toEqual([["theirs"], ["s1"]]);
  });

  it("moves every kind of element, and reports the pages though no stroke moved", () => {
    const all = (x: number) =>
      ({
        images: [image("i1", x)],
        textBoxes: [textBox("t1", x)],
        tables: [table("tb1", x)],
      }) as unknown as Partial<Page>;
    const merged = mergeJournalIntoDocument(notebook(page("p1", all(10)), page("p2")), [
      entry(page("p1")),
      entry(page("p2", all(60))),
    ]);
    const [from, to] = merged.doc.pages;
    expect([from.images, from.textBoxes, from.tables ?? []].flat()).toEqual([]);
    expect([to.images, to.textBoxes, to.tables ?? []].flat().map((e) => e.id)).toEqual([
      "i1",
      "t1",
      "tb1",
    ]);
    expect([...merged.recoveredPages].sort()).toEqual(["p1", "p2"]);
    expect(merged.recoveredStrokes).toBe(0);
  });

  it("keeps text boxes of two pages apart that only share an id (t1 on every page)", () => {
    const note = { ...textBox("t1"), text: "Another box" };
    const doc = notebook(page("p1", { textBoxes: [note] }), page("p2"));
    const merged = mergeJournalIntoDocument(doc, [
      entry(page("p1")),
      entry(page("p2", { textBoxes: [textBox("t1")] })),
    ]);
    expect(merged.doc.pages.map((p) => p.textBoxes.map((t) => t.text))).toEqual([
      ["Another box"],
      ["Buy milk"],
    ]);
  });

  it("moves a stroke changed after the move, when its id is one device's own", () => {
    const id = "s3x040wb.7";
    const merged = mergeJournalIntoDocument(
      notebook(page("p1", { strokes: [stroke(id)] }), page("p2")),
      [
        entry(page("p1")),
        entry(page("p2", { strokes: [{ ...stroke(id, 60), color: "#ff0000" }] })),
      ],
    );
    expect(ids(merged.doc)).toEqual([[], [id]]);
  });

  it("takes a moved stroke's link and task along", () => {
    const link = { id: "l1", strokes: ["s1"], target: "Note" };
    const task = { id: "k1", strokes: ["s1", "s2"], text: "Do it" };
    const old = page("p1", { strokes: [stroke("s1"), stroke("s2")], links: [link], tasks: [task] });
    const merged = mergeJournalIntoDocument(notebook(old, page("p2")), [
      entry(page("p1", { strokes: [stroke("s2")], tasks: [{ ...task, strokes: ["s2"] }] })),
      entry(page("p2", { strokes: [stroke("s1", 60)], links: [link] })),
    ]);
    const [from, to] = merged.doc.pages;
    expect(from.links ?? []).toEqual([]);
    expect(from.tasks).toEqual([{ ...task, strokes: ["s2"] }]);
    expect(to.links).toEqual([link]);
  });

  it("does not change the notebook or the entries it was given", () => {
    const doc = notebook(...before());
    const was = JSON.stringify(doc);
    mergeJournalIntoDocument(
      doc,
      after().map((p) => entry(p)),
    );
    expect(JSON.stringify(doc)).toBe(was);
  });
});

describe("merging a backup's missing ink", () => {
  it("does not bring a stroke back on the page it has since moved from", () => {
    const now = notebook(page("p1"), page("p2", { strokes: [stroke("s1", 60)] }));
    const backup = notebook(page("p1", { strokes: [stroke("s1"), stroke("s2")] }), page("p2"));
    const merged = mergeSnapshotMissingInk(now, backup);
    expect(ids(merged.doc)).toEqual([["s2"], ["s1"]]);
    expect(merged.addedStrokes).toBe(1);
  });

  it("does not bring a moved text box back either", () => {
    const now = notebook(page("p1"), page("p2", { textBoxes: [textBox("t1", 60)] }));
    const merged = mergeSnapshotMissingInk(
      now,
      notebook(page("p1", { textBoxes: [textBox("t1")] })),
    );
    expect(merged.doc.pages[0].textBoxes).toEqual([]);
    expect(merged.addedPages).toEqual([]);
  });
});
