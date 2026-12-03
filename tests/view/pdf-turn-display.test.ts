/**
 * A rotated PDF page (Rotate page, FineNotes#387) is drawn from the rasters
 * of the page as it lies, turned into the page: rotating never renders the
 * PDF again, and the detail and repaint regions follow the turn.
 */
import { describe, expect, it, vi } from "vitest";
import { type PdfBackdropCache } from "../../src/view/pdf-backdrop";
import { wholePageScale } from "../../src/canvas/pdf-raster";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { VaultBackdropRenderer } = await import("../../src/view/backdrop-renderer");
const { InkSurface } = await import("../../src/view/ink-surface");

const plain = { kind: "pdf" as const, path: "Slides.pdf", page: 3 };
/** The slide as it lies, and as it shows once turned a quarter. */
const lying = { width: 1400, height: 1000 };
const turned = { width: 1000, height: 1400 };

function cacheStub() {
  return {
    setVisibleRegions: vi.fn(),
    memoryBudget: { soft: 48 * 1024 * 1024 },
    detailCovers: vi.fn(() => true),
    detailPatches: vi.fn(() => []),
    peek: vi.fn(() => ({ ok: true, canvas: { width: 700, height: 500 } })),
    peekNearest: vi.fn(() => null),
    request: vi.fn(),
  };
}

function context() {
  return {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    translate: vi.fn(),
    transform: vi.fn(),
  } as unknown as CanvasRenderingContext2D & {
    transform: ReturnType<typeof vi.fn>;
    rect: ReturnType<typeof vi.fn>;
  };
}

describe("a rotated PDF page", () => {
  it("asks for the page image it had before it was rotated", () => {
    const cache = cacheStub();
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    const region = { minX: 0, minY: 0, maxX: turned.width, maxY: turned.height };
    painter.prepare([{ backdrop: { ...plain, turn: 1 }, geometry: turned, region }], 2, false);
    expect(cache.setVisibleRegions.mock.calls[0][0][0]).toEqual({
      path: plain.path,
      page: plain.page,
      dprScale: Math.min(2, wholePageScale(lying)),
      area: { geometry: lying },
    });
  });

  it("paints that image turned a quarter clockwise into the page", () => {
    const cache = cacheStub();
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    const ctx = context();
    painter.paint(ctx, { ...plain, turn: 1 }, turned, 1, { deviceScale: 2 });
    // (x, y) of the slide as it lies goes to (1000 - y, x) on the page.
    expect(ctx.transform).toHaveBeenCalledWith(0, 1, -1, 0, 1000, 0);
    expect(cache.peek).toHaveBeenCalledWith(plain.path, plain.page, expect.any(Number), {
      geometry: lying,
    });
    // Clipped to the slide as it lies, inside the turn.
    expect(ctx.rect).toHaveBeenCalledWith(0, 0, lying.width, lying.height);
  });

  it("paints ruled paper turned the same way", () => {
    const painter = new VaultBackdropRenderer(null);
    const ctx = Object.assign(context(), {
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      setLineDash: vi.fn(),
    });
    painter.paint(ctx, { kind: "ruled-wide", turn: 3 }, turned, 1, { deviceScale: 1 });
    expect(ctx.transform).toHaveBeenCalledWith(0, -1, 1, 0, 0, 1400);
  });

  it("repaints the part of the page an image of the slide as it lies covers", () => {
    const page = {
      id: "p1",
      geometry: turned,
      backdrop: { ...plain, turn: 1 },
      strokes: [],
      images: [],
      textBoxes: [],
    };
    const renderer = { refreshPage: vi.fn(), invalidateBackdrop: vi.fn() };
    const surface = Object.assign(Object.create(InkSurface.prototype) as object, {
      doc: { pages: [page] },
      renderer,
      requestFrame: vi.fn(),
    }) as unknown as { pdfPageReady: (path: string, page: number, area?: unknown) => void };
    // An image made for the turned size is not this page's.
    surface.pdfPageReady(plain.path, plain.page, { geometry: turned });
    expect(renderer.refreshPage).not.toHaveBeenCalled();
    surface.pdfPageReady(plain.path, plain.page, { geometry: lying });
    expect(renderer.refreshPage).toHaveBeenCalledWith(0);
    // The slide's top left strip lands along the page's right edge.
    const region = { minX: 0, minY: 0, maxX: 100, maxY: 50 };
    surface.pdfPageReady(plain.path, plain.page, { geometry: lying, region });
    expect(renderer.invalidateBackdrop).toHaveBeenCalledWith(0, {
      minX: 950,
      minY: 0,
      maxX: 1000,
      maxY: 100,
    });
  });
});
