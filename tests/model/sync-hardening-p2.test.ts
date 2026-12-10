import { describe, expect, it } from "vitest";
import { blankPage, emptyDocument, type InkDocument, type Stroke } from "../../src/model/document";
import { DotClock } from "../../src/model/dot-ids";
import {
  classifyFolderEntry,
  pageFileText,
  readDevicePagesNotebook,
  readPageFile,
} from "../../src/model/device-pages";
import {
  computeSyncHold,
  isPageProtectedBySync,
  isPageReadOnlyBySync,
} from "../../src/model/device-pages-hold";
import {
  DevicePagesWriter,
  legacyPayload,
  pageFileName,
} from "../../src/model/device-pages-writer";
import { labelledPayload } from "../../src/model/serialize";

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

describe("classifyFolderEntry & conflict-file tolerance", () => {
  it("recognizes conflict copies and temp files without locking", () => {
    expect(classifyFolderEntry("p1.ipad1111.sync-conflict-20261209-120000-abc.md")).toEqual({
      kind: "conflict",
    });
    expect(classifyFolderEntry("p1.ipad1111 2.md")).toEqual({ kind: "conflict" });
    expect(classifyFolderEntry("p1.ipad1111 (Conflicted copy 1).md")).toEqual({
      kind: "conflict",
    });
    expect(classifyFolderEntry("._p1.ipad1111.md")).toBeNull();
    expect(classifyFolderEntry("p1.ipad1111.tmp.md")).toBeNull();
    expect(classifyFolderEntry("p1.ipad1111.md")).toEqual({ kind: "page", device: "ipad1111" });
    expect(classifyFolderEntry("_meta.ipad1111.md")).toEqual({ kind: "meta", device: "ipad1111" });
  });

  it("merges valid ink from a Syncthing conflict copy without locking the notebook", () => {
    const legacy = makeDoc(["p1"]);
    const payload = legacyPayload(legacy, "nb123456");

    const clockA = new DotClock("ipad1111");
    const writerA = DevicePagesWriter.fresh("ipad1111", clockA, legacy);
    const docA = makeDoc(["p1"]);
    docA.pages[0].strokes.push(makeStroke("ipad1111.1", 10));
    const writesA = writerA.save(docA);

    // Simulate a conflict copy holding a different stroke from ipad1111.
    const conflictPayload = labelledPayload(
      {
        dev: "ipad1111",
        page: "p1",
        rev: 1,
        vv: { ipad1111: 2 },
        strokes: [{ ...makeStroke("ipad1111.2", 80), d: "ipad1111.2" }],
        tomb: [],
      },
      [],
    );
    const files = new Map(writesA.map((w) => [w.name, w.text]));
    files.set("p1.ipad1111.sync-conflict-20261209-120000-abc.md", pageFileText(conflictPayload));

    const loaded = readDevicePagesNotebook(payload, files);
    const hold = computeSyncHold(loaded, "mac22222");
    expect(loaded.unreadable).toEqual([]);
    expect(loaded.conflicts).toEqual(["p1.ipad1111.sync-conflict-20261209-120000-abc.md"]);
    expect(hold.locked).toBe(false);
    expect(hold.pendingCount).toBe(0);
    expect(loaded.doc.pages[0].strokes.map((s) => s.id).sort()).toEqual([
      "ipad1111.1",
      "ipad1111.2",
    ]);
  });
});

describe("per-page sync hold (computeSyncHold)", () => {
  it("unlocks remote stale, missing, and unlisted pages per-page instead of whole-notebook lock", () => {
    const legacy = makeDoc(["p1", "p2"]);
    const payload = legacyPayload(legacy, "nb123456");

    const writerA = DevicePagesWriter.fresh("ipad1111", new DotClock("ipad1111"), legacy);
    const docA = makeDoc(["p1", "p2", "p3"]);
    docA.pages[0].strokes.push(makeStroke("ipad1111.1"));
    docA.pages[1].strokes.push(makeStroke("ipad1111.2"));
    docA.pages[2].strokes.push(makeStroke("ipad1111.3"));
    const writes1 = writerA.save(docA);
    const p1Old = writes1.find((w) => w.name === pageFileName("p1", "ipad1111"))!;

    // Rev 2 on p1, _meta arrives before p1 rev 2 and before p2.
    docA.pages[0].strokes.push(makeStroke("ipad1111.4"));
    const writes2 = writerA.save(docA, new Set(["p1"]));
    const metaLatest = writes2.find((w) => w.name === "_meta.ipad1111.md")!;

    const files = new Map<string, string>([
      [p1Old.name, p1Old.text], // stale
      [metaLatest.name, metaLatest.text], // references p2 & p3 which are missing
    ]);

    const loaded = readDevicePagesNotebook(payload, files);
    const holdForPeer = computeSyncHold(loaded, "mac22222");
    expect(holdForPeer.locked).toBe(false);
    expect(holdForPeer.arrivingPages.has("p1")).toBe(true);
    expect(holdForPeer.arrivingPages.has("p2")).toBe(true);
    expect(isPageProtectedBySync(holdForPeer, "p1")).toBe(true);
    expect(isPageReadOnlyBySync(holdForPeer, "p1")).toBe(false);

    // For ipad1111 itself, its own files are stale/missing -> whole notebook locked.
    const holdForSelf = computeSyncHold(loaded, "ipad1111");
    expect(holdForSelf.locked).toBe(true);
    expect(holdForSelf.lockReason).toBe("own-files");
  });
});

describe("causal integrity: pageVv, transitive erase, explicit own tombstones, safe GC", () => {
  it("stamps per-page vv so out-of-order page delivery does not pollute other pages", () => {
    const legacy = makeDoc(["p1", "p2"]);
    const payload = legacyPayload(legacy, "nb123456");

    const writerA = DevicePagesWriter.fresh("ipad1111", new DotClock("ipad1111"), legacy);
    const docA = makeDoc(["p1", "p2"]);
    docA.pages[0].strokes.push(makeStroke("ipad1111.1"));
    docA.pages[1].strokes.push(makeStroke("ipad1111.2"));
    const writesA = writerA.save(docA);
    const p2A = writesA.find((w) => w.name === pageFileName("p2", "ipad1111"))!;

    // Device B only received p2.ipad1111.md (not p1.ipad1111.md).
    const filesB = new Map([[p2A.name, p2A.text]]);
    const loadedB = readDevicePagesNotebook(payload, filesB);
    const writerB = DevicePagesWriter.fromRead(
      "mac22222",
      new DotClock("mac22222"),
      loadedB.doc,
      loadedB.sources,
      loadedB.union,
      false,
    );
    loadedB.doc.pages[0].strokes.push(makeStroke("mac22222.1"));
    const writesB = writerB.save(loadedB.doc, new Set(["p1"]));
    const p1B = writesB.find((w) => w.name === pageFileName("p1", "mac22222"))!;
    const parsedP1B = readPageFile(p1B.text, "mac22222");
    expect(typeof parsedP1B).toBe("object");
    if (typeof parsedP1B === "object") {
      // p1.mac22222.md MUST NOT claim to have seen ipad1111's dots from p2!
      expect(parsedP1B.vv["ipad1111"]).toBeUndefined();
    }
  });

  it("prevents transitive erase resurrection when p1.A arrives after C erased B's edit of A.1", () => {
    const legacy = makeDoc(["p1"]);
    const payload = legacyPayload(legacy, "nb123456");

    const p1A = pageFileText(
      labelledPayload(
        {
          dev: "devA",
          page: "p1",
          rev: 1,
          vv: { devA: 1 },
          strokes: [{ ...makeStroke("devA.1", 10), d: "devA.1" }],
          tomb: [],
        },
        [],
      ),
    );
    const p1B = pageFileText(
      labelledPayload(
        {
          dev: "devB",
          page: "p1",
          rev: 1,
          vv: { devA: 1, devB: 2 },
          strokes: [{ ...makeStroke("devA.1", 50), d: "devB.2" }],
          tomb: [],
        },
        [],
      ),
    );
    // Device C saw only B's file (vv has no devA!), erased devA.1 (version devB.2).
    const p1C = pageFileText(
      labelledPayload(
        {
          dev: "devC",
          page: "p1",
          rev: 1,
          vv: { devB: 2, devC: 1 },
          strokes: [],
          tomb: [{ id: "devA.1", d: "devB.2", l: "strokes" }],
        },
        [],
      ),
    );

    // Later B drops devA.1 and p1.devA.md arrives with original d: "devA.1".
    const loaded = readDevicePagesNotebook(
      payload,
      new Map([
        ["p1.devA.md", p1A],
        ["p1.devC.md", p1C],
      ]),
    );
    expect(loaded.doc.pages[0].strokes).toEqual([]);
    void p1B;
  });

  it("writes explicit tombstones for own erased elements and preserves them while syncing", () => {
    const legacy = makeDoc(["p1"]);
    const clockA = new DotClock("ipad1111");
    const writerA = DevicePagesWriter.fresh("ipad1111", clockA, legacy);
    const doc = makeDoc(["p1"]);
    doc.pages[0].strokes.push(makeStroke("ipad1111.1"));
    writerA.save(doc, new Set(["p1"]));
    writerA.commit();

    // Erase own stroke.
    doc.pages[0].strokes = [];
    const writes = writerA.save(doc, new Set(["p1"]));
    const p1 = writes.find((w) => w.name === pageFileName("p1", "ipad1111"))!;
    const parsed = readPageFile(p1.text, "ipad1111");
    expect(typeof parsed).toBe("object");
    if (typeof parsed === "object") {
      expect(parsed.tomb.some((t) => t.id === "ipad1111.1")).toBe(true);
    }
  });
});
