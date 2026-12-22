import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHARED_PDF_DEBOUNCE_MS, SHARED_PDF_FRESH_MS } from "../../src/model/pdf-share-import";
import { PdfSharePrompt } from "../../src/view/pdf-share-prompt";
import { saveImageAttachment } from "../../src/view/image-import";
import { TFile } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

class FakeModalHost {
  opened = false;
  choose: string | null = null;
  delay = 0;
}

const modalHost = new FakeModalHost();

vi.mock("../../src/view/folder-suggest", () => ({
  FolderSuggestModal: class {
    constructor(
      _app: unknown,
      private readonly onChoose: (path: string) => void,
      _placeholder?: string,
    ) {}

    open(): void {
      modalHost.opened = true;
      if (modalHost.choose !== null) {
        this.onChoose(modalHost.choose);
      }
      if (modalHost.delay) setTimeout(() => this.onClose(), modalHost.delay);
      else this.onClose();
    }

    onClose(): void {}
  },
}));

function makeHost(now: number, attachmentFolder = "") {
  const files = new Map<string, TFile>();
  let activeFile: TFile | null = null;
  const folder = (path: string) => ({
    children: [...files.values()].filter(
      (file) => file.path.split("/").slice(0, -1).join("/") === path,
    ),
  });
  const openListeners: Array<(file: TFile | null) => void> = [];
  const createListeners: Array<(file: TFile) => void> = [];
  const renameListeners: Array<(file: TFile, oldPath: string) => void> = [];
  const cleanups: Array<() => void> = [];
  const imported: Array<{ path: string; folder: string }> = [];

  const app = {
    vault: {
      configDir: ".obsidian",
      getConfig: (key: string) => (key === "attachmentFolderPath" ? attachmentFolder : undefined),
      getRoot: () => folder(""),
      getFolderByPath: folder,
      getFileByPath: (path: string) => files.get(path) ?? null,
      getMarkdownFiles: () => [...files.values()].filter((file) => file.extension === "md"),
      on: (event: string, cb: (...args: never[]) => void) => {
        if (event === "create") createListeners.push(cb as (file: TFile) => void);
        if (event === "rename") renameListeners.push(cb as (file: TFile, oldPath: string) => void);
        return {};
      },
    },
    workspace: {
      getActiveFile: () => activeFile,
      on: (event: string, cb: (file: TFile | null) => void) => {
        if (event === "file-open") openListeners.push(cb);
        return {};
      },
    },
  };

  const plugin = {
    app,
    register: (cb: () => void) => cleanups.push(cb),
    registerEvent: () => {},
  };

  const addFile = (path: string, ctime = now, mtime = now): TFile => {
    const file = new TFile(path);
    file.stat.ctime = ctime;
    file.stat.mtime = mtime;
    files.set(path, file);
    return file;
  };

  return {
    imported,
    addFile,
    start: () => {
      new PdfSharePrompt(plugin as never, {
        enabled: () => true,
        importPdf: async (file, folder) => {
          imported.push({ path: file.path, folder });
        },
      }).start();
    },
    rename: (file: TFile, path: string) => {
      const oldPath = file.path;
      files.delete(oldPath);
      Object.assign(file, new TFile(path), { stat: file.stat });
      files.set(path, file);
      for (const cb of renameListeners) cb(file, oldPath);
    },
    setActive: (file: TFile | null) => {
      activeFile = file;
    },
    fireOpen: (file: TFile | null) => {
      for (const cb of openListeners) cb(file);
    },
    fireCreate: (file: TFile) => {
      for (const cb of createListeners) cb(file);
    },
    cleanup: () => {
      for (const cb of cleanups) cb();
    },
  };
}

describe("PdfSharePrompt", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", { visibilityState: "visible" });
    vi.stubGlobal("performance", { timeOrigin: Date.now() - 2_000 });
    modalHost.opened = false;
    modalHost.choose = null;
    modalHost.delay = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("says nothing about a scan or a PDF FineNotes saves on a page (#443)", async () => {
    const env = makeHost(Date.now(), "./Images");
    modalHost.choose = "";
    env.start();
    const app = {
      fileManager: { getAvailablePathForAttachment: (name: string) => `Notes/Images/${name}` },
      vault: {
        getAbstractFileByPath: () => null,
        getFolderByPath: () => ({}),
        // Obsidian tells of the new file before the write is done.
        createBinary: async (path: string) => {
          const file = env.addFile(path);
          env.fireCreate(file);
          return file;
        },
      },
    };
    const pdf = { bytes: new ArrayBuffer(4), ext: "pdf", width: 0, height: 0 };
    const saved = await saveImageAttachment(app as never, pdf as never, "Scan", "Notes/A.md");
    env.fireOpen(saved as never);
    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);
    expect(modalHost.opened).toBe(false);

    // One that is shared at the same moment is still offered.
    const shared = env.addFile("Notes/Images/Shared.pdf");
    env.fireCreate(shared);
    await saveImageAttachment(app as never, pdf as never, "Scan two", "Notes/A.md");
    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);
    expect(env.imported.map((file) => file.path)).toEqual(["Notes/Images/Shared.pdf"]);
    env.cleanup();
  });

  it("keeps the second share fresh while the first folder picker is open for over a minute", async () => {
    const env = makeHost(Date.now());
    modalHost.choose = "";
    modalHost.delay = SHARED_PDF_FRESH_MS + 1_000;
    env.start();
    env.fireOpen(env.addFile("First.pdf"));
    env.fireOpen(env.addFile("Second.pdf"));
    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS);
    modalHost.delay = 0;
    expect(env.imported).toEqual([]);
    await vi.advanceTimersByTimeAsync(SHARED_PDF_FRESH_MS + 2_000);
    expect(env.imported.map((file) => file.path)).toEqual(["First.pdf", "Second.pdf"]);
    env.cleanup();
  });

  it("checks for replacements and matching notebooks when a queued prompt gets its turn", async () => {
    const env = makeHost(Date.now());
    modalHost.choose = "";
    modalHost.delay = SHARED_PDF_FRESH_MS + 1_000;
    env.start();
    env.fireOpen(env.addFile("First.pdf"));
    env.fireOpen(env.addFile("Second.pdf"));
    env.fireOpen(env.addFile("Third.pdf"));
    await vi.advanceTimersByTimeAsync(SHARED_PDF_FRESH_MS);
    env.addFile("Second.notebook.md", Date.now(), Date.now());
    env.addFile("Third.pdf", Date.now(), Date.now());
    modalHost.delay = 0;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(env.imported.map((file) => file.path)).toEqual(["First.pdf"]);
    env.cleanup();
  });

  it("allows a new PDF at a path vacated during the debounce", async () => {
    const env = makeHost(Date.now());
    modalHost.choose = "";
    env.start();
    const original = env.addFile("A.pdf");
    env.fireOpen(original);
    env.rename(original, "B.pdf");
    env.fireOpen(env.addFile("A.pdf"));
    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);
    expect(env.imported.map((file) => file.path)).toEqual(["B.pdf", "A.pdf"]);
    env.cleanup();
  });

  it("offers on a cold-started active PDF that was already open before start()", async () => {
    const now = Date.now();
    const env = makeHost(now);
    const pdf = env.addFile("Shared.pdf", now - 1_000, now - 1_000);
    env.setActive(pdf);
    modalHost.choose = "Courses";

    env.start();

    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);

    expect(modalHost.opened).toBe(true);
    expect(env.imported).toEqual([{ path: "Shared.pdf", folder: "Courses" }]);
    env.cleanup();
  });

  it("evaluates freshness after the debounce so a file still being written (stat=0 at file-open) is still offered", async () => {
    const now = Date.now();
    const env = makeHost(now);
    const pdf = env.addFile("Writing.pdf", 0, 0);
    modalHost.choose = "";

    env.start();
    env.fireOpen(pdf);

    // File finishes writing before the debounce completes.
    pdf.stat.ctime = Date.now();
    pdf.stat.mtime = Date.now();

    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);

    expect(modalHost.opened).toBe(true);
    expect(env.imported).toEqual([{ path: "Writing.pdf", folder: "" }]);
    env.cleanup();
  });

  it("finds an unopened import made during launch, ignoring files from before launch", async () => {
    const now = Date.now();
    const env = makeHost(now, "./attachments");
    env.setActive(env.addFile("Notes/Active.md"));
    env.addFile("Previous.pdf", now - 5_000, now - 5_000);
    const pdf = env.addFile("Notes/attachments/Import.pdf", 0, 0);
    modalHost.choose = "";
    env.start();
    pdf.stat.ctime = now;
    pdf.stat.mtime = now;
    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);
    expect(env.imported.map((file) => file.path)).toEqual(["Notes/attachments/Import.pdf"]);
    env.cleanup();
  });

  it("ignores an unopened PDF whose creation time settles before this launch", async () => {
    const now = Date.now();
    const env = makeHost(now);
    const pdf = env.addFile("Previous.pdf", 0, 0);
    env.start();
    pdf.stat.ctime = now - 5_000;
    pdf.stat.mtime = now - 5_000;
    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);
    expect(modalHost.opened).toBe(false);
    env.cleanup();
  });

  it("ignores a burst of creations but still offers a file explicitly opened from it once", async () => {
    const env = makeHost(Date.now());
    modalHost.choose = "";
    env.start();
    env.fireCreate(env.addFile("One.pdf"));
    const opened = env.addFile("Two.pdf");
    env.fireCreate(opened);
    env.fireCreate(env.addFile("Three.pdf"));
    env.fireOpen(opened);
    env.fireOpen(opened);
    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);
    expect(env.imported.map((file) => file.path)).toEqual(["Two.pdf"]);
    env.cleanup();
  });

  it("ignores background creations and asks nothing if hidden before the debounce ends", async () => {
    const env = makeHost(Date.now());
    env.start();
    vi.stubGlobal("document", { visibilityState: "hidden" });
    env.fireCreate(env.addFile("Background.pdf"));
    vi.stubGlobal("document", { visibilityState: "visible" });
    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);
    env.fireCreate(env.addFile("Transfer.pdf"));
    vi.stubGlobal("document", { visibilityState: "hidden" });
    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);
    expect(modalHost.opened).toBe(false);
    env.cleanup();
  });

  it.each([".obsidian/A.pdf", "FineNotes inbox/A.pdf", "Notes/A.pdf", "A.md"])(
    "does not offer a creation outside the share destinations (%s)",
    async (path) => {
      const env = makeHost(Date.now());
      env.start();
      env.fireCreate(env.addFile(path));
      await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);
      expect(modalHost.opened).toBe(false);
      env.cleanup();
    },
  );

  it("offers when Obsidian Mobile creates the PDF via Import into vault without opening it", async () => {
    const now = Date.now();
    const env = makeHost(now);
    modalHost.choose = "Courses/Biology";

    env.start();
    env.fireCreate(env.addFile("Lecture 4.pdf"));

    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);

    expect(modalHost.opened).toBe(true);
    expect(env.imported).toEqual([{ path: "Lecture 4.pdf", folder: "Courses/Biology" }]);
    env.cleanup();
  });
});
