import { describe, expect, it } from "vitest";
import { blankPage, emptyDocument, type InkDocument, type Stroke } from "../../src/model/document";
import { storedPage } from "../../src/model/serialize";
import {
  countDocumentStrokes,
  mergeJournalIntoDocument,
  mergeSnapshotMissingInk,
  pruneSnapshots,
  shouldTakeSnapshot,
  type RecoverySnapshotMeta,
} from "../../src/model/recovery-plan";

function makeStroke(id: string, x = 10): Stroke {
  return {
    id,
    tool: "pen",
    color: "#000000",
    size: 2,
    pts: [x, 10, 0.5, x + 20, 20, 0.5],
  };
}

function makeDoc(pageIds: string[]): InkDocument {
  const doc = emptyDocument();
  doc.pages = pageIds.map((id) => blankPage(id));
  return doc;
}

describe("recovery-plan", () => {
  it("gates periodic snapshots on content hash and minimum interval", () => {
    expect(shouldTakeSnapshot(null, "h1", 1000)).toBe(true);
    expect(shouldTakeSnapshot({ ts: 1000, contentHash: "h1" }, "h1", 999_999)).toBe(false);
    expect(shouldTakeSnapshot({ ts: 1000, contentHash: "h1" }, "h2", 2000, 60_000)).toBe(false);
    expect(shouldTakeSnapshot({ ts: 1000, contentHash: "h1" }, "h2", 65_000, 60_000)).toBe(true);
  });

  it("prunes expired and over-budget snapshots while always keeping 3 newest per notebook", () => {
    const day = 86_400_000;
    const now = 30 * day;
    const snaps: RecoverySnapshotMeta[] = [
      {
        id: "a1",
        notebookKey: "nbA",
        ts: 1 * day,
        contentHash: "1",
        byteLength: 100,
        pageCount: 1,
        strokeCount: 1,
      },
      {
        id: "a2",
        notebookKey: "nbA",
        ts: 2 * day,
        contentHash: "2",
        byteLength: 100,
        pageCount: 1,
        strokeCount: 2,
      },
      {
        id: "a3",
        notebookKey: "nbA",
        ts: 3 * day,
        contentHash: "3",
        byteLength: 100,
        pageCount: 1,
        strokeCount: 3,
      },
      {
        id: "a4",
        notebookKey: "nbA",
        ts: 4 * day,
        contentHash: "4",
        byteLength: 100,
        pageCount: 1,
        strokeCount: 4,
      },
      {
        id: "b1",
        notebookKey: "nbB",
        ts: 29 * day,
        contentHash: "5",
        byteLength: 500,
        pageCount: 1,
        strokeCount: 1,
      },
    ];
    // a1 is expired AND outside the 3 newest for nbA; a2,a3,a4 are protected despite age.
    expect(pruneSnapshots(snaps, now, 14 * day, 10_000, 3)).toEqual(["a1"]);
  });

  it("merges missing strokes from snapshots and WAL journal additively", () => {
    const live = makeDoc(["p1"]);
    live.pages[0].strokes.push(makeStroke("s1", 10));

    const snap = makeDoc(["p1", "p2"]);
    snap.pages[0].strokes.push(makeStroke("s1", 10), makeStroke("s2", 40));
    snap.pages[1].strokes.push(makeStroke("s3", 70));

    const merged = mergeSnapshotMissingInk(live, snap);
    expect(merged.addedStrokes).toBe(2);
    expect(merged.addedPages).toEqual(["p1", "p2"]);
    expect(countDocumentStrokes(merged.doc)).toBe(3);

    // Journal recovery
    const journalPage = blankPage("p1");
    journalPage.strokes.push(makeStroke("s4", 90));
    const recovered = mergeJournalIntoDocument(live, [
      {
        notebookKey: "nb1",
        pageId: "p1",
        payload: JSON.stringify({ pages: [storedPage(journalPage)] }),
        ts: 1234,
      },
      { notebookKey: "nb1", pageId: "p1", payload: "{corrupt", ts: 1235 },
    ]);
    expect(recovered.recoveredStrokes).toBe(1);
    expect(recovered.doc.pages[0].strokes.map((s) => s.id)).toEqual(["s1", "s4"]);
  });
});
