/**
 * A page whose file another device wrote has not arrived (FineNotes#450):
 * the notebook stays editable, that page is marked, and what this device
 * writes meanwhile, on that page or around it, joins the file once it
 * arrives, in place, with nothing of either device's lost.
 */
import { describe, expect, it } from "vitest";
import {
  DevicePagesWriter,
  legacyPayload,
  pageFileName,
} from "../../src/model/device-pages-writer";
import { type DevicePagesLoad, readDevicePagesNotebook } from "../../src/model/device-pages";
import { capVector, syncHold, unseenCaps } from "../../src/model/device-pages-hold";
import { DotClock, attachDotClock, mintedId } from "../../src/model/dot-ids";
import { type InkDocument, type Stroke, blankPage, emptyDocument } from "../../src/model/document";
import { attachPdf } from "../../src/model/beside-pdfs";

function stroke(doc: InkDocument, x = 10): Stroke {
  return {
    id: mintedId(doc) ?? "no-clock",
    tool: "pen",
    color: "#1a1a1a",
    size: 3,
    pts: [x, 20, 0.5, x + 20, 40, 0.5],
  } as Stroke;
}

/** One device's copy of the page folder, the notebook open from it, and its writer. */
class Device {
  folder = new Map<string, string>();
  doc!: InkDocument;
  writer!: DevicePagesWriter;
  load!: DevicePagesLoad;
  private readonly clock: DotClock;

  constructor(
    readonly id: string,
    readonly payload: string,
  ) {
    this.clock = new DotClock(id);
  }

  open(): this {
    this.load = readDevicePagesNotebook(this.payload, this.folder);
    this.doc = this.load.doc;
    attachDotClock(this.doc, this.clock);
    this.writer = DevicePagesWriter.fromRead(
      this.id,
      this.clock,
      this.doc,
      this.load.sources,
      this.load.union,
    );
    return this;
  }

  get hold() {
    return syncHold(this.load, this.id);
  }

  save(): string[] {
    const writes = this.writer.save(this.doc);
    for (const write of writes) this.folder.set(write.name, write.text);
    return writes.map((write) => write.name);
  }

  /** `other`'s files come here (a sync), all but `except` and its copies of this device's own. */
  pull(other: Device, except: readonly string[] = []): this {
    for (const [name, text] of other.folder) {
      if (except.includes(name) || name.includes(`.${this.id}.`)) continue;
      this.folder.set(name, text);
    }
    return this;
  }

  pageIds(): string[] {
    return this.doc.pages.map((page) => page.id);
  }

  ids(pageId: string): string[] {
    return (this.doc.pages.find((page) => page.id === pageId)?.strokes ?? []).map((s) => s.id);
  }
}

const IPAD = "ipad1111";
const DESK = "desk2222";

/** A notebook of two pages on both devices; the iPad adds page p3 with ink and saves. */
function iPadAddsAPage(): { ipad: Device; desk: Device; lateFile: string } {
  const doc = emptyDocument(1024);
  doc.pages = [blankPage("p1"), blankPage("p2")];
  const payload = legacyPayload(doc, "n7k2q9ab");
  const ipad = new Device(IPAD, payload).open();
  const desk = new Device(DESK, payload).open();
  ipad.doc.pages.push(blankPage("p3"));
  ipad.doc.pages[2].strokes.push(stroke(ipad.doc), stroke(ipad.doc, 80));
  ipad.doc.pages[0].strokes.push(stroke(ipad.doc));
  ipad.save();
  return { ipad, desk, lateFile: pageFileName("p3", IPAD) };
}

describe("a page whose file has not arrived (FineNotes#450)", () => {
  it("leaves the notebook editable and marks only that page", () => {
    const { ipad, desk, lateFile } = iPadAddsAPage();
    desk.pull(ipad, [lateFile]).open();
    // As on the reporter's desktop: the page is there, in its place, blank.
    expect(desk.load.syncing).toBe(true);
    expect(desk.load.missing).toEqual(["p3"]);
    expect(desk.pageIds()).toEqual(["p1", "p2", "p3"]);
    expect(desk.ids("p3")).toEqual([]);
    expect(desk.ids("p1")).toEqual(ipad.ids("p1"));
    expect(desk.hold).toEqual({ locked: false, arriving: ["p3"] });
  });

  it("joins ink written on the page meanwhile with the iPad's, once its file arrives", () => {
    const { ipad, desk, lateFile } = iPadAddsAPage();
    desk.pull(ipad, [lateFile]).open();
    desk.doc.pages[2].strokes.push(stroke(desk.doc, 300));
    desk.doc.pages[0].strokes.push(stroke(desk.doc, 300));
    const written = desk.save();
    // Only the desktop's own files.
    expect(written.every((name) => name.includes(DESK))).toBe(true);
    const deskOnP3 = desk.ids("p3");
    expect(deskOnP3).toHaveLength(1);

    // The file arrives on the desktop: both devices' ink, in its place.
    desk.pull(ipad).open();
    expect(desk.load.syncing).toBe(false);
    expect(desk.hold).toEqual({ locked: false, arriving: [] });
    expect(desk.pageIds()).toEqual(["p1", "p2", "p3"]);
    expect(desk.ids("p3").sort()).toEqual([...ipad.ids("p3"), ...deskOnP3].sort());
    expect(desk.ids("p3")).toHaveLength(3);
    expect(desk.ids("p1")).toHaveLength(2);

    // And the iPad, given the desktop's files, shows the same.
    ipad.pull(desk).open();
    expect(ipad.load.syncing).toBe(false);
    expect(ipad.pageIds()).toEqual(desk.pageIds());
    expect(ipad.ids("p3").sort()).toEqual(desk.ids("p3").sort());
    expect(ipad.ids("p1").sort()).toEqual(desk.ids("p1").sort());
  });

  it("never drops, moves or re-files the page in the desktop's meta while it is missing", () => {
    const { ipad, desk, lateFile } = iPadAddsAPage();
    desk.pull(ipad, [lateFile]).open();
    // Saves that touch other pages, and a page added after the missing one.
    desk.doc.pages[1].strokes.push(stroke(desk.doc));
    desk.save();
    desk.doc.pages.push(blankPage("p4"));
    desk.save();
    desk.open();
    expect(desk.pageIds()).toEqual(["p1", "p2", "p3", "p4"]);
    // The desktop's meta claims nothing of p3: no entry (no place, no fields, not gone), no file.
    const meta = desk.load.sources.metas.find((m) => m.device === DESK);
    expect(meta?.pages.some((entry) => entry.id === "p3")).toBe(false);
    expect(meta?.files.p3).toBeUndefined();

    // Once everything is everywhere, both devices agree on the order and the iPad's ink.
    desk.pull(ipad).open();
    ipad.pull(desk).open();
    expect(desk.pageIds()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(ipad.pageIds()).toEqual(desk.pageIds());
    expect(desk.ids("p3")).toEqual(ipad.ids("p3"));
    expect(desk.ids("p3")).toHaveLength(2);
  });

  it("keeps the iPad's later changes to the page too, made after the desktop wrote on it", () => {
    const { ipad, desk, lateFile } = iPadAddsAPage();
    desk.pull(ipad, [lateFile]).open();
    desk.doc.pages[2].strokes.push(stroke(desk.doc, 300));
    desk.save();
    // The iPad, which never saw the desktop's stroke, erases one of its own and adds one.
    ipad.doc.pages[2].strokes.shift();
    ipad.doc.pages[2].strokes.push(stroke(ipad.doc, 500));
    ipad.save();
    desk.pull(ipad).open();
    ipad.pull(desk).open();
    expect(desk.ids("p3").sort()).toEqual(ipad.ids("p3").sort());
    expect(desk.ids("p3")).toHaveLength(3);
  });

  it("does not mark a PDF tab's or the notebook's own made-up page, and does not lock for one", () => {
    const doc = emptyDocument(1024);
    doc.pages = [blankPage("p1")];
    const payload = legacyPayload(doc, "n7k2q9ab");
    const ipad = new Device(IPAD, payload).open();
    attachPdf(ipad.doc, "Slides.pdf", [[600, 800, 2]]);
    const written = ipad.save();
    const made = written.find((name) => name.startsWith("~") || name.startsWith("page-"));
    expect(made).toBeDefined();
    const desk = new Device(DESK, payload).pull(ipad, [made as string]).open();
    expect(desk.load.missing.length).toBeGreaterThan(0);
    expect(desk.hold).toEqual({ locked: false, arriving: [] });
  });
});

const TAB = "tab33333";

/**
 * Page p1 holds a legacy stroke, one the desktop drew and one a third device
 * drew, on every device. Then the iPad recolours all three red, in its first
 * file for p1.
 */
function iPadRecoloursP1(recolour: (s: Stroke) => boolean = () => true): {
  ipad: Device;
  desk: Device;
} {
  const doc = emptyDocument(1024);
  doc.pages = [blankPage("p1"), blankPage("p2")];
  doc.pages[0].strokes.push({
    id: "L1",
    tool: "pen",
    color: "#1a1a1a",
    size: 3,
    pts: [10, 20, 0.5, 30, 40, 0.5],
  } as Stroke);
  const payload = legacyPayload(doc, "n7k2q9ab");
  const ipad = new Device(IPAD, payload).open();
  const desk = new Device(DESK, payload).open();
  const tab = new Device(TAB, payload).open();
  desk.doc.pages[0].strokes.push(stroke(desk.doc, 100));
  desk.save();
  tab.doc.pages[0].strokes.push(stroke(tab.doc, 200));
  tab.save();
  for (const a of [ipad, desk, tab]) for (const b of [ipad, desk, tab]) if (a !== b) a.pull(b);
  for (const device of [ipad, desk, tab]) device.open();
  expect(ipad.ids("p1")).toHaveLength(3);
  for (const s of ipad.doc.pages[0].strokes) if (recolour(s)) s.color = "#ff0000";
  ipad.save();
  return { ipad, desk };
}

/** Each stroke on p1: id, colour and where it starts. */
function p1(device: Device): string[] {
  return (device.doc.pages.find((page) => page.id === "p1")?.strokes ?? [])
    .map((s) => `${s.id} ${s.color} ${s.pts[0]}`)
    .sort();
}

/**
 * The desktop edits p1 with `edit`, then every file reaches both devices.
 * `unseen`: the desktop has the iPad's meta, but not its file for p1 (#450).
 * Otherwise it has none of the iPad's change at all: two devices editing at once.
 */
function deskEditsP1(
  unseen: boolean,
  edit: (strokes: Stroke[]) => void,
  recolour?: (s: Stroke) => boolean,
): string[] {
  const { ipad, desk } = iPadRecoloursP1(recolour);
  if (unseen) {
    desk.pull(ipad, [pageFileName("p1", IPAD)]).open();
    expect(desk.hold).toEqual({ locked: false, arriving: ["p1"] });
  }
  // What the desktop shows of p1 is from before the recolour.
  expect(desk.doc.pages[0].strokes.every((s) => s.color === "#1a1a1a")).toBe(true);
  edit(desk.doc.pages[0].strokes);
  desk.save();
  desk.pull(ipad).open();
  ipad.pull(desk).open();
  expect(desk.load.syncing).toBe(false);
  expect(p1(ipad)).toEqual(p1(desk));
  return p1(desk);
}

describe("editing ink the page already shows, before its file arrives (FineNotes#450)", () => {
  it("an erase does not erase the iPad's unseen recolour, of legacy, own or a third device's ink", () => {
    const erased = deskEditsP1(true, (strokes) => strokes.splice(0));
    expect(erased).toHaveLength(3);
    expect(erased.every((line) => line.includes("#ff0000"))).toBe(true);
    // As when the two edits are made at once with every file in place.
    expect(erased).toEqual(deskEditsP1(false, (strokes) => strokes.splice(0)));
  });

  it("a move joins the iPad's unseen recolour as two edits made at once do", () => {
    const move = (strokes: Stroke[]) => {
      for (const s of strokes) s.pts = s.pts.map((v, i) => (i % 3 === 0 ? v + 500 : v));
    };
    const moved = deskEditsP1(true, move);
    expect(moved).toHaveLength(3);
    expect(moved).toEqual(deskEditsP1(false, move));
  });

  it("still erases what the iPad did not change", () => {
    // The iPad recolours the legacy stroke only.
    const left = deskEditsP1(
      true,
      (strokes) => strokes.splice(0),
      (s) => s.id === "L1",
    );
    expect(left).toEqual(["L1 #ff0000 10"]);
  });

  it("claims of a device whose file is missing only the versions the page shows", () => {
    const sources = {
      metas: [
        { device: IPAD, files: { p1: { rev: 1, hash: "h" } } },
        { device: TAB, files: { p1: { rev: 1, hash: "h" } } },
      ],
      pages: [{ device: TAB, page: "p1" }],
    } as unknown as Parameters<typeof unseenCaps>[0];
    const none = unseenCaps(sources, DESK, "p1", [undefined, `${DESK}.4`]);
    expect(none).toEqual(new Map([[IPAD, 0]]));
    expect(capVector({ [IPAD]: 9, [DESK]: 5, [TAB]: 7 }, none)).toEqual({ [DESK]: 5, [TAB]: 7 });
    const some = unseenCaps(sources, DESK, "p1", [`${IPAD}.3`, `${IPAD}.2`]);
    expect(capVector({ [IPAD]: 9 }, some)).toEqual({ [IPAD]: 3 });
    expect(unseenCaps(sources, DESK, "p2", [`${IPAD}.3`]).size).toBe(0);
  });
});

describe("what still holds the whole notebook (FineNotes#450)", () => {
  it("this device's own page file missing: its next write would replace it", () => {
    const { ipad, desk } = iPadAddsAPage();
    desk.pull(ipad).open();
    desk.doc.pages[0].strokes.push(stroke(desk.doc));
    desk.save();
    desk.folder.delete(pageFileName("p1", DESK));
    desk.open();
    expect(desk.load.missing).toEqual(["p1"]);
    expect(desk.hold.locked).toBe(true);
  });

  it("a page file older than its meta says", () => {
    const { ipad, desk } = iPadAddsAPage();
    desk.pull(ipad);
    const old = ipad.folder.get(pageFileName("p1", IPAD)) ?? "";
    ipad.doc.pages[0].strokes.push(stroke(ipad.doc, 60));
    ipad.save();
    desk.pull(ipad);
    desk.folder.set(pageFileName("p1", IPAD), old);
    desk.open();
    expect(desk.load.stale).toEqual(["p1"]);
    expect(desk.hold.locked).toBe(true);
  });

  it("a page file whose meta has not arrived", () => {
    const { ipad, desk } = iPadAddsAPage();
    desk.pull(ipad, [`_meta.${IPAD}.md`]).open();
    expect(desk.load.unlisted).toEqual(["p3"]);
    expect(desk.hold.locked).toBe(true);
  });

  it("a file that cannot be read, or one from a newer FineNotes", () => {
    const hold = (over: Partial<DevicePagesLoad>) =>
      syncHold(
        {
          stale: [],
          missing: [],
          unlisted: [],
          unreadable: [],
          newer: [],
          sources: { legacy: null, metas: [], pages: [] },
          ...over,
        },
        DESK,
      );
    expect(hold({}).locked).toBe(false);
    expect(hold({ unreadable: ["p1.x.md"] }).locked).toBe(true);
    expect(hold({ newer: ["p1.x.md"] }).locked).toBe(true);
  });
});
