/**
 * Handwrite here's paper (discussion #572): chosen before the block is made
 * or taken from the last one, and a template's own copy in the notebook.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InkDocument, Page } from "../../src/model/document";
import type { TemplatePickerOptions } from "../../src/view/template-picker";

const shown = vi.hoisted(() => ({
  options: null as unknown,
  notices: [] as string[],
  doc: null as unknown,
}));
vi.mock("obsidian", async () => ({
  ...(await import("./fake-obsidian")),
  Notice: class {
    constructor(text: string) {
      shown.notices.push(text);
    }
  },
}));
vi.mock("../../src/view/template-picker", () => ({
  TemplatePickerModal: class {
    constructor(_app: unknown, options: unknown) {
      shown.options = options;
    }
    open(): void {}
    paperReady(): void {}
  },
}));
vi.mock("../../src/view/pdf-worker", () => ({
  acquirePdfWorker: () => Promise.resolve(null),
  releasePdfWorker: vi.fn(),
}));
vi.mock("../../src/view/notebook-transaction", () => ({
  notebookIsOpen: () => false,
  readClosedNotebook: () => Promise.resolve(shown.doc),
  editClosedNotebook: (_a: unknown, _f: unknown, _w: unknown, edit: (doc: unknown) => void) =>
    Promise.resolve(edit(shown.doc)),
}));

const { TFile } = await import("obsidian");
const { insertInlineHandwriting } = await import("../../src/view/handwrite-here");
const { releasePdfWorker } = await import("../../src/view/pdf-worker");

const NOTEBOOK = "Blocks.notebook.md";
const PLANNER = { path: "T/Papers/Planner.pdf", page: 0, width: 595, height: 842 };
const file = (path: string) =>
  new (TFile as unknown as new (path: string) => InstanceType<typeof TFile>)(path);

function setup(extra: Record<string, unknown> = {}, copyFails = false) {
  const files = new Map([NOTEBOOK, PLANNER.path].map((p) => [p, file(p)]));
  const settings: Record<string, unknown> = {
    paperWidth: 1024,
    handwriteBlocks: "one",
    handwriteBlocksChosen: true,
    handwriteNotebook: NOTEBOOK,
    ...extra,
  };
  const createBinary = vi.fn((path: string) => {
    if (copyFails) return Promise.reject(new Error("disk full"));
    files.set(path, file(path));
    return Promise.resolve(files.get(path));
  });
  const get = (path: string) => files.get(path) ?? null;
  const app = {
    vault: {
      getFileByPath: get,
      getAbstractFileByPath: get,
      getFolderByPath: () => ({}),
      createFolder: () => Promise.resolve(),
      readBinary: () => Promise.resolve(new ArrayBuffer(9)),
      createBinary,
    },
    metadataCache: { getFirstLinkpathDest: () => null },
    fileManager: {
      generateMarkdownLink: () => "[[Blocks]]",
      getAvailablePathForAttachment: (name: string) => Promise.resolve(name),
    },
  };
  const plugin = {
    app,
    settings,
    saveSettings: vi.fn(() => Promise.resolve()),
    activateInlineEmbed: vi.fn(),
  };
  const editor = {
    getValue: () => "",
    getCursor: () => ({ line: 0, ch: 0 }),
    getLine: () => "",
    lineCount: () => 1,
    replaceRange: vi.fn(),
  };
  const run = (choosePaper = false) =>
    insertInlineHandwriting(plugin as never, editor as never, file("Note.md"), { choosePaper });
  return { run, plugin, editor, settings, files, createBinary };
}

const pages = (): Page[] => (shown.doc as InkDocument).pages;
const picker = (): TemplatePickerOptions => shown.options as TemplatePickerOptions;

beforeEach(() => {
  shown.options = null;
  shown.notices = [];
  shown.doc = { version: 3, view: {}, pages: [] };
  vi.stubGlobal("window", { devicePixelRatio: 2 });
  vi.mocked(releasePdfWorker).mockClear();
});

describe("choosing the paper before the block is made", () => {
  it("makes nothing when the picker is cancelled, and lets its PDFs go", async () => {
    const { run, plugin, editor } = setup();
    const done = run(true);
    picker().onClosed?.();
    picker().onCancel?.();
    await done;
    expect(pages()).toHaveLength(0);
    expect(editor.replaceRange).not.toHaveBeenCalled();
    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(releasePdfWorker).toHaveBeenCalledTimes(1);
  });

  it("puts a template on the block, whole, from the notebook's own copy", async () => {
    const { run, createBinary, settings, plugin } = setup();
    const done = run(true);
    picker().onApplyPaper?.({ ...PLANNER, name: "Planner" });
    await done;
    expect(createBinary).toHaveBeenCalledTimes(1);
    const [page] = pages();
    expect(page.backdrop).toMatchObject({ kind: "pdf", page: 0, template: true });
    expect((page.backdrop as { path: string }).path).toMatch(/Paper Planner.*\.pdf$/);
    expect(page.geometry).toEqual({ width: 1024, height: 1449 });
    expect(settings.inlineLastTemplate).toEqual(PLANNER);
    expect(plugin.activateInlineEmbed).toHaveBeenCalledTimes(1);
  });

  it("starts the next block on the same template without a second copy", async () => {
    const { run, createBinary } = setup({ inlineLastTemplate: PLANNER });
    await run();
    await run();
    expect(shown.options).toBeNull();
    expect(pages().map((page) => page.backdrop.kind)).toEqual(["pdf", "pdf"]);
    expect(createBinary).toHaveBeenCalledTimes(1);
  });

  it("goes back to plain paper for the blocks after it", async () => {
    const { run, settings } = setup({ inlineLastTemplate: PLANNER });
    const done = run(true);
    expect(picker().initialPaper?.is({ ...PLANNER, name: "Planner" })).toBe(true);
    picker().onApply({ backdrop: { kind: "lined" }, geometry: null });
    await done;
    await run();
    expect(settings.inlineLastTemplate).toBeNull();
    expect(pages().map((page) => page.backdrop.kind)).toEqual(["lined", "lined"]);
  });
});

describe("a remembered template", () => {
  it("is taken by Apply alone, listed or not yet", async () => {
    const { run } = setup({ inlineLastTemplate: PLANNER });
    const done = run(true);
    picker().initialPaper?.keep();
    await done;
    expect(pages()[0].backdrop.kind).toBe("pdf");
  });

  it("with a dot in its name is copied once too", async () => {
    const dotted = { ...PLANNER, path: "T/Papers/Planner v1.2.pdf" };
    const { run, files, createBinary } = setup({ inlineLastTemplate: dotted });
    files.set(dotted.path, file(dotted.path));
    await run();
    await run();
    expect(createBinary).toHaveBeenCalledTimes(1);
    expect((pages()[0].backdrop as { path: string }).path).toContain("Paper Planner v1.2");
  });
});

describe("a template that cannot be had", () => {
  it("deleted since: the block takes the plain paper chosen before it", async () => {
    const { run, files } = setup({
      inlineLastTemplate: PLANNER,
      inlineLastBackdrop: { kind: "grid" },
    });
    files.delete(PLANNER.path);
    await run();
    expect(pages()[0].backdrop.kind).toBe("grid");
  });

  it("not copied: says so, and the block is still made", async () => {
    const { run, plugin } = setup({ inlineLastTemplate: PLANNER }, true);
    await run();
    expect(shown.notices.join()).toContain("disk full");
    expect(pages()[0].backdrop.kind).toBe("blank");
    expect(plugin.activateInlineEmbed).toHaveBeenCalledTimes(1);
  });
});
