import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App, TFile } from "obsidian";
import type { Stroke, TextBoxElement } from "../../src/model/document";
import type { InkSurface } from "../../src/view/ink-surface";
import { notices, resetFakes } from "./fake-obsidian";

vi.mock("obsidian", async () => await import("./fake-obsidian"));

const { copySpotLink, showFoundSpot } = await import("../../src/view/spot-links");
const { blankPage, emptyDocument } = await import("../../src/model/document");
const { writeSystemTextLater } = await import("../../src/view/system-clipboard");

const word: Stroke = {
  id: "ipad.4",
  tool: "pen",
  color: "#000000",
  size: 2,
  pts: [100, 200, 0.5, 180, 240, 0.5],
};
const box = {
  id: "t1",
  x: 40,
  y: 50,
  w: 200,
  h: 30,
  text: "Krebs cycle",
} as unknown as TextBoxElement;
const bounds = { minX: 99, minY: 199, maxX: 181, maxY: 241 };

function setUp() {
  const doc = emptyDocument();
  const page = blankPage("p2");
  page.strokes.push(word);
  page.textBoxes.push(box);
  doc.pages = [blankPage("p1"), page];
  const before = JSON.stringify(doc);
  const app = {
    fileManager: {
      generateMarkdownLink: (_file: TFile, _from: string, subpath: string, alias: string) =>
        `[[Biology.notebook${subpath}|${alias}]]`,
    },
  } as unknown as App;
  const file = { path: "Biology.notebook.md", basename: "Biology.notebook" } as unknown as TFile;
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  return { app, file, doc, before, writeText };
}

const copied = () => vi.waitFor(() => expect(notices).toHaveLength(1));
const noRead = () => Promise.reject(new Error("not read"));

beforeEach(() => {
  resetFakes();
  vi.stubGlobal("window", globalThis);
});
afterEach(() => vi.unstubAllGlobals());

describe("copySpotLink", () => {
  it("names the ink by what it says, and leaves the notebook as it was", async () => {
    const { app, file, doc, before, writeText } = setUp();
    const read = vi.fn(() => Promise.resolve({ text: "Mitochondria" }));
    copySpotLink(app, file, doc, { index: 1, bounds, elements: { strokes: [word] } }, read);
    await copied();
    expect(read).toHaveBeenCalledWith(doc.pages[1], ["ipad.4"]);
    expect(writeText).toHaveBeenCalledWith(
      "[[Biology.notebook#page=2&at=99,199,82,42&id=ipad.4|Mitochondria]]",
    );
    expect(notices[0].message).toBe("Link copied.");
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("falls back to the notebook and page where the ink cannot be read", async () => {
    const { app, file, doc, writeText } = setUp();
    copySpotLink(app, file, doc, { index: 1, bounds, elements: { strokes: [word] } }, noRead);
    await copied();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("|Biology, page 2]]"));
  });

  it("takes typed text as it is, without reading the ink beside it", async () => {
    const { app, file, doc, writeText } = setUp();
    const read = vi.fn(noRead);
    const elements = { strokes: [word], textBoxes: [box] };
    copySpotLink(app, file, doc, { index: 1, bounds, elements }, read);
    await copied();
    expect(read).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("|Krebs cycle]]"));
  });

  it("links PDF text by its place alone", async () => {
    const { app, file, doc, writeText } = setUp();
    copySpotLink(app, file, doc, { index: 1, bounds, text: "load factor" }, noRead);
    await copied();
    expect(writeText).toHaveBeenCalledWith(
      "[[Biology.notebook#page=2&at=99,199,82,42|load factor]]",
    );
  });

  it("says so when the clipboard refuses", async () => {
    const { app, file, doc } = setUp();
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("no")) } });
    copySpotLink(app, file, doc, { index: 1, bounds, text: "x" }, noRead);
    await copied();
    expect(notices[0].message).not.toBe("Link copied.");
  });
});

describe("writeSystemTextLater", () => {
  class Item {
    constructor(readonly data: Record<string, Promise<Blob>>) {}
  }

  it("hands an iPad's clipboard the promise within the tap", async () => {
    const write = vi.fn(async (items: Item[]) => void (await items[0].data["text/plain"]));
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { write, writeText } });
    vi.stubGlobal("ClipboardItem", Item);
    let ready: (text: string) => void = () => undefined;
    const done = writeSystemTextLater(new Promise((resolve) => (ready = resolve)), true);
    // Before the text is there: WebKit takes no write after the tap.
    expect(write).toHaveBeenCalledTimes(1);
    ready("a link");
    await done;
    expect(await (await write.mock.calls[0][0][0].data["text/plain"]).text()).toBe("a link");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("writes plain text elsewhere, and where the promise is refused", async () => {
    const write = vi.fn(() => Promise.reject(new Error("no promises")));
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { write, writeText } });
    vi.stubGlobal("ClipboardItem", Item);
    await writeSystemTextLater(Promise.resolve("one"), false);
    expect(write).not.toHaveBeenCalled();
    await writeSystemTextLater(Promise.resolve("two"), true);
    expect(writeText.mock.calls).toEqual([["one"], ["two"]]);
  });
});

describe("showFoundSpot", () => {
  const surface = () => ({ showSpot: vi.fn(), goToPage: vi.fn() });
  const show = (s: ReturnType<typeof surface>, spot: Parameters<typeof showFoundSpot>[1]) =>
    showFoundSpot(s as unknown as InkSurface, spot);

  it("shows the spot, or its page when the place is not known", () => {
    const s = surface();
    const rect = { x: 1, y: 2, w: 3, h: 4 };
    show(s, { index: 1, rect });
    expect(s.showSpot).toHaveBeenCalledWith(1, rect);
    show(s, { index: 2, rect: null });
    expect(s.goToPage).toHaveBeenCalledWith(2);
    expect(notices).toHaveLength(0);
  });

  it("says in a line that the place is gone", () => {
    const s = surface();
    show(s, { index: null, rect: null });
    expect(notices.map((n) => n.message)).toEqual([
      "The place this link leads to is no longer in the notebook.",
    ]);
    expect(s.goToPage).not.toHaveBeenCalled();
    // A notebook just opened still goes to the page it was left on.
    showFoundSpot(s as unknown as InkSurface, { index: null, rect: null }, 11);
    expect(s.goToPage).toHaveBeenCalledWith(11);
  });
});
