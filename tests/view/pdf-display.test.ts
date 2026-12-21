import { describe, expect, it, vi } from "vitest";
import { type PdfBackdropCache } from "../../src/view/pdf-backdrop";
import { DARK_PAPER } from "../../src/canvas/backdrop";
import { NIGHT_PAPER } from "../../src/canvas/night";
import { type PdfRenderArea, wholePageScale } from "../../src/canvas/pdf-raster";
import { blankPage } from "../../src/model/document";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { VaultBackdropRenderer } = await import("../../src/view/backdrop-renderer");
const { InkSurface } = await import("../../src/view/ink-surface");
const geometry = { width: 1200, height: 1600 };
const backdrop = { kind: "pdf" as const, path: "Lecture.pdf", page: 2 };
/** The cache's budget, which caps the near pages asked for ahead. */
const memoryBudget = { soft: 48 * 1024 * 1024 };
/** What `prepare` asks for a page's image at `level`: the key `paint` peeks. */
function pageImage(level: number, page = backdrop, g = geometry) {
  return {
    path: page.path,
    page: page.page,
    dprScale: Math.min(level, wholePageScale(g)),
    area: { geometry: g },
  };
}
function context() {
  return {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    restore: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}
describe("PDF backdrop display", () => {
  it("fills a dark PDF page with night paper before its raster arrives", () => {
    const cache = { peek: vi.fn(() => null), peekNearest: vi.fn(() => null), request: vi.fn() };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    const ctx = {
      ...context(),
      getImageData: vi.fn(),
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    const region = { minX: 0, minY: 0, maxX: 64, maxY: 64 };
    painter.paint(ctx, backdrop, geometry, 1, {
      deviceScale: 1,
      region,
      paper: DARK_PAPER,
    });
    expect(ctx.getImageData).not.toHaveBeenCalled();
    expect(ctx.putImageData).not.toHaveBeenCalled();
    expect(ctx.fillStyle).toBe(NIGHT_PAPER);
    expect(cache.request).toHaveBeenCalled();
  });
  it("maps a dark PDF page's raster pixels when a raster is drawn", () => {
    const entry = {
      ok: true,
      canvas: { width: 512, height: 512 },
      box: { x: 0, y: 0, w: 1200, h: 1600 },
    };
    const cache = { peek: vi.fn(() => entry), request: vi.fn() };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    const image = { data: new Uint8ClampedArray(64 * 64 * 4), width: 64, height: 64 };
    const ctx = {
      ...context(),
      getImageData: vi.fn(() => image),
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    const region = { minX: 0, minY: 0, maxX: 64, maxY: 64 };
    painter.paint(ctx, backdrop, geometry, 1, {
      deviceScale: 1,
      region,
      paper: DARK_PAPER,
    });
    expect(ctx.drawImage).toHaveBeenCalled();
    expect(ctx.getImageData).toHaveBeenCalledWith(0, 0, 64, 64);
    expect(ctx.putImageData).toHaveBeenCalledWith(image, 0, 0);
  });
  it("draws a pre-inverted dark PDF raster directly on night paper without reading pixels back", () => {
    const entry = {
      ok: true,
      night: true,
      canvas: { width: 512, height: 512 },
      box: { x: 0, y: 0, w: 1200, h: 1600 },
    };
    const nightPatch = {
      ok: true,
      night: true,
      canvas: { width: 256, height: 256 },
      box: { x: 0, y: 0, w: 64, h: 64 },
    };
    const cache = {
      setVisibleRegions: vi.fn(),
      memoryBudget,
      detailCovers: vi.fn(() => false),
      detailPatches: vi.fn(() => [nightPatch]),
      peek: vi.fn(() => entry),
      peekNearest: vi.fn(() => null),
      request: vi.fn(),
    };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    painter.theme = DARK_PAPER;
    const region = { minX: 0, minY: 0, maxX: 64, maxY: 64 };
    painter.prepare([{ backdrop, geometry, region }], 8, false);
    const [requests] = cache.setVisibleRegions.mock.calls[0];
    expect(requests[0].night).toBe(true);
    const ctx = {
      ...context(),
      getImageData: vi.fn(),
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    painter.paint(ctx, backdrop, geometry, 1, {
      deviceScale: 8,
      region,
      paper: DARK_PAPER,
    });
    expect(ctx.fillStyle).toBe(NIGHT_PAPER);
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);
    expect(ctx.getImageData).not.toHaveBeenCalled();
    expect(ctx.putImageData).not.toHaveBeenCalled();
    expect(cache.detailPatches).toHaveBeenCalledWith(
      backdrop.path,
      backdrop.page,
      8,
      geometry,
      undefined,
      true,
    );
  });
  it("requests and checks dark PDF rasters when prepare/isCached receive DARK_PAPER even if painter.theme is light", () => {
    const cache = {
      setVisibleRegions: vi.fn(),
      memoryBudget,
      detailCovers: vi.fn(() => false),
      peek: vi.fn(() => null),
      peekNearest: vi.fn(() => null),
    };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    // painter.theme intentionally stays at its default LIGHT_PAPER, matching InkSurface.
    const region = { minX: 0, minY: 0, maxX: 64, maxY: 64 };
    const next = { backdrop: { ...backdrop, page: 3 }, geometry };
    painter.prepare([{ backdrop, geometry, region }], 8, false, false, [next], DARK_PAPER);
    const [requests, shown] = cache.setVisibleRegions.mock.calls[0];
    expect(requests.every((r: { night?: boolean }) => r.night === true)).toBe(true);
    expect(shown[0].night).toBe(true);
    expect(cache.peekNearest).toHaveBeenCalledWith(
      backdrop.path,
      backdrop.page,
      expect.any(Number),
      { geometry },
      false,
      true,
    );
    expect(cache.detailCovers).toHaveBeenCalledWith(
      backdrop.path,
      backdrop.page,
      8,
      geometry,
      expect.any(Object),
      undefined,
      true,
    );
    cache.peek.mockClear();
    painter.isCached(backdrop, geometry, 1, DARK_PAPER);
    expect(cache.peek).toHaveBeenCalledWith(
      backdrop.path,
      backdrop.page,
      expect.any(Number),
      { geometry },
      true,
    );
  });
  it("asks for the visible area plus its margin where the page image falls short, and draws cached patches over the page", () => {
    const canvas = { width: 512, height: 512 };
    const base = { width: 600, height: 800 };
    const patch = { ok: true, canvas, box: { x: 112, y: 240, w: 96, h: 96 } };
    const cache = {
      setVisibleRegions: vi.fn(),
      memoryBudget,
      detailCovers: vi.fn(() => false),
      detailPatches: vi.fn(() => [patch]),
      peek: vi.fn(() => ({ ok: true, canvas: base })),
    };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    const ctx = context();
    const region = { minX: 128, minY: 256, maxX: 192, maxY: 320 };
    painter.prepare([{ backdrop, geometry, region }], 8, false);
    for (let i = 0; i < 30; i++)
      painter.paint(ctx, backdrop, geometry, 1, { deviceScale: 8, region });
    // 25% of the 64 px view on each side.
    const margin = { minX: 112, minY: 240, maxX: 208, maxY: 336 };
    expect(cache.setVisibleRegions).toHaveBeenCalledExactlyOnceWith(
      [
        // The page image first, then the detail over it.
        pageImage(8),
        {
          path: backdrop.path,
          page: backdrop.page,
          dprScale: 8,
          area: { geometry, region: margin },
        },
      ],
      [{ path: backdrop.path, page: backdrop.page, dprScale: 8, geometry, region }],
      2,
    );
    expect(cache.detailPatches).toHaveBeenCalledWith(backdrop.path, backdrop.page, 8, geometry);
    // Only what the tile shows, one source px more each side, mapped as the whole image would be.
    expect(ctx.drawImage).toHaveBeenCalledWith(base, 63, 127, 34, 34, 126, 254, 68, 68);
    expect(ctx.drawImage).toHaveBeenCalledWith(
      canvas,
      84,
      84,
      344,
      344,
      127.75,
      255.75,
      64.5,
      64.5,
    );
  });
  it("asks for nothing new when a cached patch already covers the view", () => {
    const cache = {
      setVisibleRegions: vi.fn(),
      memoryBudget,
      detailCovers: vi.fn(() => true),
      detailPatches: vi.fn(() => []),
      peek: vi.fn(() => null),
    };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    const region = { minX: 128, minY: 256, maxX: 192, maxY: 320 };
    painter.prepare([{ backdrop, geometry, region }], 8, false);
    expect(cache.detailCovers).toHaveBeenCalledWith(
      backdrop.path,
      backdrop.page,
      8,
      geometry,
      region,
    );
    expect(cache.setVisibleRegions).toHaveBeenCalledExactlyOnceWith(
      [pageImage(8)],
      [{ path: backdrop.path, page: backdrop.page, dprScale: 8, geometry, region }],
      1,
    );
  });
  it("draws only the cached patches that meet a tile", () => {
    const near = { ok: true, canvas: { width: 8, height: 8 }, box: { x: 0, y: 0, w: 64, h: 64 } };
    const far = {
      ok: true,
      canvas: { width: 8, height: 8 },
      box: { x: 900, y: 900, w: 64, h: 64 },
    };
    const cache = {
      setVisibleRegions: vi.fn(),
      memoryBudget,
      detailCovers: vi.fn(() => true),
      detailPatches: vi.fn(() => [near, far]),
      peek: vi.fn(() => ({ ok: true, canvas: { width: 600, height: 800 } })),
    };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    painter.prepare(
      [{ backdrop, geometry, region: { minX: 0, minY: 0, maxX: 64, maxY: 64 } }],
      8,
      false,
    );
    // A tile drawn while the view moves (prepare transient) still uses them.
    painter.prepare([], 8, true);
    const ctx = context();
    painter.paint(ctx, backdrop, geometry, 1, {
      deviceScale: 8,
      region: { minX: 10, minY: 10, maxX: 40, maxY: 40 },
    });
    expect(ctx.drawImage).toHaveBeenCalledWith(near.canvas, 0, 0, 6, 6, 0, 0, 48, 48);
    expect(vi.mocked(ctx.drawImage).mock.calls.some(([source]) => source === far.canvas)).toBe(
      false,
    );
  });
  it("warms exactly the same resolution key a thumbnail paints with", async () => {
    const entry = {
      ok: true,
      canvas: { width: 600, height: 800 },
      box: { x: 0, y: 0, w: 1200, h: 1600 },
    };
    const cache = { resolve: vi.fn(async () => entry), peek: vi.fn(() => entry) };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    painter.setDeviceScale(0.7);
    await painter.draw(context(), backdrop, geometry);
    painter.paint(context(), backdrop, geometry, 1, { deviceScale: 0.7 });
    expect(cache.resolve.mock.calls[0]).toEqual(cache.peek.mock.calls[0]);
  });
  it("uses one whole-page key, at exactly the tiles' level, while that is sharp enough", () => {
    const cache = {
      peek: vi.fn(() => null),
      peekNearest: vi.fn(() => null),
      request: vi.fn(),
      setVisibleRegions: vi.fn(),
      memoryBudget,
    };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    const region = { minX: 0, minY: 0, maxX: 64, maxY: 64 };
    // 1200 x 1600 page px: a whole page is at most 1.44 device px per page px.
    painter.prepare([{ backdrop, geometry, region }], 1.3712, false);
    for (let i = 0; i < 30; i++)
      painter.paint(context(), backdrop, geometry, 1, {
        deviceScale: 1.3712,
        region: { ...region, minX: i },
      });
    expect(cache.setVisibleRegions).toHaveBeenCalledExactlyOnceWith([pageImage(1.3712)], [], 1);
    expect(cache.request).toHaveBeenCalledWith(backdrop.path, backdrop.page, 1.3712, { geometry });
    expect(new Set(cache.request.mock.calls.map((args) => JSON.stringify(args))).size).toBe(1);
  });
  it("does not mint page or region rasters during pinch zoom, and never requests detail for thumbnails", () => {
    const cache = {
      peek: vi.fn(() => null),
      peekNearest: vi.fn(() => null),
      request: vi.fn(),
      setVisibleRegions: vi.fn(),
      memoryBudget,
      detailCovers: vi.fn(() => false),
      detailPatches: vi.fn(() => []),
    };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    const region = { minX: 10, minY: 10, maxX: 100, maxY: 100 };
    painter.prepare([{ backdrop, geometry, region }], 1, false);
    for (let level = 1; level < 6; level += 0.2) {
      painter.prepare([{ backdrop, geometry, region }], level, true);
      painter.paint(context(), backdrop, geometry, 1, { deviceScale: level, region });
    }
    // The page image asked for once settled; no detail at all.
    expect(cache.setVisibleRegions).toHaveBeenCalledExactlyOnceWith([pageImage(1)], [], 1);
    expect(new Set(cache.request.mock.calls.map((args) => JSON.stringify(args))).size).toBe(1);
    // Settled past what a whole page can be, the page image is the sharpest one.
    painter.prepare([{ backdrop, geometry, region }], 8, false);
    cache.peek.mockClear();
    painter.paint(context(), backdrop, geometry, 1, { deviceScale: 0.5 });
    expect(cache.peek).toHaveBeenCalledOnce();
    expect(cache.peek).toHaveBeenCalledWith(
      backdrop.path,
      backdrop.page,
      wholePageScale(geometry),
      { geometry },
    );
  });
  it("invalidates only matching PDF page regions when a tile lands", () => {
    const first = { ...blankPage("p1", geometry), backdrop };
    const unrelated = { ...blankPage("p2", geometry), backdrop: { ...backdrop, page: 0 } };
    const resized = { ...blankPage("p3", { width: 500, height: 500 }), backdrop };
    const renderer = { invalidateBackdrop: vi.fn(), refreshPage: vi.fn() };
    const state = Object.assign(Object.create(InkSurface.prototype) as object, {
      doc: { pages: [first, unrelated, resized] },
      renderer,
      requestFrame: vi.fn(),
    });
    const area: PdfRenderArea = { geometry, region: { minX: 10, minY: 20, maxX: 74, maxY: 84 } };
    (
      state as unknown as { pdfPageReady(path: string, page: number, area: PdfRenderArea): void }
    ).pdfPageReady(backdrop.path, backdrop.page, area);
    expect(renderer.invalidateBackdrop).toHaveBeenCalledExactlyOnceWith(0, area.region);
    expect(renderer.refreshPage).not.toHaveBeenCalled();
  });
  describe("an A4 study sheet on an iPad (FineNotes#80)", () => {
    const a4 = { width: 595.28, height: 841.89 };
    const sheet = { kind: "pdf" as const, path: "pcos.pdf", page: 0 };
    const workerCache = () => ({
      usesWorker: true,
      setVisibleRegions: vi.fn(),
      memoryBudget,
      detailCovers: vi.fn(() => false),
      detailPatches: vi.fn(() => []),
      peek: vi.fn(() => null),
      peekNearest: vi.fn(() => null),
      request: vi.fn(),
    });

    it("at the default zoom draws the page from a raster at exactly the screen's resolution", () => {
      const cache = workerCache();
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      const region = { minX: 0, minY: 0, maxX: 595.28, maxY: 536 };
      // Capture A: zoom 0.68, level 1.36.
      painter.prepare([{ backdrop: sheet, geometry: a4, region }], 1.36, false);
      painter.paint(context(), sheet, a4, 1, { deviceScale: 1.36, region });
      expect(cache.request).toHaveBeenCalledExactlyOnceWith(sheet.path, sheet.page, 1.36, {
        geometry: a4,
      });
      expect(cache.setVisibleRegions).toHaveBeenCalledExactlyOnceWith(
        [pageImage(1.36, sheet, a4)],
        [],
        1,
      );
      expect(cache.detailPatches).not.toHaveBeenCalled();
    });

    it("at 2x draws sharp tiles over the page instead of stretching it", () => {
      const cache = workerCache();
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      // Capture B: zoom 1.99, level 3.98, the view 2698 x 1458 device px.
      const region = { minX: 119, minY: 181, maxX: 119 + 678, maxY: 181 + 366 };
      painter.prepare([{ backdrop: sheet, geometry: a4, region }], 3.98, false);
      const [requests, shown] = cache.setVisibleRegions.mock.calls[0];
      expect(shown).toHaveLength(1);
      // The page image, at the sharpest a whole page can be, then tiles at 3.98.
      expect(requests[0]).toEqual(pageImage(3.98, sheet, a4));
      expect(requests.length).toBeGreaterThan(1);
      expect(requests.slice(1).every((r: { dprScale: number }) => r.dprScale === 3.98)).toBe(true);
      painter.paint(context(), sheet, a4, 1, { deviceScale: 3.98, region });
      expect(cache.detailPatches).toHaveBeenCalledWith(sheet.path, sheet.page, 3.98, a4);
      // Under the tiles, the sharpest page image that fits, not one at 3.98.
      expect(cache.request).toHaveBeenCalledWith(sheet.path, sheet.page, wholePageScale(a4), {
        geometry: a4,
      });
    });

    it("decides per page: a slide beside it needs no tiles at a level the A4 page does", () => {
      const cache = workerCache();
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      const slide = { width: 720, height: 405 };
      const deck = { kind: "pdf" as const, path: "deck.pdf", page: 0 };
      painter.prepare(
        [
          { backdrop: sheet, geometry: a4, region: { minX: 0, minY: 0, maxX: 300, maxY: 300 } },
          { backdrop: deck, geometry: slide, region: { minX: 0, minY: 0, maxX: 300, maxY: 300 } },
        ],
        3.2,
        false,
      );
      const [requests, shown] = cache.setVisibleRegions.mock.calls[0];
      expect(shown.map((v: { path: string }) => v.path)).toEqual([sheet.path]);
      // Both page images, then tiles for the A4 page alone.
      expect(requests.slice(0, 2)).toEqual([
        pageImage(3.2, sheet, a4),
        pageImage(3.2, deck, slide),
      ]);
      expect(requests.slice(2).every((r: { path: string }) => r.path === sheet.path)).toBe(true);
      painter.paint(context(), deck, slide, 1, { deviceScale: 3.2 });
      expect(cache.request).toHaveBeenCalledWith(deck.path, deck.page, 3.2, { geometry: slide });
    });
  });

  describe("the pages a scroll shows next (FineNotes#80)", () => {
    const deck = (page: number) => ({ kind: "pdf" as const, path: "Lecture.pdf", page });
    const near = Array.from({ length: 10 }, (_, i) => ({ backdrop: deck(10 + i), geometry }));

    it("asks for their images ahead, in order, within its share of the cache", () => {
      const cache = { usesWorker: true, setVisibleRegions: vi.fn(), memoryBudget };
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      const region = { minX: 0, minY: 0, maxX: 1200, maxY: 900 };
      // 1.2 device px per page px: 1440 x 1920 px, 11 MB a page; 60% of 48 MB holds two.
      painter.prepare([{ backdrop, geometry, region }], 1.2, false, true, near);
      const [requests] = cache.setVisibleRegions.mock.calls[0];
      expect(requests).toEqual([
        pageImage(1.2),
        pageImage(1.2, deck(10)),
        pageImage(1.2, deck(11)),
      ]);
    });

    it("always asks for the next one, however large", () => {
      const cache = { usesWorker: true, setVisibleRegions: vi.fn(), memoryBudget: { soft: 1 } };
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      painter.prepare([], 1.2, false, true, near);
      expect(cache.setVisibleRegions.mock.calls[0][0]).toEqual([pageImage(1.2, deck(10))]);
    });

    it("puts urgent pages and visible detail ahead of background upgrades and near pages", () => {
      const cache = {
        usesWorker: true,
        setVisibleRegions: vi.fn(),
        memoryBudget,
        detailCovers: vi.fn(() => false),
        peekNearest: vi.fn(() => null),
      };
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      const view = { minX: 140, minY: 270, maxX: 250, maxY: 380 };
      painter.prepare([{ backdrop, geometry, region: view }], 16, false, false, near);
      const [requests] = cache.setVisibleRegions.mock.calls[0];
      const kinds = requests.map((r: { page: number; area: { region?: unknown } }) =>
        r.area.region ? "detail" : r.page === backdrop.page ? "page" : "near",
      );
      // Urgent page (no stand-in yet), then single viewport detail patch, then next page.
      expect(kinds).toEqual(["page", "detail", "near"]);
      // When the page already has a cached stand-in, visible detail comes first
      // ahead of upgrading the blurry background whole-page image.
      const warmCache = {
        ...cache,
        setVisibleRegions: vi.fn(),
        peekNearest: vi.fn(() => ({ ok: true })),
      };
      const warmPainter = new VaultBackdropRenderer(warmCache as unknown as PdfBackdropCache);
      warmPainter.prepare([{ backdrop, geometry, region: view }], 16, false, false, near);
      const [warmRequests] = warmCache.setVisibleRegions.mock.calls[0];
      const warmKinds = warmRequests.map((r: { page: number; area: { region?: unknown } }) =>
        r.area.region ? "detail" : r.page === backdrop.page ? "page" : "near",
      );
      expect(warmKinds).toEqual(["detail", "page", "near"]);
      // Zoomed out, the other near pages follow the first near page.
      const small = { minX: 0, minY: 0, maxX: 600, maxY: 600 };
      painter.prepare(
        [{ backdrop, geometry: { width: 600, height: 600 }, region: small }],
        4,
        false,
        false,
        // Small pages: 5.8 MB each at 4 device px per page px.
        near.slice(0, 3).map((n) => ({ ...n, geometry: { width: 300, height: 300 } })),
      );
      const [mixed] = cache.setVisibleRegions.mock.calls[1];
      const order = mixed.map((r: { page: number; area: { region?: unknown } }) =>
        r.area.region ? "detail" : r.page === backdrop.page ? "page" : "near",
      );
      expect(order.join(" ")).toBe("page detail near near near");
    });

    it("without the worker, asks for them while the view moves too", () => {
      const cache = {
        usesWorker: false,
        setVisibleRegions: vi.fn(),
        memoryBudget,
        detailCovers: vi.fn(() => false),
      };
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      const region = { minX: 0, minY: 0, maxX: 1200, maxY: 900 };
      // A page coming on screen is drawn on this thread then anyway: sooner
      // is not more work.
      painter.prepare([{ backdrop, geometry, region }], 1.2, false, true, near);
      expect(cache.setVisibleRegions.mock.calls[0][0]).toHaveLength(3);
    });
  });

  describe("with the PDF worker", () => {
    const tileCache = () => ({
      usesWorker: true,
      setVisibleRegions: vi.fn(),
      memoryBudget,
      detailCovers: vi.fn(() => false),
      detailPatches: vi.fn(() => []),
      peek: vi.fn(() => null),
    });
    // At 16 device px per page px a tile is 64 page px: this view is tiles 2-3 by 4-5.
    const view = { minX: 140, minY: 270, maxX: 250, maxY: 380 };

    it("holds new viewport detail patches while moving, then asks for one patch with pan margin at rest", () => {
      const cache = tileCache();
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      painter.prepare([{ backdrop, geometry, region: view }], 16, false, true);
      expect(cache.setVisibleRegions).toHaveBeenCalledExactlyOnceWith([pageImage(16)], [], 1);
      painter.prepare([{ backdrop, geometry, region: view }], 16, false, false);
      const [requests, shown] = cache.setVisibleRegions.mock.calls[1];
      expect(shown).toEqual([
        { path: backdrop.path, page: backdrop.page, dprScale: 16, geometry, region: view },
      ]);
      expect(requests[0]).toEqual(pageImage(16));
      const regions = requests
        .slice(1)
        .map(
          (r: { area: { region: { minX: number; minY: number; maxX: number; maxY: number } } }) =>
            r.area.region,
        );
      expect(regions).toHaveLength(1);
      // Covers the visible view plus a 15% pan margin on each side.
      expect(regions[0].minX).toBeLessThan(view.minX);
      expect(regions[0].maxX).toBeGreaterThan(view.maxX);
      expect(regions[0].minY).toBeLessThan(view.minY);
      expect(regions[0].maxY).toBeGreaterThan(view.maxY);
      expect(requests[1].dprScale).toBe(16);
      expect(cache.detailCovers).toHaveBeenCalledOnce();
    });

    it("skips a new worker detail request while an existing patch still covers the view", () => {
      const cache = { ...tileCache(), detailCovers: vi.fn(() => true) };
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      painter.prepare([{ backdrop, geometry, region: view }], 16, false, false);
      const requests = cache.setVisibleRegions.mock.calls[0][0];
      expect(requests).toEqual([pageImage(16)]);
    });

    it("asks for nothing mid-zoom, nor where the page image is sharp enough", () => {
      const cache = tileCache();
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      painter.prepare([{ backdrop, geometry, region: view }], 16, true, true);
      expect(cache.setVisibleRegions).not.toHaveBeenCalled();
      painter.prepare([{ backdrop, geometry, region: view }], 1.4, false, false);
      expect(cache.setVisibleRegions).toHaveBeenCalledExactlyOnceWith([pageImage(1.4)], [], 1);
    });

    it("without the worker, asks for detail only once the view rests", () => {
      const cache = { ...tileCache(), usesWorker: false };
      const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
      painter.prepare([{ backdrop, geometry, region: view }], 8, false, true);
      // The page image only, and no detail wanted: a patch still drawing on
      // this thread is let go of, for the frames of the scroll.
      expect(cache.setVisibleRegions).toHaveBeenCalledExactlyOnceWith([pageImage(8)], [], 1);
      expect(cache.detailCovers).not.toHaveBeenCalled();
      painter.prepare([{ backdrop, geometry, region: view }], 8, false, false);
      expect(cache.detailCovers).toHaveBeenCalledOnce();
      expect(cache.setVisibleRegions.mock.calls[1][0]).toHaveLength(2);
    });
  });

  it("enables high-quality image smoothing when painting PDF thumbnail rasters", () => {
    const entry = { ok: true as const, canvas: { width: 1200, height: 1600 } as HTMLCanvasElement };
    const cache = {
      peek: vi.fn(() => entry),
      peekNearest: vi.fn(() => null),
      request: vi.fn(),
    };
    const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
    painter.setDeviceScale(0.5);
    const fakeCtx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low" as ImageSmoothingQuality,
      fillRect: vi.fn(),
      save: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
      drawImage: vi.fn(() => {
        expect(fakeCtx.imageSmoothingEnabled).toBe(true);
        expect(fakeCtx.imageSmoothingQuality).toBe("high");
      }),
    } as unknown as CanvasRenderingContext2D;
    painter.paint(fakeCtx, backdrop, geometry, 1, { deviceScale: 0.25 });
    expect(fakeCtx.drawImage).toHaveBeenCalledOnce();
  });
});
