/**
 * The notebook view's automatic reading on the device (`readNextPageOnDevice`
 * in `src/view/ink-view.ts`) with the reading guard: a page is marked while
 * it is read, a page that fails is skipped until it changes, and nothing is
 * read while the guard has paused reading after a crash (FineNotes#22).
 */

import { beforeAll, describe, expect, it, vi } from "vitest";
import { type Page, type Stroke, blankPage } from "../../src/model/document";
import { type GuardStore, ReadingGuard } from "../../src/recognition/reading-guard";
import { ReadingStoppedError } from "../../src/recognition/hwr/page-run";
import { pageContentHash } from "../../src/recognition/page-transcripts";
import { WriteHold } from "../../src/view/write-hold";
import { WordCheckTimer } from "../../src/view/word-check-timer";
import type { InkView as InkViewClass } from "../../src/view/ink-view";

vi.mock("obsidian", () => import("./fake-obsidian"));

let InkView: typeof InkViewClass;

// The whole view loads here: under a full parallel run that can pass 10 s.
beforeAll(async () => {
  ({ InkView } = await import("../../src/view/ink-view"));
}, 60_000);

const ink = (id: string): Stroke => ({
  id,
  color: "#000",
  size: 2,
  tool: "pen",
  pts: [0, 0, 0.5, 10, 10, 0.5],
});

function pages(): Page[] {
  const list = [blankPage("p1"), blankPage("p2")];
  list[0].strokes = [ink("a")];
  list[1].strokes = [ink("b")];
  return list;
}

function storage(initial?: string): GuardStore & { value: string | undefined } {
  const s = {
    value: initial,
    load: (): unknown => s.value,
    save: (value: string): void => {
      s.value = value;
    },
  };
  return s;
}

const reading = { lines: [], segment: 0, wordGap: 1 };

/** A view without its DOM: the members the reading loop uses. */
function view(
  readPage: (
    strokes: unknown,
    keep: unknown,
    context: { signal?: AbortSignal },
  ) => Promise<unknown>,
  guard: ReadingGuard,
) {
  const doc = { pages: pages() };
  const members = {
    surface: { currentPage: 0 },
    doc,
    noteBody: "",
    file: { path: "A.notebook.md" },
    deviceRead: new Map<string, string>(),
    deviceBusy: false,
    checkedWords: new Map(),
    pageReadings: new Map(),
    penIsDown: false,
    readStop: new AbortController(),
    calcNotes: { penDown: vi.fn() },
    columnNotes: { penDown: vi.fn() },
    writeHold: new WriteHold(),
    quietTimer: 0,
    wordCheckWait: new WordCheckTimer(() => undefined),
    deviceTimer: 0,
    plugin: {
      readingGuard: guard,
      handwriting: { model: vi.fn(async () => ({})), readPage: vi.fn(readPage) },
      // The answers search shows in place of the reading (keepReading): none here.
      wordCheck: { shownOn: () => new Map<string, string>() },
    },
    writeTranscripts: vi.fn(),
    offerHandwrittenLinks: vi.fn(async () => {}),
    scheduleDeviceReading: vi.fn(),
  };
  const v = Object.create(InkView.prototype) as Record<string, unknown>;
  for (const [key, value] of Object.entries(members)) {
    Object.defineProperty(v, key, { value, writable: true, configurable: true });
  }
  const next = (): Promise<void> =>
    (v as unknown as { readNextPageOnDevice(): Promise<void> }).readNextPageOnDevice();
  return { v: v as typeof members & Record<string, unknown>, next };
}

describe("reading pages on the device", () => {
  it("marks the page while it is read, and lifts the mark after", async () => {
    const store = storage();
    let markedWhileReading: string | undefined;
    const { v, next } = view(
      async () => {
        markedWhileReading = store.value;
        return reading;
      },
      new ReadingGuard(store, "1"),
    );
    await next();
    expect(JSON.parse(markedWhileReading as string).reading).toMatchObject({
      path: "A.notebook.md",
      key: "p1",
      page: 1,
    });
    expect(JSON.parse(store.value as string).reading).toBeNull();
    expect(v.writeTranscripts).toHaveBeenCalledOnce();
    expect(v.deviceBusy).toBe(false);
  });

  it("skips a page whose reading failed, and goes on to the next", async () => {
    const store = storage();
    const guard = new ReadingGuard(store, "1");
    const read = vi.fn(async (): Promise<unknown> => {
      throw new Error("the recogniser did not answer within 180 s");
    });
    const { v, next } = view(read, guard);
    await next();
    expect(guard.skipped("A.notebook.md").has("p1")).toBe(true);
    expect(v.scheduleDeviceReading).toHaveBeenCalled();
    expect(JSON.parse(store.value as string).reading).toBeNull();
    read.mockResolvedValueOnce(reading);
    await next();
    // Not kept for suggestions: checking words is off.
    // The page goes with the notebook's own words and the word list (none here).
    expect(read).toHaveBeenLastCalledWith(v.doc.pages[1].strokes, false, expect.any(Object));
  });

  it("stops the page being read when the pen lands, and blames no page (#275)", async () => {
    const store = storage();
    const guard = new ReadingGuard(store, "1");
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    const stopped = vi.fn();
    const { v, next } = view(
      (_strokes, _keep, context) =>
        new Promise((resolve, reject) => {
          context.signal?.addEventListener("abort", () => {
            stopped();
            reject(new ReadingStoppedError());
          });
          // Without a stop the page is read to its end.
          setTimeout(() => resolve(reading), 500);
        }),
      guard,
    );
    const reads = next();
    await vi.waitFor(() => expect(v.plugin.handwriting.readPage).toHaveBeenCalledOnce());
    expect(stopped).not.toHaveBeenCalled();
    const pen = v as unknown as { penActivity(down: boolean): void; quietTimer: number };
    pen.penActivity(true);
    clearTimeout(pen.quietTimer);
    await reads;
    vi.unstubAllGlobals();
    expect(stopped).toHaveBeenCalledOnce();
    expect(guard.skipped("A.notebook.md").size).toBe(0);
    expect(JSON.parse(store.value as string).reading).toBeNull();
    expect(v.writeTranscripts).not.toHaveBeenCalled();
    // Again once the pen has rested, not the next page at once.
    expect(v.scheduleDeviceReading).toHaveBeenCalledWith();
    expect(v.deviceBusy).toBe(false);
  });

  it("stops a read whose pen landed while the model loaded (#275)", async () => {
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    const { v, next } = view(
      async (_strokes, _keep, context) => {
        if (context.signal?.aborted) throw new ReadingStoppedError();
        return reading;
      },
      new ReadingGuard(storage(), "1"),
    );
    let loaded = (): void => {};
    v.plugin.handwriting.model.mockReturnValueOnce(
      new Promise((done) => (loaded = () => done({}))),
    );
    const reads = next();
    await vi.waitFor(() => expect(v.plugin.handwriting.model).toHaveBeenCalled());
    const pen = v as unknown as { penActivity(down: boolean): void; quietTimer: number };
    pen.penActivity(true);
    clearTimeout(pen.quietTimer);
    loaded();
    await reads;
    vi.unstubAllGlobals();
    expect(v.writeTranscripts).not.toHaveBeenCalled();
    expect(v.scheduleDeviceReading).toHaveBeenCalledWith();
  });

  it("finds the next page although a page is removed between two slices (#275)", async () => {
    const { v, next } = view(async () => reading, new ReadingGuard(storage(), "1"));
    // The first page read: the search hashes it, pauses, and goes on to the second.
    v.deviceRead.set("p1", pageContentHash(v.doc.pages[0]));
    let t = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (t += 10));
    vi.stubGlobal("window", {
      clearTimeout,
      setTimeout: (done: () => void, ms: number) => {
        v.doc.pages.splice(1, 1); // undo of "add page", meanwhile
        return setTimeout(done, ms);
      },
    });
    await next();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    expect(v.deviceBusy).toBe(false);
    expect(v.plugin.handwriting.readPage).toHaveBeenCalledOnce();
  });

  it("blames no page when the model fails to load", async () => {
    const store = storage();
    const guard = new ReadingGuard(store, "1");
    const { v, next } = view(async () => reading, guard);
    v.plugin.handwriting.model.mockRejectedValueOnce(new Error("no model file"));
    await next();
    expect(v.plugin.handwriting.readPage).not.toHaveBeenCalled();
    expect(guard.skipped("A.notebook.md").size).toBe(0);
    expect(store.value).toBeUndefined();
    expect(v.deviceBusy).toBe(false);
  });

  it("reads nothing while reading is paused after a crash", async () => {
    const mark = { path: "A.notebook.md", key: "p1", hash: "x", page: 1 };
    const crashed = storage(JSON.stringify({ version: "1", reading: mark, crashed: [] }));
    const { v, next } = view(async () => reading, new ReadingGuard(crashed, "1"));
    await next();
    expect(v.plugin.handwriting.readPage).not.toHaveBeenCalled();
  });
});
