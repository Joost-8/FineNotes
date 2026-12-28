/**
 * What the renderer does for pictures that play over the tiles
 * (`view/gif-layer.ts`): it leaves them out where told to, paints what lies
 * over one in the page's own order, and tells of every change to a page.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DocumentLayout } from "../../src/canvas/page-layout";
import { type ImagePainter, Renderer } from "../../src/canvas/renderer";
import { type Page, blankPage, emptyDocument } from "../../src/model/document";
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

const INK = "#1a1a1a";
const WHOLE = { minX: 0, minY: 0, maxX: 400, maxY: 400 };

function page(): Page {
  const pts: number[] = [];
  for (let i = 0; i < 20; i++) pts.push(40 + i * 10, 100, 0.5);
  const at = { y: 60, w: 100, h: 80 };
  return {
    ...blankPage("a", { width: 400, height: 400 }),
    strokes: [{ id: "ink", color: INK, size: 3, tool: "pen", pts }],
    images: [
      { id: "first", path: "a.gif", x: 30, ...at },
      { id: "second", path: "b.png", x: 60, ...at },
      { id: "front", path: "c.gif", x: 90, ...at, front: true },
      { id: "top", path: "d.png", x: 120, ...at, front: true },
    ],
  };
}

function setup() {
  const doc = emptyDocument(400);
  doc.pages = [page()];
  const layout: DocumentLayout = {
    boxes: [{ index: 0, id: "a", x: 0, y: 0, width: 400, height: 400 }],
    width: 400,
    height: 400,
    direction: "vertical",
    fitWidth: 400,
  };
  const painter: ImagePainter = {
    paintImage: (ctx, image) => log.write(`${log.nameOf(ctx)} image ${image.id}`),
  };
  const renderer = new Renderer(log.canvas("bd"), log.canvas("dry"), log.canvas("wet"), false);
  renderer.resize(400, 400, 1);
  renderer.setLayout(layout);
  renderer.setPainter({ paint: () => undefined });
  renderer.setImagePainter(painter);
  renderer.setViewport({ scrollY: 0, scale: 1, width: 400 }, 0);
  renderer.renderDocument(doc, false);
  return { renderer, page: doc.pages[0], doc };
}

/** The pictures and the ink drawn on `canvas`, in order; on any, without a name. */
function drawn(canvas?: string): string[] {
  return log.lines
    .filter((l) => !canvas || l.startsWith(`${canvas} `))
    .flatMap((l) => {
      if (l.includes(" image ")) return [l.split(" image ")[1]];
      if (l.includes(" stroke ") && l.includes(`strokeStyle=${INK}`)) return ["ink"];
      return [];
    })
    .filter((v, i, all) => all.indexOf(v) === i);
}

function over(t: ReturnType<typeof setup>, id: string): string[] {
  const image = t.page.images.find((candidate) => candidate.id === id);
  if (!image) throw new Error(id);
  const ctx = log.canvas("over").getContext("2d") as CanvasRenderingContext2D;
  t.renderer.paintOver(
    ctx,
    "a",
    image,
    1,
    WHOLE,
    { x: 0, y: 0, w: 400, h: 400 },
    {
      usePressure: false,
    },
  );
  return drawn("over");
}

describe("paintOver", () => {
  it("lists the pictures as they are painted, those in front of the ink last", () => {
    const { renderer, page } = setup();
    page.images.reverse();
    const order = renderer.shownImages(page).map(({ id }) => id);
    expect(order).toEqual(["second", "first", "top", "front"]);
  });

  it("paints what comes after a picture under the ink, then the ink, then the fronts", () => {
    expect(over(setup(), "first")).toEqual(["second", "ink", "front", "top"]);
  });
  it("paints the ink over the last picture under it, not the ones before", () => {
    expect(over(setup(), "second")).toEqual(["ink", "front", "top"]);
  });
  it("paints only the pictures after one in front of the ink", () => {
    expect(over(setup(), "front")).toEqual(["top"]);
  });
});

describe("hasOver", () => {
  const at = (minX: number, maxX: number) => ({ minX, minY: 60, maxX, maxY: 140 });
  it("is true only where something after the picture reaches", () => {
    const { renderer, page: p } = setup();
    const [first, , front, top] = p.images;
    expect(renderer.hasOver(p, first, at(30, 130))).toBe(true);
    expect(renderer.hasOver(p, first, { minX: 0, minY: 200, maxX: 400, maxY: 400 })).toBe(false);
    expect(renderer.hasOver(p, front, at(90, 190))).toBe(true);
    expect(renderer.hasOver(p, front, at(90, 110))).toBe(false);
    expect(renderer.hasOver(p, top, WHOLE)).toBe(false);
  });
  it("sees ink over a picture nothing else covers", () => {
    const { renderer, page: p } = setup();
    p.images = [p.images[0]];
    expect(renderer.hasOver(p, p.images[0], at(30, 130))).toBe(true);
    p.strokes = [];
    expect(renderer.hasOver(p, p.images[0], at(30, 130))).toBe(false);
  });
});

describe("setPlayedImages", () => {
  it("leaves them out of the tiles, and only there", () => {
    const { renderer, page: p, doc } = setup();
    renderer.setPlayedImages(new Set([p.images[0]]));
    renderer.invalidateAll();
    log.lines.length = 0;
    renderer.renderDocument(doc, false);
    expect(drawn()).not.toContain("first");
    expect(drawn()).toContain("second");
  });
});

describe("onStale", () => {
  it("tells of a changed region, a page and everything", () => {
    const { renderer } = setup();
    const told: unknown[] = [];
    renderer.onStale = (pageId, area) => void told.push([pageId, area !== null]);
    renderer.invalidateRegion(0, { minX: 1, minY: 2, maxX: 3, maxY: 4 });
    renderer.invalidatePage("a");
    renderer.invalidateAll();
    expect(told).toEqual([
      ["a", true],
      ["a", false],
      [null, false],
    ]);
  });
});
