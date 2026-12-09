import { describe, expect, it } from "vitest";
import { blankPage, emptyDocument, type InkDocument, type Stroke } from "../../src/model/document";
import { DotClock } from "../../src/model/dot-ids";
import {
  DevicePagesWriter,
  legacyPayload,
  pageFileName,
} from "../../src/model/device-pages-writer";
import { readDevicePagesNotebook } from "../../src/model/device-pages";
import { dirtyAfterSave, hasDirtyPages, mergeUnsavedOntoLoad } from "../../src/model/session-merge";
import {
  directChildName,
  emptyOpenRetryDelay,
  normalizeVaultPathKey,
  shouldDistrustEmptyOpen,
} from "../../src/model/empty-open";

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

describe("DevicePagesWriter commit-after-write & unwritten()", () => {
  it("never advertises a failed page write in _meta and retries it even on a narrow changed set", () => {
    const legacy = makeDoc(["p1"]);
    const clock = new DotClock("ipad1111");
    const writer = DevicePagesWriter.fresh("ipad1111", clock, legacy);

    // User adds page p26 and draws a stroke on it.
    const doc = makeDoc(["p1", "p26"]);
    doc.pages[1].strokes.push(makeStroke("ipad1111.1"));

    const first = writer.save(doc, new Set(["p26"]));
    expect(first.map((w) => w.name)).toContain(pageFileName("p26", "ipad1111"));

    // Simulate transient write failure on p26 before any file landed.
    writer.unwritten(new Set());

    // Next save only mentions p1 (e.g. user moved on to p1 or closed).
    doc.pages[0].strokes.push(makeStroke("ipad1111.2"));
    const second = writer.save(doc, new Set(["p1"]));
    const names = second.map((w) => w.name);
    expect(names).toContain(pageFileName("p26", "ipad1111"));
    expect(names).toContain(pageFileName("p1", "ipad1111"));
    expect(names[names.length - 1]).toBe("_meta.ipad1111.md");

    // Verify all files in second batch read back cleanly with zero missing/stale pages.
    const files = new Map(second.map((w) => [w.name, w.text]));
    const loaded = readDevicePagesNotebook(legacyPayload(legacy, "abcd1234"), files);
    expect(loaded.missing).toEqual([]);
    expect(loaded.stale).toEqual([]);
  });

  it("commits files that landed before a partial failure and rolls back only the failed one", () => {
    const legacy = makeDoc(["p1", "p2"]);
    const clock = new DotClock("ipad1111");
    const writer = DevicePagesWriter.fresh("ipad1111", clock, legacy);

    const doc = makeDoc(["p1", "p2"]);
    doc.pages[0].strokes.push(makeStroke("ipad1111.1"));
    doc.pages[1].strokes.push(makeStroke("ipad1111.2"));

    const first = writer.save(doc, new Set(["p1", "p2"]));
    const p1Name = pageFileName("p1", "ipad1111");
    const p2Name = pageFileName("p2", "ipad1111");
    expect(first.map((w) => w.name)).toEqual([p1Name, p2Name, "_meta.ipad1111.md"]);

    // p1 succeeded, p2 failed.
    writer.unwritten(new Set([p1Name]));

    // Next save with empty changed set still retries p2 and writes _meta, without rewriting p1.
    const retry = writer.save(doc, new Set());
    expect(retry.map((w) => w.name)).toEqual([p2Name, "_meta.ipad1111.md"]);
  });
});

describe("session-merge", () => {
  it("merges unsaved local strokes onto a freshly loaded remote document", () => {
    const base = makeDoc(["p1"]);
    const local = makeDoc(["p1"]);
    local.pages[0].strokes.push(makeStroke("ipad.1", 10));
    const loaded = makeDoc(["p1"]);
    loaded.pages[0].strokes.push(makeStroke("mac.1", 50));

    const merged = mergeUnsavedOntoLoad(base, local, loaded);
    const ids = merged.doc.pages[0].strokes.map((s) => s.id).sort();
    expect(ids).toEqual(["ipad.1", "mac.1"]);
    expect(merged.dirtyPages).toEqual(["p1"]);
  });

  it("preserves failed pages in dirtyAfterSave and clears succeeded ones", () => {
    const pending = new Set(["p2"]);
    const attempted = new Set(["p1"]);
    expect([...(dirtyAfterSave(pending, attempted, true) ?? [])]).toEqual(["p2"]);
    expect([...(dirtyAfterSave(pending, attempted, false) ?? [])].sort()).toEqual(["p1", "p2"]);
    expect(dirtyAfterSave(pending, null, false)).toBeNull();
    expect(hasDirtyPages(null)).toBe(true);
    expect(hasDirtyPages(new Set())).toBe(false);
    expect(hasDirtyPages(new Set(["p1"]))).toBe(true);
  });
});

describe("empty-open", () => {
  it("distrusts 0-byte opens unless justCreated and no sibling Pages", () => {
    expect(shouldDistrustEmptyOpen({ text: "", bytesOnDisk: 0, justCreated: false })).toBe(true);
    expect(shouldDistrustEmptyOpen({ text: "", bytesOnDisk: 0, justCreated: true })).toBe(false);
    expect(
      shouldDistrustEmptyOpen({
        text: "",
        bytesOnDisk: 0,
        justCreated: true,
        hasSiblingPages: true,
      }),
    ).toBe(true);
    expect(shouldDistrustEmptyOpen({ text: "hello", bytesOnDisk: 0, justCreated: false })).toBe(
      false,
    );
  });

  it("provides bounded retry delays and NFC/case-insensitive child matching", () => {
    expect(emptyOpenRetryDelay(0)).toBe(1000);
    expect(emptyOpenRetryDelay(1)).toBe(3000);
    expect(emptyOpenRetryDelay(2)).toBe(10000);
    expect(emptyOpenRetryDelay(3)).toBeNull();

    const nfd = "Cafe\u0301/Pages/abc12345";
    const nfc = "Caf\u00e9/pages/abc12345/p1.ipad1111.md";
    expect(normalizeVaultPathKey(nfd)).toBe(normalizeVaultPathKey("Caf\u00e9/Pages/abc12345"));
    expect(directChildName(nfd, nfc)).toBe("p1.ipad1111.md");
    expect(directChildName(nfd, "Other/Pages/abc12345/p1.ipad1111.md")).toBeNull();
  });
});
