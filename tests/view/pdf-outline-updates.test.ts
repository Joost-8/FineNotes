/** When a changed PDF is read again for its outline (src/view/pdf-outline-updates.ts). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { SetPagesContents, type PageContents } from "../../src/model/contents";
import { type InkDocument, blankPage, emptyDocument } from "../../src/model/document";
import { type OutlineItem, outlineContents } from "../../src/model/pdf-outline";

vi.mock("obsidian", () => ({
  Notice: class {
    hide = vi.fn();
  },
  Platform: { isMobile: false },
}));
/** The notice's Undo, as tapped. */
let tapUndo = (): void => undefined;
vi.stubGlobal("createFragment", (build: (fragment: unknown) => void) =>
  build({
    createSpan: () => undefined,
    createEl: () => ({
      addEventListener: (_: string, tap: () => void) => (tapUndo = tap),
    }),
  }),
);
vi.stubGlobal("window", globalThis);
const { PdfOutlineUpdates, moveOutlineSeen } = await import("../../src/view/pdf-outline-updates");

const PATH = "book.pdf";
const V1: OutlineItem[] = [{ title: "Intro", depth: 1, page: 0 }];
const V2: OutlineItem[] = [{ title: "Introduction", depth: 1, page: 0 }];

const change = (file: { stat: { mtime: number; size: number } }): void => {
  file.stat = { mtime: file.stat.mtime + 1, size: file.stat.size + 1 };
};

function setup(kept = true) {
  const doc: InkDocument = emptyDocument();
  doc.pages = [{ ...blankPage("p1"), backdrop: { kind: "pdf", path: PATH, page: 0 } }];
  if (kept) new SetPagesContents(outlineContents(doc, PATH, V1), "").apply(doc);
  const store = new Map<string, unknown>();
  const file = { stat: { mtime: 1, size: 10 } };
  const state = { doc: doc as InkDocument | null, items: V1, busy: false, notebook: "A" };
  const keep = vi.fn();
  const read = vi.fn(async () => state.items);
  const undo = vi.fn((before: PageContents[]) =>
    new SetPagesContents(before, "").apply(state.doc!),
  );
  const apply = vi.fn((contents: PageContents[]) => {
    new SetPagesContents(contents, "").apply(doc);
    return { undo };
  });
  const app = {
    vault: { getFileByPath: (path: string) => (path === PATH ? file : null) },
    loadLocalStorage: (key: string) => store.get(key) ?? null,
    saveLocalStorage: (key: string, value: unknown) => store.set(key, value),
  } as unknown as App;
  const reopened = () =>
    new PdfOutlineUpdates({
      app: () => app,
      document: () => state.doc,
      busy: () => state.busy,
      notebook: () => state.notebook,
      read,
      keep,
      apply,
    });
  const updates = reopened();
  return { app, doc, file, state, read, keep, apply, undo, updates, reopened };
}

describe("PdfOutlineUpdates", () => {
  beforeEach(() => vi.useRealTimers());

  it("takes a PDF it never looked at as it is, and reads it when its file changed", async () => {
    const { doc, file, state, read, updates } = setup();
    await updates.check();
    expect(read).not.toHaveBeenCalled();
    change(file);
    state.items = V2;
    await updates.check();
    await updates.check();
    expect(read).toHaveBeenCalledTimes(1);
    expect(doc.pages[0].title).toBe("Introduction");
  });

  it("looks once per notebook: a second one on the same PDF follows too", async () => {
    const { file, state, read, updates } = setup();
    await updates.check();
    state.notebook = "B";
    await updates.check();
    change(file);
    await updates.check();
    state.notebook = "A";
    await updates.check();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("keeps what the PDF has when nothing was kept, without a change to undo", async () => {
    const { doc, read, keep, apply, updates } = setup(false);
    await updates.check();
    await updates.check();
    expect(read).toHaveBeenCalledTimes(1);
    expect(keep).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
    expect(doc.pages[0].title).toBeUndefined();
    expect(doc.pages[0].pdfOutline).toEqual([{ title: "Intro", level: 1 }]);
  });

  it("a PDF that could not be read is tried again the next time the notebook opens, not before", async () => {
    const { file, state, read, apply, updates, reopened } = setup();
    await updates.check();
    change(file);
    state.items = V2;
    read.mockRejectedValueOnce(new Error("locked"));
    await updates.check();
    await updates.check();
    expect(read).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
    await reopened().check();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("waits while the user is busy", async () => {
    vi.useFakeTimers();
    const { file, state, read, apply, updates, reopened } = setup();
    await updates.check();
    change(file);
    state.items = V2;
    state.busy = true;
    const done = updates.check();
    await vi.advanceTimersByTimeAsync(6000);
    expect(read).not.toHaveBeenCalled();
    // The app closed while waiting: the change is still to come at the next start.
    state.busy = false;
    await reopened().check();
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    await done;
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("follows a notebook that was renamed and a PDF that was moved", async () => {
    const { app, file, state, read, updates } = setup();
    await updates.check();
    moveOutlineSeen(app, "A", "B");
    moveOutlineSeen(app, "other.pdf", "moved.pdf");
    state.notebook = "B";
    change(file);
    state.items = V2;
    await updates.check();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("Undo works on the notebook read again since, and does nothing twice", async () => {
    const { doc, file, state, undo, updates } = setup();
    await updates.check();
    change(file);
    state.items = V2;
    await updates.check();
    state.doc = structuredClone(doc);
    tapUndo();
    expect(state.doc.pages[0].title).toBe("Intro");
    tapUndo();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("leaves a notebook that may not change, and looks again later", async () => {
    const { doc, file, state, read, apply, updates } = setup();
    await updates.check();
    file.stat = { mtime: 2, size: 11 };
    state.items = V2;
    read.mockImplementationOnce(async () => {
      state.doc = null;
      return V2;
    });
    await updates.check();
    await updates.check();
    expect(apply).not.toHaveBeenCalled();
    state.doc = doc;
    await updates.check();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("waits a moment, once for many calls, and not after it stopped", () => {
    vi.useFakeTimers();
    const { updates } = setup();
    const check = vi.spyOn(updates, "check").mockResolvedValue();
    updates.schedule();
    updates.schedule();
    vi.advanceTimersByTime(5000);
    expect(check).toHaveBeenCalledTimes(1);
    updates.schedule();
    updates.stop();
    vi.advanceTimersByTime(5000);
    expect(check).toHaveBeenCalledTimes(1);
  });
});
