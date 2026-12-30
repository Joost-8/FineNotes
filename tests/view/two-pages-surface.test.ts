/**
 * `src/view/ink-surface.ts` with two pages side by side (discussion #635):
 * the real `layout`, scroller and page jumps in a pane of a given size. Built
 * from the class's prototype with only the state the code reads, as in
 * `ink-surface.test.ts`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type InkDocument, blankPage, emptyDocument } from "../../src/model/document";
import { BoardLayers } from "../../src/model/board-layers";
import type { DocumentLayout } from "../../src/canvas/page-layout";
import { PairRoom } from "../../src/canvas/page-pairs";
import { KineticScroller } from "../../src/canvas/scroll-physics";

vi.mock("obsidian", () => ({ Notice: class {}, Platform: {}, setIcon: () => {} }));

const { InkSurface } = await import("../../src/view/ink-surface");
const { SizeWait } = await import("../../src/view/surface-size");

type State = Record<string, unknown>;

interface Surface extends State {
  pageIndex: number;
  touchedPage: string | null;
  userZoom: number;
  minZoom: number;
  scale: number;
  cssW: number;
  cssH: number;
  doc: InkDocument;
  pageLayout: DocumentLayout;
  scroller: KineticScroller;
  layout(): void;
  goToPage(index: number, animate?: boolean): void;
  goToPagePoint(index: number, y: number): void;
  nextPage(): void;
  previousPage(): void;
  touchPage(at: { x: number; y: number }): void;
  updatePageIndicator(): void;
  layoutStale(): boolean;
  readingPlace(): unknown;
  keepReading(place: unknown): void;
}

let keyboard = false;

function open(pages: number, width: number, height: number, more: Partial<InkDocument> = {}) {
  const doc: InkDocument = {
    ...emptyDocument(),
    pages: Array.from({ length: pages }, (_, i) => blankPage(`p${i + 1}`)),
    twoUp: "auto",
    ...more,
  };
  const pane = { clientWidth: width, clientHeight: height };
  const changed: number[] = [];
  const quiet = {} as State;
  for (const name of [
    "renderAll",
    "schedulePrefetch",
    "settleIfIdle",
    "requestFrame",
    "flashChrome",
    "playJumpArrival",
    "syncInkCursor",
    "reportStatus",
    "reportSizeScale",
    "markCurrentTab",
    "prefetchText",
    "tellPainterScreen",
  ]) {
    quiet[name] = () => undefined;
  }
  const surface = Object.assign(Object.create(InkSurface.prototype) as object, quiet, {
    boardLayers: new BoardLayers(),
    renderer: { setLayout: () => {}, setViewport: () => {}, resize: () => {} },
    surfaceEl: Object.assign(pane, {
      ownerDocument: {
        visibilityState: "visible",
        body: { hasClass: () => keyboard },
        defaultView: window,
      },
    }),
    paperEl: { setCssStyles: () => {} },
    indicatorEl: { setText: () => {}, toggleClass: () => {} },
    toolState: { tool: "pen" },
    callbacks: { onPageChange: (index: number) => changed.push(index) },
    sizeWait: new SizeWait(),
    board: false,
    hudLayouts: 0,
    pairRoom: new PairRoom(),
    holdFitWidth: () => false,
    typingField: () => null,
    topShift: 0,
    doc,
    cssW: 0,
    cssH: 0,
    offsetX: 0,
    viewport: { scrollY: 0, scale: 1, width: 0 },
    direction: "vertical",
    pageLayout: { boxes: [], width: 0, height: 0, direction: "vertical", fitWidth: 0 },
    pageIndex: 0,
    touchedPage: null,
    pinch: null,
    zoomInitialised: false,
    baseScale: 1,
    userZoom: 1,
    minZoom: 1,
    scroller: new KineticScroller(),
  }) as unknown as Surface;
  surface.layout();
  return {
    s: surface,
    changed,
    resize(w: number, h: number) {
      pane.clientWidth = w;
      pane.clientHeight = h;
      surface.layout();
    },
  };
}

/** The page point (page px) in the middle of the pane, on page `index`. */
function middleOn(s: Surface, index: number) {
  const box = s.pageLayout.boxes[index];
  const { x, y } = s.scroller.position;
  return {
    x: (x + s.cssW / 2) / s.scale - box.x,
    y: (y + s.cssH / 2) / s.scale - box.y,
  };
}

function zoomTo(s: Surface, zoom: number): void {
  s.userZoom = zoom;
  (s as unknown as { ensurePaperSize(): void }).ensurePaperSize();
}

beforeEach(() => {
  keyboard = false;
  vi.useFakeTimers();
  vi.stubGlobal("window", {
    devicePixelRatio: 1,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 16),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: number) => clearTimeout(id),
  });
  vi.stubGlobal("document", { body: {} });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("two pages side by side in the surface", () => {
  it("fits both pages of a row to a wide pane, one to an upright one", () => {
    const { s, resize } = open(6, 1180, 820);
    expect(s.pageLayout.pairs).toBe("paired");
    expect(s.pageLayout.width * s.scale).toBeLessThanOrEqual(1180.5);
    resize(820, 1180);
    expect(s.pageLayout.pairs).toBeUndefined();
    expect(open(6, 1180, 820, { twoUp: undefined }).s.pageLayout.pairs).toBeUndefined();
  });

  it("goes to a page, and the page asked for is the current one", () => {
    const { s, changed } = open(6, 1180, 820);
    s.goToPage(3);
    expect(s.pageIndex).toBe(3);
    expect(s.scroller.position.y).toBeGreaterThan(0);
    s.goToPage(2);
    expect(s.pageIndex).toBe(2);
    s.goToPagePoint(5, 300);
    expect(s.pageIndex).toBe(5);
    expect(changed).toEqual([3, 2, 5]);
  });

  it("shows the right page when zoomed in on the left", () => {
    const { s } = open(6, 1180, 820);
    zoomTo(s, 3);
    s.goToPage(0);
    s.goToPage(1);
    expect(s.pageIndex).toBe(1);
    const box = s.pageLayout.boxes[1];
    expect(s.scroller.position.x).toBeGreaterThanOrEqual(box.x * s.scale - 1);
  });

  it("steps by rows with both pages in view, and stops at the ends", () => {
    const { s } = open(5, 1180, 820);
    const turn = (step: 1 | -1) =>
      (s as unknown as { pageStep(step: 1 | -1): number }).pageStep(step);
    expect(turn(1)).toBe(2);
    s.goToPage(4);
    expect(turn(1)).toBe(4);
    expect(turn(-1)).toBe(2);
  });

  it("makes the page written on or tapped the current one", () => {
    const { s } = open(4, 1180, 820);
    const right = s.pageLayout.boxes[1];
    s.touchPage({ x: right.x + 50, y: right.y + 50 });
    s.updatePageIndicator();
    expect(s.pageIndex).toBe(1);
    // The desk between pages is no page.
    s.touchPage({ x: 1, y: 1 });
    s.updatePageIndicator();
    expect(s.pageIndex).toBe(1);
  });

  it("keeps the page being read when the tablet turns, there and back", () => {
    const { s, resize } = open(12, 1180, 820);
    s.goToPage(7);
    resize(820, 1180);
    expect(s.pageIndex).toBe(7);
    resize(1180, 820);
    expect(s.pageIndex).toBe(7);
    expect(s.pageLayout.pairs).toBe("paired");
  });

  it("keeps the row when the tablet turns with a bigger page below, there and back", () => {
    const pages = Array.from({ length: 12 }, (_, i) => {
      const page = blankPage(`p${i + 1}`);
      // A slide before each A4 page: upright, the A4 page covers more of the view.
      if (i % 2 === 1) page.geometry = { width: 1024, height: 576 };
      return page;
    });
    for (const [w, h] of [
      [1180, 820],
      [820, 1180],
    ]) {
      const { s, resize } = open(0, w, h, { pages });
      s.goToPage(3);
      resize(h, w);
      resize(w, h);
      const box = s.pageLayout.boxes[3];
      const { y } = s.scroller.position;
      expect(box.y * s.scale).toBeGreaterThanOrEqual(y);
      expect(box.y * s.scale).toBeLessThan(y + 60);
    }
  });

  it("zoomed in, keeps the size and the spot in the middle when the tablet turns", () => {
    const { s, resize } = open(12, 1180, 820);
    s.goToPage(7);
    zoomTo(s, 4);
    const box = s.pageLayout.boxes[7];
    s.scroller.setPosition((box.x + 300) * s.scale - 1180 / 2, (box.y + 500) * s.scale - 820 / 2);
    (s as unknown as { syncViewport(): void }).syncViewport();
    expect(s.pageIndex).toBe(7);
    const { scale } = s;
    resize(820, 1180);
    expect(s.pageIndex).toBe(7);
    expect(s.scale).toBeCloseTo(scale, 5);
    expect(middleOn(s, 7).x).toBeCloseTo(300, 0);
    expect(middleOn(s, 7).y).toBeCloseTo(500, 0);
  });

  it("does not take an open keyboard for a wide pane", () => {
    const { s, resize } = open(6, 820, 1180);
    keyboard = true;
    resize(820, 600);
    expect(s.pageLayout.pairs).toBeUndefined();
    keyboard = false;
    resize(820, 1180);
    expect(s.pageLayout.pairs).toBeUndefined();
  });

  it("turned on while a field is typed in, it shows at once", () => {
    const { s } = open(6, 1180, 820, { twoUp: undefined });
    keyboard = true;
    s.doc.twoUp = "auto";
    expect(s.layoutStale()).toBe(true);
    s.layout();
    expect(s.pageLayout.pairs).toBe("paired");
  });

  it("turned upright while a field is typed in, it lays out again when typing ends", () => {
    const { s, resize } = open(6, 1180, 820);
    keyboard = true;
    // Upright with the keyboard up the pane still looks wide.
    resize(820, 700);
    keyboard = false;
    Object.assign(s.surfaceEl as object, { clientHeight: 1180 });
    vi.advanceTimersByTime(1000);
    expect(s.pageLayout.pairs).toBeUndefined();
  });

  it("keeps the page being read when a page goes in before it", () => {
    const { s } = open(6, 1180, 820);
    s.goToPage(3);
    const place = s.readingPlace();
    s.doc.pages.splice(1, 0, blankPage("new"));
    expect(s.layoutStale()).toBe(true);
    s.layout();
    s.keepReading(place);
    expect(s.doc.pages[s.pageIndex].id).toBe("p4");
  });

  it("knows its layout is stale when the setting changes, and lays out anew", () => {
    const { s } = open(6, 1180, 820);
    s.goToPage(3);
    expect(s.layoutStale()).toBe(false);
    s.doc.twoUp = "alone";
    expect(s.layoutStale()).toBe(true);
    s.layout();
    expect(s.pageLayout.pairs).toBe("alone");
    expect(s.pageIndex).toBe(3);
    s.doc.joined = true;
    s.layout();
    expect(s.pageLayout.pairs).toBeUndefined();
    expect(s.pageIndex).toBe(3);
  });
});
