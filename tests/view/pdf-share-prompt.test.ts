import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHARED_PDF_DEBOUNCE_MS } from "../../src/model/pdf-share-import";
import { PdfSharePrompt } from "../../src/view/pdf-share-prompt";
import { TFile } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

class FakeModalHost {
  opened = false;
  choose: string | null = null;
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
      this.onClose();
    }

    onClose(): void {}
  },
}));

function makeHost(now: number, initialActive: TFile | null = null) {
  const files = new Map<string, TFile>();
  let activeFile = initialActive;
  const openListeners: Array<(file: TFile | null) => void> = [];
  const createListeners: Array<(file: TFile) => void> = [];
  const renameListeners: Array<(file: TFile, oldPath: string) => void> = [];
  const cleanups: Array<() => void> = [];
  const imported: Array<{ path: string; folder: string }> = [];

  const app = {
    vault: {
      configDir: ".obsidian",
      getConfig: (key: string) => (key === "attachmentFolderPath" ? "" : undefined),
      getFileByPath: (path: string) => files.get(path) ?? null,
      getMarkdownFiles: () => [],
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
    app,
    plugin,
    files,
    imported,
    addFile,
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
    modalHost.opened = false;
    modalHost.choose = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("offers on a cold-started active PDF that was already open before start()", async () => {
    const now = Date.now();
    const env = makeHost(now);
    const pdf = env.addFile("Shared.pdf", now - 1_000, now - 1_000);
    env.setActive(pdf);
    modalHost.choose = "Courses";

    const prompt = new PdfSharePrompt(env.plugin as never, {
      enabled: () => true,
      importPdf: async (file, folder) => {
        env.imported.push({ path: file.path, folder });
      },
    });
    prompt.start();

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

    const prompt = new PdfSharePrompt(env.plugin as never, {
      enabled: () => true,
      importPdf: async (file, folder) => {
        env.imported.push({ path: file.path, folder });
      },
    });
    prompt.start();
    env.fireOpen(pdf);

    // File finishes writing before the debounce completes.
    pdf.stat.ctime = Date.now();
    pdf.stat.mtime = Date.now();

    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);

    expect(modalHost.opened).toBe(true);
    expect(env.imported).toEqual([{ path: "Writing.pdf", folder: "" }]);
    env.cleanup();
  });

  it("offers when Obsidian Mobile creates the PDF via Import into vault without opening it", async () => {
    const now = Date.now();
    const env = makeHost(now);
    const pdf = env.addFile("6-introduction-to-psychosis-and-schizophrenia.pdf", now, now);
    modalHost.choose = "Studies/5TH year";

    const prompt = new PdfSharePrompt(env.plugin as never, {
      enabled: () => true,
      importPdf: async (file, folder) => {
        env.imported.push({ path: file.path, folder });
      },
    });
    prompt.start();
    env.fireCreate(pdf);

    await vi.advanceTimersByTimeAsync(SHARED_PDF_DEBOUNCE_MS + 10);

    expect(modalHost.opened).toBe(true);
    expect(env.imported).toEqual([
      { path: "6-introduction-to-psychosis-and-schizophrenia.pdf", folder: "Studies/5TH year" },
    ]);
    env.cleanup();
  });
});
