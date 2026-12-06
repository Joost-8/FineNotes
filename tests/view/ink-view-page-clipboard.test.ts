/**
 * Copy page and Paste page through the notebook view's page menu
 * (FineNotes#387): a page copied in one notebook view is pasted after a page
 * of another, as one undo step, and a protected or single-page notebook is
 * handled as the menu promises. The views are built from their prototype,
 * with the surface as a stub.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notices, resetFakes } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { InkView } = await import("../../src/view/ink-view");
const { blankPage, emptyDocument } = await import("../../src/model/document");
const { History } = await import("../../src/model/history");
const { pageClipboard } = await import("../../src/model/page-clipboard");

type Command = { apply(doc: unknown): void; invert(doc: unknown): void };
type Doc = ReturnType<typeof emptyDocument>;

/** The member a test reaches that TypeScript keeps private. */
interface Inside {
  pageAction(action: string, index: number, anchor: unknown): void;
}

function viewOf(doc: Doc, { protectedNote = false } = {}) {
  const history = new History();
  const shown: number[] = [];
  const surface = {
    document: doc,
    applyCommand: (command: Command) => history.push(doc, command as never),
    goToPage: (index: number) => shown.push(index),
  };
  const saves = vi.fn();
  const view = Object.assign(Object.create(InkView.prototype) as object, {
    surface,
    requestSave: saves,
    refuseOnPdfTab: () => false,
    isProtected: () => protectedNote,
    sidebar: { flush: vi.fn() },
  }) as unknown as Inside;
  return { view, history, shown, saves };
}

function lecture(): Doc {
  const doc = emptyDocument();
  const slide = blankPage("p2");
  slide.backdrop = { kind: "pdf", path: "Lectures/Week 1.pdf", page: 3 };
  slide.strokes.push({
    id: "s1",
    color: "#d33",
    size: 3,
    tool: "pen",
    pts: [1, 2, 0.5, 3, 4, 0.5],
  });
  doc.pages.push(slide);
  return doc;
}

beforeEach(() => {
  resetFakes();
  pageClipboard.clear();
});

afterEach(() => {
  pageClipboard.clear();
});

describe("Copy page and Paste page", () => {
  it("copies a page in one notebook and pastes it after a page of another", () => {
    const from = viewOf(lecture());
    const toDoc = emptyDocument();
    toDoc.pages.push(blankPage("p2"));
    const to = viewOf(toDoc);

    from.view.pageAction("copy-page", 1, null);
    expect(notices.map((n) => n.message)).toEqual(["Page 2 copied."]);
    expect(pageClipboard.isEmpty).toBe(false);

    to.view.pageAction("paste-page", 0, null);
    expect(toDoc.pages).toHaveLength(3);
    expect(toDoc.pages[1].backdrop).toEqual({ kind: "pdf", path: "Lectures/Week 1.pdf", page: 3 });
    expect(toDoc.pages[1].strokes).toHaveLength(1);
    expect(to.shown).toEqual([1]);
    expect(to.saves).toHaveBeenCalled();

    to.history.undo(toDoc);
    expect(toDoc.pages.map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  it("copies from a protected notebook but pastes nothing into one", () => {
    const locked = viewOf(lecture(), { protectedNote: true });
    locked.view.pageAction("copy-page", 1, null);
    expect(pageClipboard.isEmpty).toBe(false);
    const before = locked.saves.mock.calls.length;
    locked.view.pageAction("paste-page", 0, null);
    expect(locked.saves.mock.calls.length).toBe(before);
  });

  it("pastes nothing when nothing was copied", () => {
    const doc = emptyDocument();
    const { view, saves } = viewOf(doc);
    view.pageAction("paste-page", 0, null);
    expect(doc.pages).toHaveLength(1);
    expect(saves).not.toHaveBeenCalled();
  });

  it("refuses a paste into a single page, saying why", () => {
    const from = viewOf(lecture());
    from.view.pageAction("copy-page", 1, null);
    const single = emptyDocument();
    single.single = true;
    const { view } = viewOf(single);
    view.pageAction("paste-page", 0, null);
    expect(single.pages).toHaveLength(1);
    expect(notices.at(-1)?.message).toBe("That is a single page, which takes no more pages.");
  });
});
