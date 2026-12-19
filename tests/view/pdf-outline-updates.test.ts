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
vi.stubGlobal("createFragment", () => null);
vi.stubGlobal("window", globalThis);
const { PdfOutlineUpdates } = await import("../../src/view/pdf-outline-updates");

const PATH = "book.pdf";
const V1: OutlineItem[] = [{ title: "Intro", depth: 1, page: 0 }];
const V2: OutlineItem[] = [{ title: "Introduction", depth: 1, page: 0 }];

function setup(kept = true) {
  const doc: InkDocument = emptyDocument();
  doc.pages = [{ ...blankPage("p1"), backdrop: { kind: "pdf", path: PATH, page: 0 } }];
  if (kept) new SetPagesContents(outlineContents(doc, PATH, V1), "").apply(doc);
  const store = new Map<string, unknown>();
  const file = { stat: { mtime: 1, size: 10 } };
  const state = { doc: doc as InkDocument | null, items: V1 };
  const read = vi.fn(async () => state.items);
  const apply = vi.fn((contents: PageContents[]) => {
    new SetPagesContents(contents, "").apply(doc);
    return () => undefined;
  });
  const app = {
    vault: { getFileByPath: (path: string) => (path === PATH ? file : null) },
    loadLocalStorage: (key: string) => store.get(key) ?? null,
    saveLocalStorage: (key: string, value: unknown) => store.set(key, value),
  } as unknown as App;
  const updates = new PdfOutlineUpdates({
    app: () => app,
    document: () => state.doc,
    read,
    apply,
  });
  return { doc, file, state, read, apply, updates };
}

describe("PdfOutlineUpdates", () => {
  beforeEach(() => vi.useRealTimers());

  it("reads a PDF once, and again only when its file changed", async () => {
    const { doc, file, state, read, apply, updates } = setup();
    await updates.check();
    await updates.check();
    expect(read).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
    file.stat = { mtime: 2, size: 11 };
    state.items = V2;
    await updates.check();
    expect(read).toHaveBeenCalledTimes(2);
    expect(doc.pages[0].title).toBe("Introduction");
  });

  it("never reads one nothing was kept of until it changes", async () => {
    const { file, read, updates } = setup(false);
    await updates.check();
    expect(read).not.toHaveBeenCalled();
    file.stat = { mtime: 2, size: 11 };
    await updates.check();
    expect(read).toHaveBeenCalledTimes(1);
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
