/**
 * Only the search result pressed last moves the view (discussion #400): an
 * earlier one whose page text was read late lit its page and flew back there.
 */

import { describe, expect, it, vi } from "vitest";
import { SearchJump } from "../../src/view/search-jump";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkView } = await import("../../src/view/ink-view");

const page = (): HTMLElement => new EventTarget() as unknown as HTMLElement;

describe("SearchJump", () => {
  it("is over once a newer jump begins, it is cancelled, or the page is touched or scrolled", () => {
    const jumps = new SearchJump();
    const el = page();
    const first = jumps.begin(1, el, 0);
    const second = jumps.begin(2, el, 10);
    expect([first.alive(), second.alive()]).toEqual([false, true]);
    jumps.cancel(20);
    expect(second.alive()).toBe(false);
    for (const type of ["pointerdown", "wheel"]) {
      const jump = jumps.begin(3, el);
      el.dispatchEvent(new Event(type));
      expect(jump.alive()).toBe(false);
    }
  });

  it("knows the view may still be on its way to another page", () => {
    const jumps = new SearchJump();
    const el = page();
    expect(jumps.begin(1, el, 0).moving).toBe(false);
    expect(jumps.begin(2, el, 100).moving).toBe(true);
    expect(jumps.begin(2, el, 200).moving).toBe(false);
    jumps.cancel(300);
    expect(jumps.begin(5, el, 700).moving).toBe(true);
    jumps.cancel(800);
    expect(jumps.begin(6, el, 2000).moving).toBe(false);
  });
});

describe("InkView.showSearchHits", () => {
  function harness() {
    const waiting = new Map<number, () => void>();
    const pages = [0, 1].map((n) => ({
      id: `p${n}`,
      geometry: { width: 100, height: 100 },
      backdrop: { kind: "pdf", path: "a.pdf", page: n },
      strokes: [],
      textBoxes: [],
    }));
    const surface = {
      document: { pages },
      currentPage: 0,
      surfaceEl: page(),
      goToPage: vi.fn(),
      setSearchHits: vi.fn(),
    };
    const view = Object.assign(Object.create(InkView.prototype) as object, {
      surface,
      searchJump: new SearchJump(),
      pageReadings: new Map(),
      plugin: { settings: { handwritingOnDevice: false } },
      notebookTextIndex: () => Promise.resolve([]),
      pdfText: {
        layout: (backdrop: { page: number }) =>
          new Promise((resolve) => {
            waiting.set(backdrop.page, () => resolve({ chars: [], lines: [] }));
          }),
      },
    }) as unknown as { showSearchHits(index: number, query: string): Promise<void> };
    const lit = (): unknown[] =>
      surface.setSearchHits.mock.calls.map((call) => call[0]).filter((id) => id !== null);
    return { view, surface, waiting, lit };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("lights the result pressed last, whichever is read first", async () => {
    const { view, waiting, lit, surface } = harness();
    const first = view.showSearchHits(0, "tcp");
    const second = view.showSearchHits(1, "tcp");
    await settle();
    waiting.get(1)?.();
    await second;
    waiting.get(0)?.();
    await first;
    expect(lit()).toEqual(["p1"]);
    expect(surface.goToPage.mock.calls.at(-1)?.[0]).toBe(1);
  });

  it("leaves the view alone once the page was touched", async () => {
    const { view, waiting, lit, surface } = harness();
    const jump = view.showSearchHits(1, "tcp");
    await settle();
    surface.surfaceEl.dispatchEvent(new Event("pointerdown"));
    waiting.get(1)?.();
    await jump;
    expect(lit()).toEqual([]);
  });
});
