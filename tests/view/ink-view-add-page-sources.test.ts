/**
 * Add page's "From a PDF or picture…" and "Scan document" in the notebook
 * view (FineNotes#443): a picked picture becomes a page of its own, saved
 * under its own name, and a picked PDF goes through Import PDF's own dialog;
 * both land where Before / After / Last page said, as do the scan sheet's
 * pages. The view is built from its prototype, the picker, the dialogs and
 * the vault replaced by recorders.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

const picked: File[] = [];
const saved: Array<{ name: string; ext: string }> = [];
vi.mock("../../src/view/image-import", async (actual) => ({
  ...(await actual<object>()),
  pickImageFiles: vi.fn(async () => picked.splice(0)),
  prepareImageBytes: vi.fn(async () => ({
    bytes: new ArrayBuffer(4),
    mime: "image/png",
    ext: "png",
    width: 1500,
    height: 2000,
  })),
  saveImageAttachment: vi.fn(async (_app, prepared: { ext: string }, name: string) => {
    saved.push({ name, ext: prepared.ext });
    return { path: `Attachments/${name.replace(/\.[^.]+$/, "")}.${prepared.ext}` };
  }),
}));

vi.mock("../../src/view/pdf-pages", () => ({
  PdfPreviews: class {},
  measurePdfPages: vi.fn(async () => [
    { width: 595, height: 842 },
    { width: 595, height: 842 },
  ]),
}));
vi.mock("../../src/view/pdf-outline", () => ({ readPdfOutline: vi.fn(async () => []) }));

/** Import PDF's dialog: what it was opened with; its Add is called by the test. */
const dialogs: Array<{
  name: string;
  pages: number;
  add: (pages: number[], room: string) => Promise<boolean>;
  placed?: boolean;
}> = [];
vi.mock("../../src/view/pdf-import-modal", () => ({
  PdfImportModal: class {
    constructor(
      _app: unknown,
      name: string,
      pages: number,
      add: (pages: number[], room: string) => Promise<boolean>,
      _keepBeside?: unknown,
      options?: { placed?: boolean },
    ) {
      dialogs.push({ name, pages, add, placed: options?.placed });
    }
    open(): void {}
  },
}));

/** The scan sheet: its insert, called by the test with a finished scan. */
const sheets: Array<{ insert: (scans: unknown[]) => Promise<boolean> }> = [];
vi.mock("../../src/view/scan-sheet", () => ({
  ScanSheet: class {
    constructor(_app: unknown, host: { insert: (scans: unknown[]) => Promise<boolean> }) {
      sheets.push(host);
    }
    open(): void {}
    pickPhoto(): void {}
  },
}));

const { InkView } = await import("../../src/view/ink-view");
const { blankPage, emptyDocument } = await import("../../src/model/document");
const { pagePlaceFor } = await import("../../src/model/add-page-sources");
const { pickImageFiles } = await import("../../src/view/image-import");

type Place = ReturnType<typeof pagePlaceFor>;
interface Inside {
  addPagesFromFile(place: Place): void;
  scanDocument(place?: Place): void;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const doc = emptyDocument(1024);
  doc.pages = ["p1", "p2", "p3"].map((id) => blankPage(id, { width: 1024, height: 1448 }));
  const surface = {
    document: doc,
    currentPage: 2,
    applyCommand: (command: { apply(d: typeof doc): void }) => command.apply(doc),
    goToPage: vi.fn(),
    selectImage: vi.fn(),
  };
  const view = Object.assign(Object.create(InkView.prototype) as object, {
    doc,
    surface,
    file: { path: "Biology.notebook.md", parent: null },
    contentEl: {},
    app: {},
    isProtected: () => false,
    refusePractice: () => false,
    attachmentFolder: () => "Attachments",
    showTab: vi.fn(),
    requestSave: vi.fn(),
  });
  Object.defineProperty(view, "isSinglePage", { value: false });
  Object.defineProperty(view, "takesPdfTabs", { value: false });
  return { view: view as unknown as Inside, doc, surface };
}

const ids = (doc: ReturnType<typeof emptyDocument>) => doc.pages.map((p) => p.id);

beforeEach(() => {
  resetFakes();
  vi.mocked(pickImageFiles).mockClear();
  picked.length = 0;
  saved.length = 0;
  dialogs.length = 0;
  sheets.length = 0;
});

describe("From a PDF or picture… (FineNotes#443)", () => {
  it("puts a picture on a page of its own before the page, under the picture's name", async () => {
    const { view, doc, surface } = setup();
    picked.push(new File([new Uint8Array(4)], "Whiteboard.png", { type: "image/png" }));
    view.addPagesFromFile(pagePlaceFor("before", 1, doc.pages));
    // The picker opens inside the tap: before anything is awaited (the iPad needs the gesture).
    expect(pickImageFiles).toHaveBeenCalledTimes(1);
    await settle();
    await settle();
    expect(ids(doc)).toEqual(["p1", "p4", "p2", "p3"]);
    expect(doc.pages[1].images.map((i) => i.path)).toEqual(["Attachments/Whiteboard.png"]);
    expect(saved).toEqual([{ name: "Whiteboard.png", ext: "png" }]);
    expect(surface.goToPage).toHaveBeenCalledWith(1, true);
  });

  it("puts a picture after the page, or after the last one", async () => {
    for (const [position, expected] of [
      ["after", ["p1", "p2", "p4", "p3"]],
      ["last", ["p1", "p2", "p3", "p4"]],
    ] as const) {
      const { view, doc } = setup();
      picked.push(new File([new Uint8Array(4)], "a.jpg", { type: "image/jpeg" }));
      view.addPagesFromFile(pagePlaceFor(position, 1, doc.pages));
      await settle();
      await settle();
      expect(ids(doc)).toEqual(expected);
    }
  });

  it("sends a PDF through Import PDF's dialog, whose Add puts its pages at the place", async () => {
    const { view, doc } = setup();
    picked.push(new File([new Uint8Array(8)], "Lecture 3.pdf", { type: "application/pdf" }));
    view.addPagesFromFile(pagePlaceFor("before", 0, doc.pages));
    await settle();
    await settle();
    expect(dialogs).toHaveLength(1);
    // Add page chose the place, so the dialog does not say "after the current page".
    expect(dialogs[0]).toMatchObject({ name: "Lecture 3.pdf", pages: 2, placed: true });
    await expect(dialogs[0].add([0, 1], "none")).resolves.toBe(true);
    expect(ids(doc)).toEqual(["p4", "p5", "p1", "p2", "p3"]);
    expect(doc.pages[0].backdrop).toMatchObject({ kind: "pdf", page: 0 });
    expect(doc.pages[1].backdrop).toMatchObject({ kind: "pdf", page: 1 });
  });

  it("does nothing for a file that is neither", async () => {
    const { view, doc } = setup();
    picked.push(new File(["x"], "notes.txt", { type: "text/plain" }));
    view.addPagesFromFile(pagePlaceFor("after", 0, doc.pages));
    await settle();
    expect(ids(doc)).toEqual(["p1", "p2", "p3"]);
    expect(dialogs).toHaveLength(0);
  });
});

describe("Scan document from Add page (FineNotes#443)", () => {
  const scan = {
    kind: "image",
    bytes: new ArrayBuffer(4),
    mime: "image/jpeg",
    ext: "jpg",
    width: 1448,
    height: 2048,
  };

  it("puts the scans where Add page said", async () => {
    const { view, doc } = setup();
    view.scanDocument(pagePlaceFor("last", 0, doc.pages));
    await sheets[0].insert([{ ...scan }, { ...scan }]);
    expect(ids(doc)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  });

  it("still puts them after the page in view without a place (the image menu, the command)", async () => {
    const { view, doc } = setup();
    view.scanDocument();
    await sheets[0].insert([{ ...scan }]);
    expect(ids(doc)).toEqual(["p1", "p2", "p3", "p4"]);
    const second = setup();
    second.surface.currentPage = 0;
    second.view.scanDocument();
    await sheets[1].insert([{ ...scan }]);
    expect(ids(second.doc)).toEqual(["p1", "p4", "p2", "p3"]);
  });
});
