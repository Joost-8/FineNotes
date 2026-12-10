/**
 * `src/model/board-spots.ts` — bookmarks on a board that remember their spot
 * (FineNotes#440). The command (one undo step each way, undoing to an
 * identical document), ids, the loader, which spot the view shows, the
 * preview's box; then the file: a round trip, a file from before spots, what
 * an older reader sees, a board growing, and two devices' spots joined in
 * the per-device layout.
 */

import { describe, expect, it } from "vitest";
import { BOARD_BLOCK, GrowBoard, boardDrawing, newBoardPage } from "../../src/model/board";
import {
  SPOT_PREVIEW_PANE,
  SetBoardSpot,
  hasBookmark,
  nextSpotId,
  normalizeSpots,
  readStartBookmark,
  spotBox,
  spotInView,
  storedBookmark,
} from "../../src/model/board-spots";
import { type InkDocument, type Page, blankPage, emptyDocument } from "../../src/model/document";
import { DotClock, attachDotClock } from "../../src/model/dot-ids";
import { decodeDocument, encodeDocument, payloadFeatures } from "../../src/model/serialize";
import { inflateFromBase64 } from "../../src/model/compress";
import { needsNewerReader, readPayloadLabel } from "../../src/model/format-features";
import { DevicePagesWriter, legacyPayload } from "../../src/model/device-pages-writer";
import { readDevicePagesNotebook, pagePayloadOf } from "../../src/model/device-pages";
import { duplicatePageAfter } from "../../src/model/page-commands";
import { pageForClipboard } from "../../src/model/page-clipboard";
import { prepareTransfer } from "../../src/model/page-transfer";
import { WRITING_SCALE } from "../../src/model/units";

/** A notebook of one page and one board among its pages. */
function notebookWithBoard(): InkDocument {
  const doc = emptyDocument(1024);
  doc.pages = [blankPage("p1"), newBoardPage("p2", undefined, true)];
  return doc;
}

const board = (doc: InkDocument): Page => doc.pages[1];

/** The stored JSON of `doc`, unpacked from its payload. */
function storedOf(doc: InkDocument): { pages: Array<Record<string, unknown>> } {
  const payload = encodeDocument(doc);
  return JSON.parse(inflateFromBase64(payload.slice(payload.indexOf(":") + 1))) as {
    pages: Array<Record<string, unknown>>;
  };
}

describe("SetBoardSpot", () => {
  it("adds a spot as one step, and undoes to an identical document", () => {
    const doc = notebookWithBoard();
    const before = JSON.stringify(doc);
    const add = new SetBoardSpot(board(doc), "bs1", { x: 2800, y: 3100, zoom: 0.5 });
    add.apply(doc);
    expect(board(doc).spots).toEqual([{ id: "bs1", x: 2800, y: 3100, zoom: 0.5 }]);
    expect(hasBookmark(board(doc))).toBe(true);
    // The start is not bookmarked by a spot.
    expect(board(doc).bookmarked).toBeUndefined();
    add.invert(doc);
    expect(JSON.stringify(doc)).toBe(before);
    expect(hasBookmark(board(doc))).toBe(false);
  });

  it("takes one spot off and keeps the others in their order; undo puts it back where it was", () => {
    const doc = notebookWithBoard();
    for (const [id, x] of [
      ["bs1", 100],
      ["bs2", 200],
      ["bs3", 300],
    ] as const) {
      new SetBoardSpot(board(doc), id, { x, y: 50, zoom: 1 }).apply(doc);
    }
    const before = JSON.stringify(doc);
    const remove = new SetBoardSpot(board(doc), "bs2", null);
    remove.apply(doc);
    expect(board(doc).spots?.map((s) => s.id)).toEqual(["bs1", "bs3"]);
    remove.invert(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("leaves no empty list behind, and refuses a view that is no view", () => {
    const doc = notebookWithBoard();
    const add = new SetBoardSpot(board(doc), "bs1", { x: 1, y: 2, zoom: 1 });
    add.apply(doc);
    new SetBoardSpot(board(doc), "bs1", null).apply(doc);
    expect("spots" in board(doc)).toBe(false);
    const before = JSON.stringify(doc);
    new SetBoardSpot(board(doc), "bs2", { x: Number.NaN, y: 0, zoom: 1 }).apply(doc);
    new SetBoardSpot(board(doc), "bs3", { x: 0, y: 0, zoom: 0 }).apply(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("does nothing to a page no longer in the notebook", () => {
    const doc = notebookWithBoard();
    const gone = board(doc);
    doc.pages.pop();
    const add = new SetBoardSpot(gone, "bs1", { x: 1, y: 2, zoom: 1 });
    add.apply(doc);
    expect(gone.spots).toBeUndefined();
  });
});

describe("spot ids", () => {
  it("count on from the highest bs<N> in the notebook", () => {
    const doc = notebookWithBoard();
    expect(nextSpotId(doc)).toBe("bs1");
    board(doc).spots = [{ id: "bs4", x: 0, y: 0, zoom: 1 }];
    expect(nextSpotId(doc)).toBe("bs5");
  });

  it("are dots in a notebook kept as page files", () => {
    const doc = notebookWithBoard();
    attachDotClock(doc, new DotClock("aaaa1111"));
    expect(nextSpotId(doc)).toBe("aaaa1111.1");
  });
});

describe("normalizeSpots", () => {
  it("keeps whole spots and drops anything else, never mending it", () => {
    const seen = new Set<string>();
    const kept = normalizeSpots(
      [
        { id: "bs1", x: 10, y: 20, zoom: 0.4 },
        { id: "bs1", x: 11, y: 21, zoom: 0.4 }, // the same id again
        { id: "", x: 0, y: 0, zoom: 1 },
        { id: "bs2", x: null, y: 0, zoom: 1 },
        { id: "bs3", x: 0, y: 0, zoom: 0 },
        { id: "bs4", x: 0, y: 0, zoom: -2 },
        { id: "bs5", x: 0, y: 0 },
        "bs6",
        null,
      ],
      seen,
    );
    expect(kept).toEqual([{ id: "bs1", x: 10, y: 20, zoom: 0.4 }]);
    expect(normalizeSpots("nonsense", seen)).toEqual([]);
    // An id seen on another page is not taken twice.
    expect(normalizeSpots([{ id: "bs1", x: 1, y: 1, zoom: 1 }], seen)).toEqual([]);
  });
});

describe("the spot the view shows", () => {
  // The part of the board on screen, page px.
  const pane = { w: 1000 / WRITING_SCALE, h: 800 / WRITING_SCALE };
  const spots = [
    { id: "bs1", x: 1000, y: 1000, zoom: 1 },
    { id: "bs2", x: 1040, y: 1000, zoom: 1 },
    { id: "bs3", x: 1000, y: 1000, zoom: 0.25 },
  ];

  it("is the nearest spot at about the view's zoom, within a quarter of its shorter side", () => {
    expect(spotInView(spots, { x: 1030, y: 1000, zoom: 1 }, pane)?.id).toBe("bs2");
    expect(spotInView(spots, { x: 1000, y: 1000, zoom: 1.1 }, pane)?.id).toBe("bs1");
    // A quarter of 800 CSS px at the writing size, in page px.
    const reach = 200 / WRITING_SCALE;
    expect(spotInView(spots, { x: 1040 + reach - 1, y: 1000, zoom: 1 }, pane)?.id).toBe("bs2");
    expect(spotInView(spots, { x: 1040 + reach + 1, y: 1000, zoom: 1 }, pane)).toBeUndefined();
  });

  it("is none at another zoom, or with no spots", () => {
    expect(spotInView(spots, { x: 1000, y: 1000, zoom: 0.5 }, pane)).toBeUndefined();
    expect(spotInView(spots, { x: 1000, y: 1000, zoom: 0.26 }, pane)?.id).toBe("bs3");
    expect(spotInView(undefined, { x: 0, y: 0, zoom: 1 }, pane)).toBeUndefined();
  });
});

describe("a spot's preview", () => {
  const geometry = { width: 5600, height: 5600 };

  it("shows what an iPad's view held, centred on the spot", () => {
    const box = spotBox({ x: 2800, y: 2800, zoom: 0.5 }, geometry);
    expect(box.width).toBeCloseTo(SPOT_PREVIEW_PANE.w / (WRITING_SCALE * 0.5));
    expect(box.height).toBeCloseTo(SPOT_PREVIEW_PANE.h / (WRITING_SCALE * 0.5));
    expect(box.x + box.width / 2).toBeCloseTo(2800);
    expect(box.y + box.height / 2).toBeCloseTo(2800);
  });

  it("stays on the page at an edge, and is cut to the page when the view is wider", () => {
    const corner = spotBox({ x: 0, y: 0, zoom: 1 }, geometry);
    expect(corner.x).toBe(0);
    expect(corner.y).toBe(0);
    const far = spotBox({ x: 5600, y: 5600, zoom: 1 }, geometry);
    expect(far.x + far.width).toBeCloseTo(5600);
    const wide = spotBox({ x: 2800, y: 2800, zoom: 0.01 }, geometry);
    expect(wide).toEqual({ x: 0, y: 0, width: 5600, height: 5600 });
  });
});

describe("a board growing left or up", () => {
  it("moves its spots with what they showed, and undo puts them back", () => {
    const doc = notebookWithBoard();
    board(doc).spots = [{ id: "bs1", x: 300, y: 400, zoom: 1 }];
    const grow = new GrowBoard("p2", { left: 1, top: 2, right: 0, bottom: 0 });
    const before = JSON.stringify(doc);
    grow.apply(doc);
    expect(board(doc).spots?.[0]).toMatchObject({ x: 300 + BOARD_BLOCK, y: 400 + 2 * BOARD_BLOCK });
    grow.invert(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("cut out for export, keeps its spots on the same ink", () => {
    const doc = notebookWithBoard();
    board(doc).spots = [{ id: "bs1", x: 3000, y: 3000, zoom: 1 }];
    const cut = boardDrawing(board(doc), { x: 2800, y: 2800, width: 1000, height: 1000 });
    expect(cut.spots?.[0]).toMatchObject({ x: 200, y: 200 });
    expect(board(doc).spots?.[0]).toMatchObject({ x: 3000, y: 3000 });
  });
});

describe("a copy of a board", () => {
  it("starts without the original's spots, as without its bookmark", () => {
    const doc = notebookWithBoard();
    board(doc).spots = [{ id: "bs1", x: 1, y: 2, zoom: 1 }];
    board(doc).bookmarked = true;
    expect(pageForClipboard(board(doc)).spots).toBeUndefined();
    const copy = duplicatePageAfter(doc, 1)?.page;
    expect(copy?.board).toBe(true);
    expect(copy?.spots).toBeUndefined();
    expect(copy?.bookmarked).toBeUndefined();
  });

  it("moved to another notebook keeps its spots under ids that notebook has not used", () => {
    const from = notebookWithBoard();
    board(from).spots = [
      { id: "bs1", x: 1, y: 2, zoom: 1 },
      { id: "bs2", x: 3, y: 4, zoom: 2 },
    ];
    const to = notebookWithBoard();
    board(to).spots = [{ id: "bs1", x: 9, y: 9, zoom: 1 }];
    const [moved] = prepareTransfer([board(from)], to);
    expect(moved.spots).toEqual([
      { id: "bs2", x: 1, y: 2, zoom: 1 },
      { id: "bs3", x: 3, y: 4, zoom: 2 },
    ]);
    // Read back, none is dropped as a repeat.
    to.pages.push(moved);
    const read = decodeDocument(encodeDocument(to));
    expect(read.pages.flatMap((p) => p.spots ?? []).map((s) => s.id)).toEqual([
      "bs1",
      "bs2",
      "bs3",
    ]);
  });
});

describe("spots in the file", () => {
  it("come back as they went, with the start bookmark apart from them", () => {
    const doc = notebookWithBoard();
    board(doc).spots = [
      { id: "bs1", x: 100.5, y: 200.25, zoom: 0.5 },
      { id: "bs2", x: 3000, y: 2000, zoom: 2 },
    ];
    const back = decodeDocument(encodeDocument(doc));
    expect(back.pages[1].spots).toEqual(board(doc).spots);
    expect(back.pages[1].bookmarked).toBeUndefined();
    board(doc).bookmarked = true;
    expect(decodeDocument(encodeDocument(doc)).pages[1].bookmarked).toBe(true);
  });

  it("are written beside a plain bookmark flag, which an older reader shows", () => {
    const doc = notebookWithBoard();
    board(doc).spots = [{ id: "bs1", x: 1, y: 2, zoom: 1 }];
    const stored = storedOf(doc).pages[1];
    // What every reader since bookmarks has taken as bookmarked: a literal `true`.
    expect(stored.bookmarked).toBe(true);
    expect(stored.spotsOnly).toBe(true);
    board(doc).bookmarked = true;
    expect(storedOf(doc).pages[1]).toMatchObject({ bookmarked: true });
    expect("spotsOnly" in storedOf(doc).pages[1]).toBe(false);
    // A board without spots, or a page, is written as before.
    expect(storedBookmark({})).toEqual({});
    expect(storedBookmark({ bookmarked: true })).toEqual({ bookmarked: true });
  });

  it("label the whole notebook, so an older build holds it read-only instead of dropping them", () => {
    const doc = notebookWithBoard();
    expect(payloadFeatures(encodeDocument(doc))).not.toContain("spots");
    board(doc).spots = [{ id: "bs1", x: 1, y: 2, zoom: 1 }];
    const payload = encodeDocument(doc);
    expect(payloadFeatures(payload)).toContain("spots");
    const label = readPayloadLabel(payload.slice(0, payload.indexOf(":")));
    expect(label).toMatchObject({ features: ["boards", "spots"] });
    // A label naming a feature a build lacks is "from a newer FineNotes" to it.
    expect(needsNewerReader(payload.replace("+spots", "+spots-from-the-future"))).toBe(true);
  });

  it("read a board bookmarked before spots as its start, as it always was", () => {
    // A notebook from 3.0: the board flagged, nothing else.
    const doc = notebookWithBoard();
    board(doc).bookmarked = true;
    expect("spotsOnly" in storedOf(doc).pages[1]).toBe(false);
    const back = decodeDocument(encodeDocument(decodeDocument(encodeDocument(doc))));
    expect(back.pages[1].bookmarked).toBe(true);
    expect(back.pages[1].spots).toBeUndefined();
  });

  it("take a flag as the start whenever no spot is left beside it", () => {
    expect(readStartBookmark({ bookmarked: true, spotsOnly: true }, 2)).toBe(false);
    // An older build dropped the spots and kept the flag it saw: the start, then.
    expect(readStartBookmark({ bookmarked: true, spotsOnly: true }, 0)).toBe(true);
    expect(readStartBookmark({ bookmarked: true }, 2)).toBe(true);
    expect(readStartBookmark({ bookmarked: "yes" }, 0)).toBe(false);
  });
});

// --- The per-device layout ----------------------------------------------------

const A = "aaaa1111";
const B = "bbbb2222";

/** One device's copy of the notebook's page folder, open, with its writer. */
class Device {
  folder = new Map<string, string>();
  doc!: InkDocument;
  writer!: DevicePagesWriter;
  private readonly clock: DotClock;

  constructor(
    readonly id: string,
    readonly payload: string,
  ) {
    this.clock = new DotClock(id);
  }

  open(): this {
    const load = readDevicePagesNotebook(this.payload, this.folder);
    this.doc = load.doc;
    attachDotClock(this.doc, this.clock);
    this.writer = DevicePagesWriter.fromRead(
      this.id,
      this.clock,
      this.doc,
      load.sources,
      load.union,
    );
    return this;
  }

  save(): Array<{ name: string; text: string }> {
    const writes = this.writer.save(this.doc);
    for (const write of writes) this.folder.set(write.name, write.text);
    return writes;
  }

  pull(other: Device): this {
    for (const [name, text] of other.folder) this.folder.set(name, text);
    return this;
  }

  spot(x: number): void {
    const page = this.doc.pages[1];
    new SetBoardSpot(page, nextSpotId(this.doc), { x, y: 100, zoom: 1 }).apply(this.doc);
  }
}

function twoDevices(): [Device, Device] {
  const payload = legacyPayload(notebookWithBoard(), "n7k2q9ab");
  return [new Device(A, payload).open(), new Device(B, payload).open()];
}

describe("spots in a notebook kept as page files", () => {
  it("are written to the board's page file of the device that made them, labelled", () => {
    const [a] = twoDevices();
    a.spot(500);
    const writes = a.save();
    const file = writes.find((w) => w.name.startsWith("p2."));
    expect(file).toBeDefined();
    const payload = pagePayloadOf(file?.text ?? "") ?? "";
    expect(payloadFeatures(payload)).toContain("spots");
    // Read back, the spot is there and the start is still not bookmarked.
    a.open();
    expect(a.doc.pages[1].spots).toEqual([{ id: `${A}.1`, x: 500, y: 100, zoom: 1 }]);
    expect(a.doc.pages[1].bookmarked).toBeUndefined();
  });

  it("hold the notebook for a build that does not know them, rather than let it rewrite them away", () => {
    // An older build on the device that made a spot would rewrite its own page
    // file without it, and the join takes that as the device's word. To such a
    // build the label is a feature it lacks: the file is from a newer FineNotes,
    // and a notebook with one is still syncing, which nothing writes.
    const [a] = twoDevices();
    a.spot(500);
    a.save();
    const older = new Map(
      [...a.folder].map(([name, text]) => [
        name,
        text.replace(/\+spots/g, "+spots-from-the-future"),
      ]),
    );
    const load = readDevicePagesNotebook(a.payload, older);
    expect(load.newer.some((name) => name.startsWith("p2."))).toBe(true);
    expect(load.syncing).toBe(true);
  });

  it("from two devices at once are both kept", () => {
    const [a, b] = twoDevices();
    a.spot(500);
    b.spot(900);
    a.save();
    b.save();
    a.pull(b).open();
    b.pull(a).open();
    const ids = (d: Device) => d.doc.pages[1].spots?.map((s) => s.id).sort();
    expect(ids(a)).toEqual([`${A}.1`, `${B}.1`]);
    expect(ids(b)).toEqual(ids(a));
  });

  it("survive a device that opened before they arrived writing the board", () => {
    // B opened before A's spot reached it. It writes on the board and
    // bookmarks its start.
    const [a, b] = twoDevices();
    a.spot(500);
    a.save();
    b.doc.pages[1].strokes.push({
      id: `${B}.9`,
      tool: "pen",
      color: "#1a1a1a",
      size: 3,
      pts: [10, 20, 0.5, 30, 40, 0.5],
    } as never);
    b.doc.pages[1].bookmarked = true;
    b.save();
    b.pull(a).open();
    expect(b.doc.pages[1].spots?.map((s) => s.id)).toEqual([`${A}.1`]);
    expect(b.doc.pages[1].strokes.map((s) => s.id)).toEqual([`${B}.9`]);
    // B bookmarked the start itself, beside A's spot.
    expect(b.doc.pages[1].bookmarked).toBe(true);
  });

  it("keep a start bookmark taken on another device after the spot (one register, not two)", () => {
    const [a, b] = twoDevices();
    a.spot(500);
    a.save();
    // B has A's spot, then bookmarks the start beside it.
    b.pull(a).open();
    b.doc.pages[1].bookmarked = true;
    b.save();
    a.pull(b).open();
    expect(a.doc.pages[1].bookmarked).toBe(true);
    expect(a.doc.pages[1].spots?.map((s) => s.id)).toEqual([`${A}.1`]);
  });

  it("taken off on one device are gone on the other once synced", () => {
    const [a, b] = twoDevices();
    a.spot(500);
    a.save();
    b.pull(a).open();
    const id = b.doc.pages[1].spots?.[0].id ?? "";
    new SetBoardSpot(b.doc.pages[1], id, null).apply(b.doc);
    b.save();
    a.pull(b).open();
    expect(a.doc.pages[1].spots).toBeUndefined();
    expect(hasBookmark(a.doc.pages[1])).toBe(false);
  });
});
