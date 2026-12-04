import { describe, expect, it, vi } from "vitest";
import { blankPage, emptyDocument, type InkDocument } from "../../src/model/document";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { InkView } = await import("../../src/view/ink-view");

type FakeInkView = Record<string, unknown>;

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

/** The note's text around the ink, as the Tasks plugin leaves it after a tick. */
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

function makeView(body: string, pages: InkDocument, syncing = false) {
  const requestSaveOf = vi.fn();
  const view: FakeInkView = Object.assign(Object.create(InkView.prototype), {
    mounted: false,
    file: { path: PATH },
    loadedPath: PATH,
    // What the notebook file's own payload held before its pages were read.
    doc: notebook("☐ Buy milk"),
    noteBody: body,
    plugin: { settings: { paperWidth: 800 } },
    guard: { locked: false },
    devicePages: {
      path: PATH,
      readFiles: () => Promise.resolve(new Map()),
      load: () => ({ doc: pages, newer: [], syncing }),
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
    const { view, requestSaveOf } = makeView(
      noteBody("- [x] Buy milk [[#Page 1]] ✅ 2026-12-03 ^ft-tb1-0"),
      notebook("☐ Buy milk"),
    );
    await readPages(view);
    expect(boxText(view)).toBe("☑ Buy milk");
    expect(requestSaveOf).toHaveBeenCalledWith(["p1"]);
  });

  it("takes an untick the same way", async () => {
    const { view } = makeView(
      noteBody("- [ ] Buy milk [[#Page 1]] ^ft-tb1-0"),
      notebook("☑ Buy milk"),
    );
    await readPages(view);
    expect(boxText(view)).toBe("☐ Buy milk");
  });

  it("saves nothing when the note and the pages agree", async () => {
    const { view, requestSaveOf } = makeView(
      noteBody("- [x] Buy milk [[#Page 1]] ✅ 2026-12-03 ^ft-tb1-0"),
      notebook("☑ Buy milk"),
    );
    await readPages(view);
    expect(requestSaveOf).not.toHaveBeenCalled();
  });

  it("leaves pages that are still syncing alone: they take no edits", async () => {
    const { view, requestSaveOf } = makeView(
      noteBody("- [x] Buy milk [[#Page 1]] ✅ 2026-12-03 ^ft-tb1-0"),
      notebook("☐ Buy milk"),
      true,
    );
    await readPages(view);
    expect(boxText(view)).toBe("☐ Buy milk");
    expect(requestSaveOf).not.toHaveBeenCalled();
  });
});
