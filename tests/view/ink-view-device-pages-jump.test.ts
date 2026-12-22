import { describe, expect, it, vi } from "vitest";
import { blankPage, emptyDocument } from "../../src/model/document";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { InkView } = await import("../../src/view/ink-view");
const { NOTES_TAB } = await import("../../src/model/pdf-tabs-list");

type FakeInkView = Record<string, unknown>;

function makeDoc(pageCount: number) {
  const doc = emptyDocument();
  doc.pages = Array.from({ length: pageCount }, (_, i) => blankPage(`p${i + 1}`));
  return doc;
}

function makeView(path: string, initialPages = 1) {
  const goToPage = vi.fn();
  const doc = makeDoc(initialPages);
  const surface = {
    document: doc,
    surfaceEl: { clientHeight: 800 },
    goToPage,
    flashPage: vi.fn(),
  };
  const view: FakeInkView = Object.assign(Object.create(InkView.prototype), {
    mounted: true,
    activeTab: NOTES_TAB,
    file: { path },
    loadedPath: path,
    restoredPath: path,
    doc,
    surface,
    plugin: { settings: { paperWidth: 800 } },
    devicePages: null,
    devicePagesRead: 0,
    devicePagesLoading: false,
    devicePagesNoticed: null,
    pendingSubpath: null,
    pendingPageIndex: null,
    pendingPageId: null,
    pendingSearch: null,
    pendingHighlightPage: false,
    knownText: null,
    ownTexts: { forget: vi.fn() },
    saver: { stop: vi.fn() },
    companion: { changed: vi.fn() },
    audio: null,
    recordLastPage: vi.fn(),
    relinkDoc: vi.fn(() => 0),
    requestSave: vi.fn(),
    showDocument: vi.fn(function (this: FakeInkView) {
      (this.surface as { document: unknown }).document = this.doc;
    }),
    matchPdfResolution: vi.fn(),
    blankNotebook: () => makeDoc(1),
  });
  return { view, goToPage };
}

describe("InkView DevicePages pending page jumps", () => {
  it("defers a pageIndex jump queued during readDevicePages until pages finish loading", async () => {
    const { view, goToPage } = makeView("Welcome.notebook.md", 1);
    let resolveFiles!: (m: Map<string, string>) => void;
    const fullDoc = makeDoc(10);
    view.devicePages = {
      path: "Welcome.notebook.md",
      readFiles: () => new Promise<Map<string, string>>((r) => (resolveFiles = r)),
      load: () => ({ doc: fullDoc, newer: [], syncing: false }),
    };

    const reading = (
      InkView.prototype as unknown as { readDevicePages(): Promise<void> }
    ).readDevicePages.call(view);
    expect(view.devicePagesLoading).toBe(true);

    // Ephemeral state arrives while readFiles() is still in flight.
    InkView.prototype.setEphemeralState.call(view, { pageIndex: 6 });
    expect(goToPage).not.toHaveBeenCalled();
    expect(view.pendingPageIndex).toBe(6);

    resolveFiles(new Map());
    await reading;

    expect(view.devicePagesLoading).toBe(false);
    expect(goToPage).toHaveBeenCalledWith(6);
    expect(view.pendingPageIndex).toBeNull();
  });

  it("waits while the pages read are not on the surface yet (discussion #571)", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    try {
      const { view, goToPage } = makeView("Welcome.notebook.md", 1);
      let recovered!: () => void;
      view.devicePages = {
        path: "Welcome.notebook.md",
        readFiles: () => Promise.resolve(new Map()),
        load: () => ({ doc: makeDoc(10), newer: [], syncing: false }),
      };
      view.syncCtrl = {
        editGeneration: 0,
        reconcileReload: (_g: number, _d: boolean, _p: unknown, doc: unknown) => ({
          doc,
          dirtyPages: [],
          merged: false,
        }),
        recoverJournalOnOpen: () =>
          new Promise(
            (done) => (recovered = () => done({ recoveredStrokes: 0, recoveredPages: [] })),
          ),
        store: { maybeSnapshot: vi.fn() },
        updateStatus: vi.fn(),
      };
      const reading = (
        InkView.prototype as unknown as { readDevicePages(): Promise<void> }
      ).readDevicePages.call(view);
      await vi.waitFor(() => expect(recovered).toBeDefined());
      // Read, but the surface still shows the blank page the notebook began with.
      InkView.prototype.setEphemeralState.call(view, { subpath: "#Page 7" });
      expect(goToPage).not.toHaveBeenCalled();
      recovered();
      await reading;
      expect(goToPage).toHaveBeenCalledWith(6);
      vi.runAllTimers();
      expect(goToPage).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("still jumps in a notebook that stays syncing", async () => {
    // One page file from a newer FineNotes, or one that never arrives, keeps
    // the read partial for good: links and thumbnails must still work.
    const { view, goToPage } = makeView("Welcome.notebook.md", 1);
    view.devicePages = {
      path: "Welcome.notebook.md",
      readFiles: () => Promise.resolve(new Map()),
      load: () => ({ doc: makeDoc(10), newer: [], syncing: true }),
    };

    await (
      InkView.prototype as unknown as { readDevicePages(): Promise<void> }
    ).readDevicePages.call(view);

    InkView.prototype.setEphemeralState.call(view, { pageIndex: 6 });
    expect(goToPage).toHaveBeenCalledWith(6);
    expect(view.pendingPageIndex).toBeNull();
  });

  it("lets a later page request replace an earlier one while the pages load", async () => {
    const { view, goToPage } = makeView("Welcome.notebook.md", 1);
    let resolveFiles!: (m: Map<string, string>) => void;
    view.devicePages = {
      path: "Welcome.notebook.md",
      readFiles: () => new Promise<Map<string, string>>((r) => (resolveFiles = r)),
      load: () => ({ doc: makeDoc(12), newer: [], syncing: false }),
    };

    const reading = (
      InkView.prototype as unknown as { readDevicePages(): Promise<void> }
    ).readDevicePages.call(view);
    InkView.prototype.setEphemeralState.call(view, { subpath: "#Page 4" });
    InkView.prototype.setEphemeralState.call(view, { pageIndex: 8 });
    expect(view.pendingSubpath).toBeNull();
    expect(view.pendingPageIndex).toBe(8);

    resolveFiles(new Map());
    await reading;
    expect(goToPage).toHaveBeenCalledWith(8);
  });

  it("stops waiting when reading the page files fails", async () => {
    const { view } = makeView("Welcome.notebook.md", 1);
    view.devicePages = {
      path: "Welcome.notebook.md",
      readFiles: () => Promise.reject(new Error("gone")),
      load: () => ({ doc: makeDoc(2), newer: [], syncing: false }),
    };

    await expect(
      (InkView.prototype as unknown as { readDevicePages(): Promise<void> }).readDevicePages.call(
        view,
      ),
    ).rejects.toThrow("gone");
    expect(view.devicePagesLoading).toBe(false);
  });

  it("clears deferred navigation on clear() so switching notebooks never leaks a jump", () => {
    const { view, goToPage } = makeView("A.notebook.md", 1);
    view.devicePagesLoading = true;
    InkView.prototype.setEphemeralState.call(view, { pageIndex: 4, subpath: "#Page 5" });
    expect(view.pendingSubpath).toBe("#Page 5");

    InkView.prototype.clear.call(view);

    expect(view.devicePagesLoading).toBe(false);
    expect(view.pendingPageIndex).toBeNull();
    expect(view.pendingSubpath).toBeNull();
    expect(view.pendingPageId).toBeNull();
    expect(view.pendingSearch).toBeNull();
    expect(view.pendingHighlightPage).toBe(false);
    expect(goToPage).not.toHaveBeenCalled();
  });
});
