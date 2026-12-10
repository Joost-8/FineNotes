/**
 * Layers on boards in the renderer (FineNotes#440): each layer's pictures
 * and ink are painted above the layers under it, a layer hidden on this
 * device is left out of the tiles and thumbnails, and pictures in front of
 * the ink stay above every layer's ink.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DocumentLayout } from "../../src/canvas/page-layout";
import { type ImagePainter, Renderer, renderPageThumbnail } from "../../src/canvas/renderer";
import { type Page, blankPage, emptyDocument } from "../../src/model/document";
import { FIRST_LAYER, onTopLayer } from "../../src/model/layers";
import { DrawLog, LoggedPath2D } from "./draw-log";

const globals = globalThis as unknown as Record<string, unknown>;
let log: DrawLog;

beforeEach(() => {
  log = new DrawLog();
  globals.Path2D = LoggedPath2D;
  globals.createEl = () => log.canvas();
});

afterEach(() => {
  delete globals.Path2D;
  delete globals.createEl;
});

const LOW = "#111111";
const HIGH = "#222222";

function line(y: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 20; i++) pts.push(40 + i * 10, y, 0.5);
  return pts;
}

/** A board of two layers: on the upper, ink and a picture under it; on the lower, the same. */
function board(): Page {
  return {
    ...blankPage("b", { width: 400, height: 400 }),
    board: true,
    layers: [
      { id: FIRST_LAYER, name: "Cell", at: "i" },
      { id: "l2", name: "Labels", at: "r" },
    ],
    // The upper layer's ink comes first in the list: the stack decides, not the list.
    strokes: [
      { id: "high", color: HIGH, size: 3, tool: "pen", pts: line(100), layer: "l2" },
      { id: "low", color: LOW, size: 3, tool: "pen", pts: line(110) },
    ],
    images: [
      { id: "picHigh", path: "b.png", x: 30, y: 60, w: 100, h: 80, layer: "l2" },
      { id: "picLow", path: "a.png", x: 30, y: 60, w: 100, h: 80 },
      { id: "sticker", path: "c.png", x: 30, y: 60, w: 100, h: 80, front: true },
    ],
  };
}

const painter: ImagePainter = {
  paintImage: (ctx, image) => log.write(`${log.nameOf(ctx)} image ${image.id}`),
};

/** The order of pictures and the two inks in what was drawn on `canvas`. */
function order(canvas: string): string[] {
  return log.lines
    .filter((l) => l.startsWith(`${canvas} `))
    .flatMap((l) => {
      if (l.includes(" image ")) return [l.split(" image ")[1]];
      if (l.includes(" stroke ") && l.includes(`strokeStyle=${LOW}`)) return ["low"];
      if (l.includes(" stroke ") && l.includes(`strokeStyle=${HIGH}`)) return ["high"];
      return [];
    })
    .filter((v, i, all) => all.indexOf(v) === i);
}

function renderer(page: Page, hidden?: ReadonlySet<string>): Renderer {
  const doc = emptyDocument(400);
  doc.pages = [page];
  const layout: DocumentLayout = {
    boxes: [{ index: 0, id: "b", x: 0, y: 0, width: 400, height: 400 }],
    width: 400,
    height: 400,
    direction: "vertical",
    fitWidth: 400,
  };
  const r = new Renderer(log.canvas("bd"), log.canvas("dry"), log.canvas("wet"), false);
  r.resize(400, 400, 1);
  r.setLayout(layout);
  r.setPainter({ paint: () => undefined });
  r.setImagePainter(painter);
  if (hidden) r.setHiddenLayers(page, hidden);
  r.setViewport({ scrollY: 0, scale: 1, width: 400 }, 0);
  r.renderDocument(doc, false);
  return r;
}

/** The order seen on the tile that shows the most of it. */
function tileOrder(): string[] {
  const canvases = new Set(log.lines.map((l) => l.split(" ")[0]).filter((n) => /^el\d+$/.test(n)));
  let best: string[] = [];
  for (const name of canvases) {
    const seen = order(name);
    if (seen.length > best.length) best = seen;
  }
  return best;
}

describe("a board's layers in the renderer", () => {
  it("stacks each layer's pictures and ink over the layer below, the sticker over all", () => {
    renderer(board());
    expect(tileOrder()).toEqual(["picLow", "low", "picHigh", "high", "sticker"]);
  });

  it("leaves a layer hidden on this device out of the tiles", () => {
    renderer(board(), new Set(["l2"]));
    expect(tileOrder()).toEqual(["picLow", "low", "sticker"]);
  });

  it("does the same in a thumbnail, and paints every layer without hidden ones", () => {
    renderPageThumbnail(log.canvas("all"), board(), { paint: () => undefined }, 400, 1, {
      usePressure: false,
      images: painter,
    });
    expect(order("all")).toEqual(["picLow", "low", "picHigh", "high", "sticker"]);
    renderPageThumbnail(log.canvas("shown"), board(), { paint: () => undefined }, 400, 1, {
      usePressure: false,
      images: painter,
      hiddenLayers: new Set([FIRST_LAYER]),
    });
    // The sticker is on the first layer: hidden with it.
    expect(order("shown")).toEqual(["picHigh", "high"]);
  });

  it("draws a new stroke straight onto the tiles only on the top layer shown", () => {
    const page = board();
    expect(onTopLayer(page, { layer: "l2" }, new Set())).toBe(true);
    expect(onTopLayer(page, {}, new Set())).toBe(false);
    expect(onTopLayer(page, {}, new Set(["l2"]))).toBe(true);
    expect(onTopLayer(blankPage("p"), {}, new Set())).toBe(true);
  });

  it("hiding or showing a layer drops the page's tiles, and the same set again does not", () => {
    const page = board();
    const r = renderer(page);
    const tiles = (): number => (r as unknown as { tiles: { size: number } }).tiles.size;
    expect(tiles()).toBeGreaterThan(0);
    r.setHiddenLayers(page, new Set());
    expect(tiles()).toBeGreaterThan(0);
    r.setHiddenLayers(page, new Set(["l2"]));
    expect(tiles()).toBe(0);
    expect(r.hiddenLayersOf("b").has("l2")).toBe(true);
  });
});
