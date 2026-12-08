import { describe, expect, it, vi } from "vitest";
import { blankPage, emptyDocument, type InkDocument } from "../../src/model/document";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { InkView } = await import("../../src/view/ink-view");

type FakeInkView = Record<string, unknown>;
type Ticks = { body: string; base: string | null };

const PATH = "Lists.notebook.md";

/** A notebook whose first page has one text box holding a checklist item. */
function notebook(box: string): InkDocument {
  const doc = emptyDocument();
  const page = blankPage("p1");
  page.textBoxes.push({
    id: "tb1",
    x: 100,
    y: 100,
    w: 300,
    text: box,
    fontSize: 16,
    color: "#000000",
  });
  doc.pages = [page];
  return doc;
}

/** The note's text around the ink with one checklist line. */
function noteBody(line: string): string {
  return [
    "<!--goodobsidian-text-->",
    "### Tasks",
    "<!--goodobsidian-tasks-->",
    line,
    "<!--/goodobsidian-text-->",
    "",
  ].join("\n");
}

const OPEN = noteBody("- [ ] Buy milk [[#Page 1]] ^ft-tb1-0");
const TICKED = noteBody("- [x] Buy milk [[#Page 1]] ✅ 2026-12-03 ^ft-tb1-0");

/** A view whose page files are about to be read, with the note's ticks waiting (or not). */
function makeView(pending: Ticks | null, pages: InkDocument, syncing = false) {
  const requestSaveOf = vi.fn();
  const view: FakeInkView = Object.assign(Object.create(InkView.prototype), {
    mounted: false,
    file: { path: PATH },
    loadedPath: PATH,
    // What the notebook file's own payload held before its pages were read.
    doc: notebook("☐ Buy milk"),
    noteBody: pending?.body ?? OPEN,
    ticksPending: pending,
    plugin: { settings: { paperWidth: 800 } },
    guard: { locked: false },
    devicePages: {
      path: PATH,
      readFiles: () => Promise.resolve(new Map()),
      load: () => ({ doc: pages, newer: [], syncing, hold: { locked: syncing, arriving: [] } }),
    },
    devicePagesRead: 0,
    devicePagesLoading: false,
    devicePagesNoticed: null,
    companion: { changed: vi.fn() },
    relinkDoc: vi.fn(() => 0),
    requestSave: vi.fn(),
    requestSaveOf,
  });
  return { view, requestSaveOf };
}

async function readPages(view: FakeInkView): Promise<void> {
  await (InkView.prototype as unknown as { readDevicePages(): Promise<void> }).readDevicePages.call(
    view,
  );
}

function boxText(view: FakeInkView): string | undefined {
  return (view.doc as InkDocument).pages[0].textBoxes.find((b) => b.id === "tb1")?.text;
}

describe("InkView: ticks made in the note reach a notebook kept as page files (#413)", () => {
  it("takes a Tasks plugin tick into the pages just read, and saves that page", async () => {
    const { view, requestSaveOf } = makeView({ body: TICKED, base: null }, notebook("☐ Buy milk"));
    await readPages(view);
    expect(boxText(view)).toBe("☑ Buy milk");
    expect(requestSaveOf).toHaveBeenCalledWith(["p1"]);
    expect(view.ticksPending).toBeNull();
  });

  it("takes a tick made while the notebook was open: only what changed in the note", async () => {
    const { view } = makeView({ body: TICKED, base: OPEN }, notebook("☐ Buy milk"));
    await readPages(view);
    expect(boxText(view)).toBe("☑ Buy milk");
  });

  it("takes an untick made in the note", async () => {
    const { view } = makeView({ body: OPEN, base: TICKED }, notebook("☑ Buy milk"));
    await readPages(view);
    expect(boxText(view)).toBe("☐ Buy milk");
  });

  it("keeps a tick made in the notebook that the note has not caught up on", async () => {
    // Another device's page file arrived: the pages are read again, and the
    // note still says what it said before this device's tick was saved.
    const { view, requestSaveOf } = makeView(null, notebook("☑ Buy milk"));
    await readPages(view);
    expect(boxText(view)).toBe("☑ Buy milk");
    expect(requestSaveOf).not.toHaveBeenCalled();
  });

  it("keeps an unsaved tick in the notebook when the note changed elsewhere", async () => {
    // The file was read again for another reason (another task ticked): this
    // box is the same in the note as before, so the notebook's tick stands.
    const { view } = makeView({ body: OPEN, base: OPEN }, notebook("☑ Buy milk"));
    await readPages(view);
    expect(boxText(view)).toBe("☑ Buy milk");
  });

  it("takes ticks into a notebook with a page from a newer FineNotes, which still saves", async () => {
    const { view } = makeView({ body: TICKED, base: OPEN }, notebook("☐ Buy milk"));
    (view.devicePages as { load: () => unknown }).load = () => ({
      doc: notebook("☐ Buy milk"),
      newer: ["p9"],
      syncing: false,
      hold: { locked: false, arriving: [] },
    });
    await readPages(view);
    expect(boxText(view)).toBe("☑ Buy milk");
    expect(view.ticksPending).toBeNull();
  });

  it("waits while the pages are still syncing: they take no edits", async () => {
    const pending = { body: TICKED, base: null };
    const { view, requestSaveOf } = makeView(pending, notebook("☐ Buy milk"), true);
    await readPages(view);
    expect(boxText(view)).toBe("☐ Buy milk");
    expect(requestSaveOf).not.toHaveBeenCalled();
    expect(view.ticksPending).toBe(pending);
  });

  it("takes a tick on a page still arriving once its file comes, and the rest at once (#450)", async () => {
    // p1's item and p2's, both ticked in the note; p2's file has not arrived.
    const lines = (a: string, b: string) =>
      noteBody(`- [${a}] Buy milk [[#Page 1]] ^ft-tb1-0\n- [${b}] Call Ann [[#Page 2]] ^ft-tb2-0`);
    const withP2 = (box: string | null): InkDocument => {
      const doc = notebook("☐ Buy milk");
      const p2 = blankPage("p2");
      if (box !== null) {
        p2.textBoxes.push({
          id: "tb2",
          x: 100,
          y: 100,
          w: 300,
          text: box,
          fontSize: 16,
          color: "#000000",
        });
      }
      doc.pages.push(p2);
      return doc;
    };
    const pending = { body: lines("x", "x"), base: lines(" ", " ") };
    const { view, requestSaveOf } = makeView(pending, withP2(null));
    const load = view.devicePages as { load: () => unknown };
    load.load = () => ({
      doc: withP2(null),
      newer: [],
      syncing: true,
      hold: { locked: false, arriving: ["p2"] },
    });
    await readPages(view);
    expect(boxText(view)).toBe("☑ Buy milk");
    expect(requestSaveOf).toHaveBeenCalledWith(["p1"]);
    expect(view.ticksPending).toEqual({ ...pending, pages: ["p2"] });
    // A save meanwhile keeps p2's line in the note, ticked, for the Tasks plugin.
    view.arrivingPages = ["p2"];
    const synced = (InkView.prototype as unknown as { syncedBody(): string }).syncedBody.call(view);
    expect(synced).toContain("- [x] Call Ann [[#Page 2]] ^ft-tb2-0");
    expect(synced).toContain("- [x] Buy milk [[#Page 1]] ^ft-tb1-0");

    // p2's file arrives. The page is read with the item unticked, and p1 as it
    // is now: unticked again here in the notebook, which the note has not caught up on.
    const arrived = withP2("☐ Call Ann");
    arrived.pages[0].textBoxes[0].text = "☐ Buy milk";
    load.load = () => ({
      doc: arrived,
      newer: [],
      syncing: false,
      hold: { locked: false, arriving: [] },
    });
    requestSaveOf.mockClear();
    await readPages(view);
    const doc = view.doc as InkDocument;
    expect(doc.pages[1].textBoxes[0].text).toBe("☑ Call Ann");
    expect(boxText(view)).toBe("☐ Buy milk");
    expect(requestSaveOf).toHaveBeenCalledWith(["p2"]);
    expect(view.ticksPending).toBeNull();
  });
});
