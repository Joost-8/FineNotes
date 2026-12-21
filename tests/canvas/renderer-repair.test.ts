/**
 * Painting again only what changed. A changed area of a page is painted
 * again in place on the tiles over it, clipped to the whole px it covers;
 * while the view stays, the dry layer draws only those px again; a sharper
 * PDF raster waits for a frame with the time; and after a zoom settles, the
 * last level's tiles stand in, scaled, for the new ones not made yet.
 *
 * Measured in a harness with Obsidian's pdf.js and the CPU slowed 4x, an
 * eraser pass over a page of 845 strokes took 3.6 s of main-thread time
 * before this and 0.9 s after; a zoom on stacked highlights settled in one
 * frame of half a second, now in frames of under 70 ms.
 *
 * `draw-log.ts` records every draw, and every canvas made.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentLayout } from "../../src/canvas/page-layout";
import { type BackdropPainter, Renderer } from "../../src/canvas/renderer";
import {
  type Bounds,
  type InkDocument,
  type Page,
  blankPage,
  emptyDocument,
} from "../../src/model/document";
import { DrawLog, LoggedPath2D } from "./draw-log";

const globals = globalThis as unknown as Record<string, unknown>;
let log: DrawLog;
let made = 0;

beforeEach(() => {
  log = new DrawLog();
  made = 0;
  globals.Path2D = LoggedPath2D;
  globals.createEl = () => {
    made++;
    return log.canvas();
  };
});

afterEach(() => {
  delete globals.Path2D;
  delete globals.createEl;
  vi.restoreAllMocks();
});

const TOP = "#c92a2a";
const LOW = "#1971c2";

function line(y: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 40; i++) out.push(40 + i * 20, y + 4 * Math.sin(i / 3), 0.5);
  return out;
}

/** A page of two by two tiles at level 1 (512 px a tile), a stroke near its top and one near its foot. */
function page(): Page {
  return {
    ...blankPage("a", { width: 900, height: 1000 }),
    strokes: [
      { id: "top", color: TOP, size: 3, tool: "pen", pts: line(100) },
      { id: "low", color: LOW, size: 3, tool: "pen", pts: line(900) },
    ],
  };
}

const LAYOUT: DocumentLayout = {
  boxes: [{ index: 0, id: "a", x: 0, y: 0, width: 900, height: 1000 }],
  width: 900,
  height: 1000,
  direction: "vertical",
  fitWidth: 900,
};

function setUp(): { renderer: Renderer; doc: InkDocument } {
  const doc = emptyDocument(900);
  doc.pages = [page()];
  const renderer = new Renderer(log.canvas("bd"), log.canvas("dry"), log.canvas("wet"), false);
  renderer.resize(900, 1000, 1);
  renderer.setLayout(LAYOUT);
  renderer.setViewport({ scrollY: 0, scale: 1, width: 900 }, 0);
  renderer.renderDocument(doc, false);
  log.lines.length = 0;
  made = 0;
  return { renderer, doc };
}

/** The lines a canvas got, by its name in the log. */
function linesOf(name: string): string[] {
  return log.lines.filter((l) => l.startsWith(`${name} `));
}

describe("a changed area is painted again in place", () => {
  it("on the tile over it alone, clipped to its px, and no canvas is made", () => {
    const { renderer, doc } = setUp();
    renderer.invalidateRegion(0, { minX: 100, minY: 90, maxX: 140, maxY: 110 });
    renderer.renderDocument(doc, false);
    expect(made).toBe(0);
    const drawn = log.lines.join("\n");
    // Only the top stroke reaches into the area; the one 800 px below does not.
    expect(drawn).toContain(`fillStyle=${TOP}`);
    expect(drawn).not.toContain(`fillStyle=${LOW}`);
    // The area padded by the widest ink (24 page px), whole px, then cleared.
    expect(drawn).toContain("clip nonzero [R(76,66 164,66 164,134 76,134)]");
    expect(drawn).toContain("clearRect 76,66 164,66 164,134 76,134");
  });

  it("a tall cover tape, even once erased, widens the area by half its height", () => {
    const { renderer, doc } = setUp();
    const tape = {
      id: "t",
      color: "#e6d3a3",
      size: 72,
      tool: "tape" as const,
      pts: [100, 100, 0.5, 300, 100, 0.5],
    };
    doc.pages[0].strokes.push(tape);
    renderer.invalidateRegion(0, { minX: 100, minY: 100, maxX: 300, maxY: 100 });
    renderer.renderDocument(doc, false);
    // Erased: no longer on the page when its tiles are repaired.
    doc.pages[0].strokes.pop();
    log.lines.length = 0;
    renderer.invalidateRegion(0, { minX: 100, minY: 100, maxX: 300, maxY: 100 });
    renderer.renderDocument(doc, false);
    // 36 px either side of the tape's line, and 2 for its edge: not INK_PAD's 24.
    expect(log.lines.join("\n")).toContain("clearRect 62,62 338,62 338,138 62,138");
  });

  it("a broad highlighter, even once erased, widens the area past INK_PAD", () => {
    const { renderer, doc } = setUp();
    const highlight = {
      id: "h",
      color: "#ffe066",
      size: 60,
      tool: "highlighter" as const,
      pts: [100, 100, 0.5, 300, 100, 0.5],
    };
    doc.pages[0].strokes.push(highlight);
    renderer.invalidateRegion(0, { minX: 100, minY: 100, maxX: 300, maxY: 100 });
    renderer.renderDocument(doc, false);
    doc.pages[0].strokes.pop();
    log.lines.length = 0;
    renderer.invalidateRegion(0, { minX: 100, minY: 100, maxX: 300, maxY: 100 });
    renderer.renderDocument(doc, false);
    // 0.75 of its 60 px and 2 for its edge: 47 px round its line, not 24.
    expect(log.lines.join("\n")).toContain("clearRect 53,53 347,53 347,147 53,147");
  });

  it("an exact area is painted as given, with nothing round it", () => {
    const { renderer, doc } = setUp();
    renderer.invalidateArea(0, { minX: 100, minY: 90, maxX: 140, maxY: 110 });
    renderer.renderDocument(doc, false);
    expect(log.lines.join("\n")).toContain("clearRect 100,90 140,90 140,110 100,110");
  });

  it("on the dry layer only there, while the view stays", () => {
    const { renderer, doc } = setUp();
    renderer.invalidateArea(0, { minX: 100, minY: 90, maxX: 140, maxY: 110 });
    renderer.renderDocument(doc, false);
    const dry = linesOf("dry");
    // One px round it, for the page's soft edge.
    expect(dry[0]).toBe("dry clip nonzero [R(99,89 141,89 141,111 99,111)]");
    // The tile over it is drawn again; the one below it is not.
    expect(dry.filter((l) => l.includes("drawImage el") && !l.includes("el1["))).toHaveLength(1);
  });

  it("and nothing at all when nothing changed", () => {
    const { renderer, doc } = setUp();
    expect(renderer.renderDocument(doc, false)).toBe(true);
    expect(linesOf("dry")).toHaveLength(0);
  });

  it("a moved view paints the whole dry layer", () => {
    const { renderer, doc } = setUp();
    renderer.invalidateArea(0, { minX: 100, minY: 90, maxX: 140, maxY: 110 });
    renderer.setViewport({ scrollY: 40, scale: 1, width: 900 }, 0);
    renderer.renderDocument(doc, false);
    const dry = linesOf("dry");
    expect(dry.some((l) => l.startsWith("dry clip"))).toBe(false);
    expect(dry[0]).toContain("dry fillRect 0,0 900,0 900,1000 0,1000");
  });
});

describe("a sharper backdrop is painted when a frame has the time", () => {
  it("shown as it is past the budget, and the frame says it is not done", () => {
    const { renderer, doc } = setUp();
    renderer.refreshPage(0);
    expect(renderer.renderDocument(doc, false, undefined, null, undefined, -1)).toBe(false);
    expect(log.lines.some((l) => l.includes("clearRect"))).toBe(false);
    // The next paint with time for it paints the page again, in place.
    log.lines.length = 0;
    expect(renderer.renderDocument(doc, false)).toBe(true);
    expect(made).toBe(0);
    // The page's four tiles (two by two at level 1), each cleared and painted.
    expect(log.lines.filter((l) => l.includes(" clearRect "))).toHaveLength(4);
  });
});

describe("a frame with time for only one tile", () => {
  interface Cached {
    label: string;
    pageId: string;
    x: number;
    y: number;
  }

  function cached(renderer: Renderer): Cached[] {
    const tiles = (
      renderer as unknown as {
        tiles: {
          values(): IterableIterator<{
            pageId: string;
            canvas: object;
            rect: { x: number; y: number };
          }>;
        };
      }
    ).tiles;
    return [...tiles.values()].map((tile) => ({
      label: log.nameOf(tile.canvas),
      pageId: tile.pageId,
      x: tile.rect.x,
      y: tile.rect.y,
    }));
  }

  /** A clock that ticks 8 ms on every read: the budget's 10 ms runs out after one repair. */
  function oneRepair(run: () => void): void {
    let t = 0;
    vi.spyOn(performance, "now").mockImplementation(() => {
      const value = t;
      t += 8;
      return value;
    });
    run();
  }

  function setup(pages: Page[], layout: DocumentLayout): { renderer: Renderer; doc: InkDocument } {
    const doc = emptyDocument(500);
    doc.pages = pages;
    const renderer = new Renderer(log.canvas("bd"), log.canvas("dry"), log.canvas("wet"), false);
    renderer.resize(500, layout.height, 1);
    renderer.setLayout(layout);
    renderer.setViewport({ scrollY: 0, scale: 1, width: 500 }, 0);
    renderer.setPainter({
      paint: () => undefined,
      prepare: () => undefined,
    });
    renderer.renderDocument(doc, false);
    return { renderer, doc };
  }

  it("repairs the page the view is moving towards before the one it is leaving", () => {
    const pages = ["a", "b"].map((id) => blankPage(id, { width: 500, height: 500 }));
    const layout: DocumentLayout = {
      boxes: pages.map((page, index) => ({
        index,
        id: page.id,
        x: 0,
        y: index * 500,
        width: 500,
        height: 500,
      })),
      width: 500,
      height: 1000,
      direction: "vertical",
      fitWidth: 500,
    };
    const { renderer, doc } = setup(pages, layout);
    const tile = (id: string): string => cached(renderer).find((t) => t.pageId === id)!.label;
    const top = tile("a");
    const bottom = tile("b");
    const clear = (label: string): boolean =>
      log.lines.some((line) => line.startsWith(`${label} clearRect `));
    // Down: the page entering from below is repaired first.
    renderer.setViewport({ scrollY: 0, scale: 1, width: 500 }, 0);
    renderer.refreshPage(0);
    renderer.refreshPage(1);
    log.lines.length = 0;
    renderer.setViewport({ scrollY: 100, scale: 1, width: 500 }, 0);
    oneRepair(() => renderer.renderDocument(doc, false, undefined, null, undefined, 10));
    expect(clear(bottom)).toBe(true);
    expect(clear(top)).toBe(false);
    // Up: the page entering from above is repaired first.
    renderer.refreshPage(0);
    renderer.refreshPage(1);
    log.lines.length = 0;
    renderer.setViewport({ scrollY: 0, scale: 1, width: 500 }, 0);
    oneRepair(() => renderer.renderDocument(doc, false, undefined, null, undefined, 10));
    expect(clear(top)).toBe(true);
    expect(clear(bottom)).toBe(false);
  });

  it("repairs the lower tiles of a page first while scrolling down", () => {
    const page = blankPage("tall", { width: 500, height: 1600 });
    const layout: DocumentLayout = {
      boxes: [{ index: 0, id: page.id, x: 0, y: 0, width: 500, height: 1600 }],
      width: 500,
      height: 1600,
      direction: "vertical",
      fitWidth: 500,
    };
    const { renderer, doc } = setup([page], layout);
    const tiles = cached(renderer);
    const bottom = tiles.reduce((a, b) => (b.y > a.y ? b : a)).label;
    const leaving = tiles.find((t) => t.y === 512)!.label;
    renderer.refreshPage(0);
    log.lines.length = 0;
    renderer.setViewport({ scrollY: 700, scale: 1, width: 500 }, 0);
    oneRepair(() => renderer.renderDocument(doc, false, undefined, null, undefined, 10));
    expect(log.lines.some((line) => line.startsWith(`${bottom} clearRect `))).toBe(true);
    expect(log.lines.some((line) => line.startsWith(`${leaving} clearRect `))).toBe(false);
  });

  it("repairs a tile on screen before one below the view in the overscan", () => {
    const page = blankPage("tall", { width: 500, height: 2000 });
    const layout: DocumentLayout = {
      boxes: [{ index: 0, id: page.id, x: 0, y: 0, width: 500, height: 2000 }],
      width: 500,
      height: 2000,
      direction: "vertical",
      fitWidth: 500,
    };
    const doc = emptyDocument(500);
    doc.pages = [page];
    const renderer = new Renderer(log.canvas("bd"), log.canvas("dry"), log.canvas("wet"), false);
    renderer.useOverscan(true);
    renderer.resize(500, 450, 1);
    renderer.setLayout(layout);
    renderer.setViewport({ scrollY: 0, scale: 1, width: 500 }, 0);
    renderer.setPainter({ paint: () => undefined, prepare: () => undefined });
    renderer.renderDocument(doc, false);
    const tiles = cached(renderer);
    const onScreen = tiles.find((t) => t.y === 0)!.label;
    const below = tiles.find((t) => t.y === 512)!.label;
    renderer.refreshPage(0);
    log.lines.length = 0;
    renderer.setViewport({ scrollY: 20, scale: 1, width: 500 }, 0);
    oneRepair(() => renderer.renderDocument(doc, false, undefined, null, undefined, 10));
    expect(log.lines.some((line) => line.startsWith(`${onScreen} clearRect `))).toBe(true);
    expect(log.lines.some((line) => line.startsWith(`${below} clearRect `))).toBe(false);
  });

  it("finishes a row's right-hand tiles while moving down, instead of starting a new row each frame", () => {
    const page = blankPage("wide", { width: 1200, height: 4000 });
    const layout: DocumentLayout = {
      boxes: [{ index: 0, id: page.id, x: 0, y: 0, width: 1200, height: 4000 }],
      width: 1200,
      height: 4000,
      direction: "vertical",
      fitWidth: 1200,
    };
    const doc = emptyDocument(1200);
    doc.pages = [page];
    const renderer = new Renderer(log.canvas("bd"), log.canvas("dry"), log.canvas("wet"), false);
    renderer.resize(1200, 600, 1);
    renderer.setLayout(layout);
    renderer.setViewport({ scrollY: 0, scale: 1, width: 1200 }, 0);
    renderer.setPainter({ paint: () => undefined, prepare: () => undefined });
    let t = 0;
    vi.spyOn(performance, "now").mockImplementation(() => {
      const value = t;
      t += 8;
      return value;
    });
    // Each frame enters from below with time for one tile: a motion sort that
    // starts the new bottom row's left tile every frame never reaches the
    // right-hand column of the row already begun.
    for (let frame = 0; frame < 5; frame++) {
      t = 0;
      renderer.setViewport({ scrollY: 250 * (frame + 1), scale: 1, width: 1200 }, 0);
      renderer.renderDocument(doc, false, undefined, null, undefined, 10);
    }
    const made = cached(renderer).map((tile) => `${tile.x},${tile.y}`);
    expect(made).toContain("0,1024");
    expect(made).toContain("512,1024");
    expect(made).toContain("1024,1024");
  });
});

describe("every page's look changes (writing guides)", () => {
  it("what is on screen is painted again in place in the next frame, whatever the budget", () => {
    const { renderer, doc } = setUp();
    renderer.refreshAll();
    log.lines.length = 0;
    // No time at all, and still the four tiles change now: none made, none freed.
    renderer.renderDocument(doc, false, undefined, null, undefined, -1);
    expect(made).toBe(0);
    expect(log.lines.filter((l) => l.includes(" clearRect "))).toHaveLength(4);
    expect(log.lines.some((l) => /^el\d+\.width = 0$/.test(l))).toBe(false);
  });
});

describe("after a zoom settles", () => {
  it("the last level's tiles stand in, scaled, until the new ones are made", () => {
    const { renderer, doc } = setUp();
    renderer.setViewport({ scrollY: 0, scale: 1.5, width: 900 }, 0);
    renderer.settle();
    // No time for any new tile: the old ones are drawn in their place.
    expect(renderer.renderDocument(doc, false, undefined, null, undefined, -1)).toBe(false);
    const standIns = linesOf("dry").filter(
      (l) => /drawImage el\d+\[/.test(l) && !l.includes("el1["),
    );
    expect(standIns.length).toBeGreaterThan(0);
    expect(made).toBe(0);
    // With the time, the new level is made, and the old tiles are let go.
    log.lines.length = 0;
    expect(renderer.renderDocument(doc, false)).toBe(true);
    expect(made).toBeGreaterThan(0);
    expect(log.lines.some((l) => /^el\d+\.width = 0$/.test(l))).toBe(true);
    expect(renderer.stats().level).toBe(1.5);
  });

  it("a stand-in over a changed area goes: it would show what changed", () => {
    const { renderer } = setUp();
    renderer.setViewport({ scrollY: 0, scale: 1.5, width: 900 }, 0);
    renderer.settle();
    const tiles = renderer.stats().tiles;
    renderer.invalidateRegion(0, { minX: 100, minY: 90, maxX: 140, maxY: 110 });
    expect(renderer.stats().tiles).toBe(tiles - 1);
  });
});

describe("a PDF raster that lands", () => {
  it("paints again what it covers and two px round it, no ink's reach", () => {
    const { renderer, doc } = setUp();
    const painter: BackdropPainter = { paint: () => undefined };
    renderer.setPainter(painter);
    renderer.renderDocument(doc, false);
    log.lines.length = 0;
    renderer.invalidateBackdrop(0, { minX: 200, minY: 200, maxX: 300, maxY: 300 });
    renderer.renderDocument(doc, false);
    expect(log.lines.join("\n")).toContain("clearRect 198,198 302,198 302,302 198,302");
  });
});

describe("a whole-page preview's repair", () => {
  it("asks the backdrop for its stale area alone, which is what dark pages invert", () => {
    const { renderer, doc } = setUp();
    const regions: Array<Bounds | undefined> = [];
    renderer.setPainter({
      paint: (_ctx, _backdrop, _geometry, _weight, target) => {
        regions.push(target?.region);
      },
    });
    // Zoomed out with no tiles at the new level: the whole-page stand-in is drawn.
    renderer.setViewport({ scrollY: 0, scale: 0.5, width: 900 }, 0);
    renderer.renderDocument(doc, false);
    const area = { minX: 100, minY: 100, maxX: 300, maxY: 200 };
    renderer.invalidateArea(0, area);
    regions.length = 0;
    renderer.renderDocument(doc, false);
    // The preview is repaired first, and the painter is told the stale rectangle
    // (out to the preview's device px), never the whole page: every pixel of the
    // region it is given is mapped to night, so the rest would be mapped twice
    // and come out light again.
    expect(regions[0]).toBeDefined();
    expect(regions[0]!.minX).toBeLessThanOrEqual(area.minX);
    expect(regions[0]!.minY).toBeLessThanOrEqual(area.minY);
    expect(regions[0]!.maxX).toBeGreaterThanOrEqual(area.maxX);
    expect(regions[0]!.maxY).toBeGreaterThanOrEqual(area.maxY);
    expect(regions[0]!.maxX - regions[0]!.minX).toBeLessThan(300);
    expect(regions[0]!.maxY - regions[0]!.minY).toBeLessThan(200);
  });
});
