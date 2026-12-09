import { describe, expect, it } from "vitest";
import { blankPage, emptyDocument, type InkDocument, type Stroke } from "../../src/model/document";
import { DotClock } from "../../src/model/dot-ids";
import { readDevicePagesNotebook } from "../../src/model/device-pages";
import {
  DevicePagesWriter,
  legacyPayload,
  movedNotebook,
} from "../../src/model/device-pages-writer";
import { encodeDocument } from "../../src/model/serialize";
import { mergeInk } from "../../src/model/note-merge";
import type { InkBlock } from "../../src/model/text-note";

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

describe("Step 6 hardening: migration ID, sticky ink union, field-level LWW, text-note vv", () => {
  it("derives the same migration notebook ID across macOS NFD, Windows NFC, and path casing", () => {
    const payload = encodeDocument(makeDoc(["p1"]));
    const macNfd = movedNotebook("Notes/Cafe\u0301.notebook.md", payload);
    const winNfc = movedNotebook("notes/caf\u00e9.notebook.md", payload);
    expect(macNfd).not.toBeNull();
    expect(macNfd?.id).toBe(winNfc?.id);
  });

  it("unions sticky.ink strokes when two devices concurrently write on the same sticky note", () => {
    const legacy = makeDoc(["p1"]);
    legacy.pages[0].images.push({
      id: "ipad.1",
      path: "",
      x: 10,
      y: 10,
      w: 200,
      h: 200,
      sticky: { color: "#fef08a" },
    });
    const payload = legacyPayload(legacy, "nb123456");

    const writerA = DevicePagesWriter.fresh("ipad1111", new DotClock("ipad1111"), legacy);
    const docA = makeDoc(["p1"]);
    docA.pages[0].images.push({ ...legacy.pages[0].images[0] });
    docA.pages[0].strokes.push({ ...makeStroke("ipad1111.2", 25), onSticky: "ipad.1" });
    const writesA = writerA.save(docA, new Set(["p1"]));

    const writerB = DevicePagesWriter.fresh("mac22222", new DotClock("mac22222"), legacy);
    const docB = makeDoc(["p1"]);
    docB.pages[0].images.push({ ...legacy.pages[0].images[0] });
    docB.pages[0].strokes.push({ ...makeStroke("mac22222.2", 65), onSticky: "ipad.1" });
    const writesB = writerB.save(docB, new Set(["p1"]));

    const files = new Map([...writesA, ...writesB].map((w) => [w.name, w.text]));
    const loaded = readDevicePagesNotebook(payload, files);
    const strokeIds = loaded.doc.pages[0].strokes.map((s) => s.id).sort();
    expect(strokeIds).toEqual(["ipad1111.2", "mac22222.2"]);
  });

  it("preserves concurrent bookmark and title edits on the same page via field-level clocks fc", () => {
    const legacy = makeDoc(["p1"]);
    const payload = legacyPayload(legacy, "nb123456");

    const writerA = DevicePagesWriter.fresh("ipad1111", new DotClock("ipad1111"), legacy);
    const docA = makeDoc(["p1"]);
    docA.pages[0].bookmarked = true;
    const writesA = writerA.save(docA, new Set(["p1"]));

    const writerB = DevicePagesWriter.fresh("mac22222", new DotClock("mac22222"), legacy);
    const docB = makeDoc(["p1"]);
    docB.pages[0].title = "Week 4";
    const writesB = writerB.save(docB, new Set(["p1"]));

    const files = new Map([...writesA, ...writesB].map((w) => [w.name, w.text]));
    const loaded = readDevicePagesNotebook(payload, files);
    expect(loaded.doc.pages[0].bookmarked).toBe(true);
    expect(loaded.doc.pages[0].title).toBe("Week 4");
  });

  it("keeps dot-identified base strokes in text-note mergeInk when theirsVv has not seen them", () => {
    const s1 = makeStroke("ipad1111.1", 10);
    const s2 = makeStroke("mac22222.1", 50);
    const base: InkBlock = { type: "ink", id: "b1", height: 200, strokes: [s1] };
    const mine: InkBlock = { type: "ink", id: "b1", height: 200, strokes: [s1] };
    // Stale copy from mac22222 that has never seen ipad1111.1 (vv has no ipad1111):
    const theirs: InkBlock = { type: "ink", id: "b1", height: 200, strokes: [s2] };

    const merged = mergeInk(base, mine, theirs, { mac22222: 1 });
    expect(merged.strokes.map((s) => s.id).sort()).toEqual(["ipad1111.1", "mac22222.1"]);
  });
});
