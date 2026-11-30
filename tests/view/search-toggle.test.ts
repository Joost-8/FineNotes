/**
 * `src/view/search-panel.ts` (`SearchOpenGate`) & `src/view/ink-view.ts`:
 * tapping the toolbar search icon toggles the search sidebar closed when open,
 * and cancels any in-flight `openSearch()` index read so Search never reopens
 * after the user closes it.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { SearchOpenGate } = await import("../../src/view/search-panel");
const { InkView } = await import("../../src/view/ink-view");

describe("SearchOpenGate & InkView.openSearch", () => {
  it("closes an open search panel on toggle and opens when closed", () => {
    const gate = new SearchOpenGate();
    const close = vi.fn();
    const open = vi.fn();

    gate.toggle({ isOpen: true, close }, open);
    expect(close).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();

    gate.toggle({ isOpen: false, close }, open);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("cancels an in-flight openSearch when toggled closed before the index resolves", async () => {
    let resolveIndex: (pages: unknown[]) => void = () => undefined;
    const show = vi.fn();
    const close = vi.fn();
    const surface = { document: { pages: [] }, setSearchHits: vi.fn() };
    const gate = new SearchOpenGate();
    const view = Object.create(InkView.prototype) as Record<string, unknown>;
    view.file = { path: "note.notebook" };
    view.surface = surface;
    view.searchBody = {};
    view.plugin = { settings: { searchLayout: "sidebar" } };
    view.lastSearch = "";
    view.searchGate = gate;
    view.searchPanel = { isOpen: false, show, close, setIndex: vi.fn() };
    view.showTab = vi.fn();
    view.notebookTextIndex = vi.fn(
      () =>
        new Promise<unknown[]>((resolve) => {
          resolveIndex = resolve;
        }),
    );
    view.readPdfSearchText = vi.fn();

    const pending = (view as { openSearch(): Promise<void> }).openSearch();
    gate.toggle(view.searchPanel as { isOpen: boolean; close(): void }, () => undefined);
    resolveIndex([]);
    await pending;

    expect(show).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("syncDockedInsets search mark", () => {
  it("marks the search button while the sidebar is open and clears it on close", async () => {
    const { syncDockedInsets } = await import("../../src/view/search-panel");
    const toolbar = {
      setThumbnailsOpen: vi.fn(),
      setSideInset: vi.fn(),
      setSearchOpen: vi.fn(),
    };
    const el = { offsetWidth: 300, ownerDocument: {} } as unknown as HTMLElement;
    syncDockedInsets(toolbar, null, null, { isOpen: true, el });
    expect(toolbar.setSearchOpen).toHaveBeenLastCalledWith(true);
    syncDockedInsets(toolbar, null, null, { isOpen: false, el });
    expect(toolbar.setSearchOpen).toHaveBeenLastCalledWith(false);
    syncDockedInsets(toolbar, null, null, null);
    expect(toolbar.setSearchOpen).toHaveBeenLastCalledWith(false);
  });
});
