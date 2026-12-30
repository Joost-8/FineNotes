/**
 * The PDF raster cache's bookkeeping, with pdf.js and the canvas faked. The
 * case it exists for (FineNotes#1): with the page sidebar open, a dozen
 * thumbnails and the page in view wanted more rasters than an eight-entry
 * cache held, and every raster that landed repainted everything, which asked
 * again for whatever had just been evicted — a loop that never settled.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface FakeCanvas {
  width: number;
  height: number;
  getContext: () => object | null;
}

/** Each test's pdf.js: pages of 600 x 800 pt, counting renders. */
const pdf = {
  renders: 0,
  active: 0,
  peak: 0,
  blocked: false,
  tasks: [] as Array<{
    finish: () => void;
    cancel: ReturnType<typeof vi.fn>;
    task: { onContinue?: ((next: () => void) => void) | null };
  }>,
  pages: 40,
  /** The PDF has an open password nobody gives (pdf.js's PasswordException). */
  locked: false,
  /** Documents opened and destroyed, and the bytes the last one was given. */
  opened: 0,
  destroyed: 0,
  data: null as Uint8Array | null,
  calls: [] as Array<{ viewport: { width: number; height: number }; transform?: number[] }>,
};

vi.mock("obsidian", async () => ({
  ...(await import("./fake-obsidian")),
  loadPdfJs: () =>
    Promise.resolve({
      getDocument: ({ data }: { data: Uint8Array }) => {
        pdf.opened++;
        pdf.data = data;
        if (pdf.locked) {
          const refusal = Object.assign(new Error("No password given"), {
            name: "PasswordException",
          });
          return { promise: Promise.reject(refusal) };
        }
        return {
          promise: Promise.resolve({
            numPages: pdf.pages,
            getPage: () =>
              Promise.resolve({
                getViewport: ({ scale }: { scale: number }) => ({
                  width: 600 * scale,
                  height: 800 * scale,
                }),
                render: (params: {
                  viewport: { width: number; height: number };
                  transform?: number[];
                }) => {
                  pdf.calls.push(params);
                  pdf.renders++;
                  pdf.active++;
                  pdf.peak = Math.max(pdf.peak, pdf.active);
                  let finish!: () => void, reject!: (error: Error) => void;
                  const promise = new Promise<void>((resolve, fail) => {
                    finish = resolve;
                    reject = fail;
                  });
                  const done = promise.finally(() => {
                    pdf.active--;
                  });
                  const cancel = vi.fn(() => reject(new Error("cancelled")));
                  const task = { promise: done, cancel, onContinue: null };
                  pdf.tasks.push({ finish, cancel, task });
                  if (!pdf.blocked) finish();
                  return task;
                },
              }),
            destroy: () => {
              pdf.destroyed++;
              return Promise.resolve();
            },
          }),
        };
      },
    }),
}));

const { VaultBackdropRenderer } = await import("../../src/view/backdrop-renderer");
const { PDF_BUDGET, PDF_BUDGET_LOW, PdfBackdropCache, lowMemoryDevice, roomyDevice } =
  await import("../../src/view/pdf-backdrop");
const { PdfCanvasUnavailable, PdfRenderCancelled } = await import("../../src/view/pdf-worker");

const globals = globalThis as Record<string, unknown>;
let clock = 0;

beforeEach(() => {
  pdf.renders = 0;
  pdf.active = pdf.peak = 0;
  pdf.blocked = false;
  pdf.tasks.length = 0;
  pdf.pages = 40;
  pdf.locked = false;
  pdf.opened = pdf.destroyed = 0;
  pdf.data = null;
  pdf.calls.length = 0;
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  globals.createEl = (): FakeCanvas => ({ width: 0, height: 0, getContext: () => ({}) });
  vi.stubGlobal("window", {
    location: { origin: "app://obsidian.md" },
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: number) => clearTimeout(id),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete globals.createEl;
});

function cache(): InstanceType<typeof PdfBackdropCache> {
  const app = {
    vault: {
      getFileByPath: (path: string) => ({ path, extension: "pdf" }),
      readBinary: () => Promise.resolve(new ArrayBuffer(8)),
    },
  };
  // The default depends on the device the tests run on.
  return new PdfBackdropCache(app as never, PDF_BUDGET);
}

/** Let every pending rasterisation land. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("PdfBackdropCache", () => {
  it("knows a PDF that stayed locked until it is forgotten, so a tap can ask again", async () => {
    const c = cache();
    pdf.locked = true;
    const entry = await c.resolve("Course/Locked.pdf", 0, 2);
    expect(entry.ok).toBe(false);
    expect(c.isLocked("Course/Locked.pdf")).toBe(true);
    expect(c.isLocked("Other.pdf")).toBe(false);
    // A tap on an unlocked PDF's page is not ours: its links stay its own.
    expect(c.askAgain("Other.pdf")).toBe(false);
    pdf.locked = false;
    expect(c.askAgain("Course/Locked.pdf")).toBe(true);
    expect(c.isLocked("Course/Locked.pdf")).toBe(false);
    expect(c.askAgain("Course/Locked.pdf")).toBe(false);
    expect((await c.resolve("Course/Locked.pdf", 0, 2)).ok).toBe(true);
  });

  it("a forgotten PDF's render still reading the old file cannot store its answer", async () => {
    const c = cache();
    pdf.blocked = true;
    c.request("a.pdf", 0, 2);
    await settle();
    expect(pdf.tasks).toHaveLength(1);
    c.forget("a.pdf");
    pdf.tasks[0].finish();
    await settle();
    expect(c.peek("a.pdf", 0, 2)).toBeNull();
    expect(pdf.tasks[0].cancel).toHaveBeenCalled();
  });

  it("renders and caches individual zoomed PDF regions at display resolution", async () => {
    const c = cache();
    const area = {
      geometry: { width: 1200, height: 1600 },
      region: { minX: 256, minY: 128, maxX: 320, maxY: 192 },
    };
    const landed = vi.fn();
    c.onReady = landed;
    const entry = await c.resolve("a.pdf", 0, 8, area);
    expect(entry.ok && [entry.canvas.width, entry.canvas.height]).toEqual([512, 512]);
    expect(entry.ok && entry.box).toEqual({ x: 256, y: 128, w: 64, h: 64 });
    expect(pdf.calls[0].viewport).toEqual({ width: 9600, height: 12800 });
    expect(pdf.calls[0].transform).toEqual([1, 0, 0, 1, -2048, -1024]);
    expect(landed).toHaveBeenCalledWith("a.pdf", 0, area);
    expect(await c.resolve("a.pdf", 0, 8, area)).toBe(entry);
    expect(pdf.renders).toBe(1);
    expect(c.peek("a.pdf", 0, 8, { ...area, region: { ...area.region, minX: 0 } })).toBeNull();
  });

  it("holds PDF region requests while writing and preserves their geometry on release", async () => {
    const c = cache();
    const area = {
      geometry: { width: 1200, height: 1600 },
      region: { minX: 0, minY: 0, maxX: 64, maxY: 64 },
    };
    c.setHeld(true);
    c.request("a.pdf", 0, 8, area);
    await settle();
    expect(pdf.renders).toBe(0);
    c.setHeld(false);
    await settle();
    expect(c.peek("a.pdf", 0, 8, area)?.ok).toBe(true);
    expect(pdf.calls[0].viewport.width).toBe(9600);
  });

  it("renders a page with nothing to show during a zoom, but not during writing", async () => {
    const zooming = cache();
    zooming.setHeld(true, "zoom");
    zooming.request("a.pdf", 0, 2);
    await settle();
    expect(zooming.peek("a.pdf", 0, 2)?.ok).toBe(true);
    const renders = pdf.renders;

    const writing = cache();
    writing.setHeld(true);
    writing.request("a.pdf", 0, 2);
    await settle();
    expect(pdf.renders).toBe(renders);
  });

  it("makes a page that has an image wait for the zoom to end", async () => {
    const c = cache();
    await c.resolve("a.pdf", 0, 2);
    const renders = pdf.renders;
    c.setHeld(true, "zoom");
    c.request("a.pdf", 0, 3);
    await settle();
    expect(pdf.renders).toBe(renders);
    c.setHeld(false, "zoom");
    await settle();
    expect(pdf.renders).toBe(renders + 1);
  });

  it("waits until the pen and the zoom have both let go", async () => {
    const c = cache();
    c.setHeld(true);
    c.setHeld(true, "zoom");
    c.request("a.pdf", 0, 2);
    await settle();
    c.setHeld(false);
    await settle();
    expect(pdf.renders).toBe(0);
    c.setHeld(false, "zoom");
    await settle();
    expect(pdf.renders).toBe(1);
  });

  it("says which page landed", async () => {
    const c = cache();
    const landed: Array<[string, number]> = [];
    c.onReady = (path, page) => landed.push([path, page]);
    c.request("a.pdf", 3, 1);
    await settle();
    expect(landed).toEqual([["a.pdf", 3]]);
    expect(c.peek("a.pdf", 3, 1)?.ok).toBe(true);
  });

  it("renders the sidebar's thumbnails after what is on screen and before what may come next", async () => {
    const c = cache();
    const g = { geometry: { width: 600, height: 800 } };
    pdf.blocked = true;
    // Two renders hold both slots, so everything after waits in the queue.
    c.request("a.pdf", 30, 2, g);
    c.request("a.pdf", 31, 2, g);
    await settle();
    c.request("a.pdf", 10, 0.25, g);
    c.request("a.pdf", 11, 0.25, g);
    // On screen: page 0's image; what may come next: page 1's image.
    c.setVisibleRegions(
      [
        { path: "a.pdf", page: 0, dprScale: 1, area: g },
        { path: "a.pdf", page: 1, dprScale: 1.5, area: g },
      ],
      [],
      1,
    );
    for (let i = 0; i < 6; i++) {
      pdf.tasks[i]?.finish();
      await settle();
    }
    expect(pdf.calls.slice(2).map((call) => call.viewport.width)).toEqual([600, 150, 150, 900]);
  });

  it("draws a thumbnail from a sharper image of its page instead of rendering it again", async () => {
    const c = cache();
    const geometry = { width: 600, height: 800 };
    await c.resolve("a.pdf", 0, 1, { geometry });
    expect(pdf.renders).toBe(1);
    const thumbs = new VaultBackdropRenderer(c);
    const drawImage = vi.fn();
    const ctx = {
      fillRect: vi.fn(),
      drawImage,
      save: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
    };
    thumbs.paint(ctx as never, { kind: "pdf", path: "a.pdf", page: 0 }, geometry, 1, {
      deviceScale: 0.25,
    });
    await settle();
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(pdf.renders).toBe(1);
    // A page never drawn sharper is rendered for its thumbnail, as before.
    thumbs.paint(ctx as never, { kind: "pdf", path: "a.pdf", page: 1 }, geometry, 1, {
      deviceScale: 0.25,
    });
    await settle();
    expect(pdf.renders).toBe(2);
  });

  it("keeps more than eight thumbnail-sized pages", async () => {
    const c = cache();
    for (let page = 0; page < 14; page++) c.request("a.pdf", page, 0.5);
    await settle();
    for (let page = 0; page < 14; page++) expect(c.peek("a.pdf", page, 0.5)).not.toBeNull();
    expect(pdf.renders).toBe(14);
  });

  it("settles when a sidebar's worth of pages repaints on every landing", async () => {
    // What the view does: each landing repaints what shows that page, and a
    // repaint that finds a page missing asks for it. Twelve thumbnails and
    // the page in view, as in the report.
    const c = cache();
    const visible = [...Array.from({ length: 12 }, (_, page) => ({ page, scale: 0.25 }))];
    visible.push({ page: 0, scale: 1.5 });
    const paint = (only?: number): void => {
      for (const { page, scale } of visible) {
        if (only !== undefined && page !== only) continue;
        if (!c.peek("a.pdf", page, scale)) c.request("a.pdf", page, scale);
      }
    };
    // The cap turns a loop into a failure instead of a hung run.
    c.onReady = (_path, page) => {
      if (pdf.renders < 200) paint(page);
    };
    paint();
    await settle();
    await settle();
    expect(pdf.renders).toBe(visible.length);
    pdf.renders = 0;
    pdf.active = pdf.peak = 0;
    pdf.blocked = false;
    pdf.tasks.length = 0;
    pdf.pages = 40;
    paint();
    await settle();
    expect(pdf.renders).toBe(0);
  });

  it("evicts down to the soft budget, but never a page drawn just now", async () => {
    const c = cache();
    // 2400 pt-edge cap: scale 2 gives 1200 x 1600 px, 7.7 MB a page.
    for (let page = 0; page < 5; page++) c.request("a.pdf", page, 2);
    await settle();
    clock += 5000;
    // Page 0 is on screen: drawn again now.
    expect(c.peek("a.pdf", 0, 2)).not.toBeNull();
    for (let page = 5; page < 9; page++) c.request("a.pdf", page, 2);
    await settle();
    // 9 x 7.7 MB is over the 48 MB soft budget: the old, undrawn pages go
    // and their canvases are given back, the one just drawn stays.
    expect(c.bytes).toBeLessThanOrEqual(48 * 1024 * 1024);
    expect(c.peek("a.pdf", 0, 2)).not.toBeNull();
    expect(c.peek("a.pdf", 1, 2)).toBeNull();
  });

  it("frees a raster's pixels when it is evicted", async () => {
    const c = cache();
    c.request("a.pdf", 0, 2);
    await settle();
    const first = c.peek("a.pdf", 0, 2);
    clock += 5000;
    for (let page = 1; page < 9; page++) c.request("a.pdf", page, 2);
    await settle();
    expect(c.peek("a.pdf", 0, 2)).toBeNull();
    expect(first?.ok && first.canvas.width).toBe(0);
  });

  it("holds new rasterisation while held, and starts it on release", async () => {
    const c = cache();
    c.setHeld(true);
    c.request("a.pdf", 1, 1);
    c.request("a.pdf", 1, 1);
    c.request("a.pdf", 2, 1);
    await settle();
    expect(pdf.renders).toBe(0);
    c.setHeld(false);
    await settle();
    expect(pdf.renders).toBe(2);
    expect(c.peek("a.pdf", 2, 1)).not.toBeNull();
  });

  it("still answers an awaited draw while held", async () => {
    const c = cache();
    c.setHeld(true);
    const entry = await c.resolve("a.pdf", 4, 1);
    expect(entry.ok).toBe(true);
  });

  it("reports a missing file or page as a miss", async () => {
    const c = cache();
    expect(await c.resolve("a.pdf", 99, 1)).toMatchObject({ ok: false });
    const app = { vault: { getFileByPath: () => null, readBinary: () => Promise.reject() } };
    const none = new PdfBackdropCache(app as never);
    expect(await none.resolve("gone.pdf", 0, 1)).toMatchObject({ ok: false });
  });

  it("names a file that is there but cannot be read", async () => {
    const app = {
      vault: {
        getFileByPath: (path: string) => ({ path }),
        readBinary: () => Promise.reject(new Error("Invalid PDF structure.")),
      },
    };
    const half = new PdfBackdropCache(app as never);
    const entry = await half.resolve("Slides/half.pdf", 0, 1);
    expect(entry).toMatchObject({ ok: false });
    const reason = entry.ok ? "" : entry.reason;
    expect(reason).toContain("half.pdf");
    // pdf.js's own words are for the log, not for the page.
    expect(reason).not.toContain("Invalid PDF structure.");
  });

  it("drops everything on clear, and answers nothing once destroyed", async () => {
    const c = cache();
    c.request("a.pdf", 0, 1);
    c.setHeld(true);
    c.request("a.pdf", 1, 1);
    await settle();
    c.clear();
    expect(c.peek("a.pdf", 0, 1)).toBeNull();
    expect(c.bytes).toBe(0);
    c.setHeld(false);
    await settle();
    expect(pdf.renders).toBe(1);
    c.destroy();
    expect(await c.resolve("a.pdf", 0, 1)).toMatchObject({ ok: false });
  });
});

describe("bounded PDF work and viewport cancellation", () => {
  const geometry = { width: 1200, height: 1600 };
  const request = (page: number, x = 0) => ({
    path: "slides.pdf",
    page,
    dprScale: 8,
    area: { geometry, region: { minX: x, minY: 0, maxX: x + 128, maxY: 128 } },
  });
  it("limits all PDF renders to two in flight, even with 63 pages queued", async () => {
    const c = cache();
    pdf.pages = 63;
    pdf.blocked = true;
    const waiting = Array.from({ length: 63 }, (_, page) => c.resolve("slides.pdf", page, 0.25));
    await settle();
    expect(pdf.renders).toBe(2);
    expect(pdf.peak).toBe(2);
    for (let i = 0; i < 63; i += 2) {
      pdf.tasks.slice(i, i + 2).forEach((task) => task.finish());
      await settle();
    }
    expect((await Promise.all(waiting)).every((entry) => entry.ok)).toBe(true);
    expect(pdf.renders).toBe(63);
    expect(pdf.peak).toBe(2);
    c.destroy();
  });
  it("cancels obsolete active and queued patches without caching misses or repainting", async () => {
    const c = cache();
    pdf.blocked = true;
    const ready = vi.fn();
    c.onReady = ready;
    const old = [request(0), request(1), request(2)];
    c.setVisibleRegions(old);
    await settle();
    expect(pdf.renders).toBe(2);
    c.setVisibleRegions([request(3)]);
    await settle();
    expect(pdf.tasks.slice(0, 2).every((task) => task.cancel.mock.calls.length === 1)).toBe(true);
    expect(pdf.renders).toBe(3);
    expect(pdf.peak).toBeLessThanOrEqual(2);
    pdf.tasks[2].finish();
    await settle();
    expect(ready).toHaveBeenCalledOnce();
    expect(ready.mock.calls[0][1]).toBe(3);
    for (const r of old) expect(c.peek(r.path, r.page, r.dprScale, r.area)).toBeNull();
    expect(c.bytes).toBe(1024 * 1024 * 4);
    // Scrolled away, the finished patch is kept for going back to it.
    c.setVisibleRegions([]);
    expect(c.bytes).toBe(1024 * 1024 * 4);
    c.destroy();
  });
  it("drops held areas that scrolled away before they could render", async () => {
    const c = cache();
    c.setHeld(true);
    c.setVisibleRegions([request(0)]);
    c.setVisibleRegions([request(1)]);
    c.setHeld(false);
    await settle();
    expect(pdf.renders).toBe(1);
    expect(c.peek("slides.pdf", 0, 8, request(0).area)).toBeNull();
    expect(c.peek("slides.pdf", 1, 8, request(1).area)?.ok).toBe(true);
    c.destroy();
  });
  it("deduplicates shared detail and keeps old rasters up to 32 MB", async () => {
    const c = cache();
    for (let x = 0; x < 100; x++) {
      const r = request(0, x);
      c.setVisibleRegions([r, r]);
      await settle();
      // The one in view, and at most 32 MB (eight) of those it scrolled past.
      expect(c.bytes).toBe(Math.min(x + 1, 9) * 4 * 1024 * 1024);
    }
    expect(pdf.renders).toBe(100);
    expect(pdf.peak).toBeLessThanOrEqual(2);
    c.destroy();
    expect(c.bytes).toBe(0);
  });
  it("clear/destroy cancels work and prevents stale rasters from re-entering the cache", async () => {
    const c = cache();
    pdf.blocked = true;
    const ready = vi.fn();
    c.onReady = ready;
    c.setVisibleRegions([request(0)]);
    await settle();
    c.clear();
    await settle();
    expect(pdf.tasks[0].cancel).toHaveBeenCalledOnce();
    expect(c.bytes).toBe(0);
    expect(ready).not.toHaveBeenCalled();
    c.setVisibleRegions([request(1)]);
    await settle();
    c.destroy();
    await settle();
    expect(pdf.tasks[1].cancel).toHaveBeenCalledOnce();
    expect(c.bytes).toBe(0);
  });
});

describe("63-page deck at DPR 2", () => {
  it("ordinary zoom shares one page image across all tiles/previews with a stable sidebar", async () => {
    const c = cache();
    pdf.pages = 63;
    const painter = new VaultBackdropRenderer(c);
    const geometry = { width: 1200, height: 1600 };
    const backdrop = { kind: "pdf" as const, path: "slides.pdf", page: 0 };
    const region = { minX: 0, minY: 0, maxX: 400, maxY: 400 };
    const ctx = {
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    for (let page = 0; page < 12; page++) c.request("slides.pdf", page, 0.25, { geometry });
    await settle();
    const before = pdf.renders;
    // Up to 1.44 device px per page px a whole 1200 x 1600 page fits in 4 MP.
    for (const level of [0.5, 1, 1.4]) {
      painter.prepare([{ backdrop, geometry, region }], level, false);
      for (let tile = 0; tile < 64; tile++)
        painter.paint(ctx, backdrop, geometry, 1, {
          deviceScale: level,
          region: { ...region, minX: tile },
        });
      // The main-page preview reuses the same source image, not another render.
      painter.paint(ctx, backdrop, geometry, 1, { deviceScale: 0.5 });
      await settle();
      // One render per level, at exactly that level: 2 notebook px per point.
      expect(pdf.calls.at(-1)?.viewport.width).toBeCloseTo(600 * 2 * level);
    }
    expect(pdf.renders - before).toBe(3);
    expect(pdf.calls.every((call) => !call.transform || call.transform[4] === 0)).toBe(true);
    const fullPageBytes = c.bytes;
    expect(fullPageBytes).toBeLessThan(48 * 1024 * 1024);
    for (let x = 0; x < 30; x++) {
      const visible = { minX: x, minY: 100, maxX: x + 200, maxY: 400 };
      painter.prepare([{ backdrop, geometry, region: visible }], 8, false);
      for (let tile = 0; tile < 32; tile++)
        painter.paint(ctx, backdrop, geometry, 1, { deviceScale: 8, region: visible });
      await settle();
      // The sharpest page image (4 MP, 16 MB) under one 9 MP patch (36 MB)
      // with its margin.
      expect(c.bytes).toBeLessThanOrEqual(fullPageBytes + (16 + 36) * 1000 * 1000);
    }
    // The 25% margin covers the next 29 one-pixel moves: one page render and
    // one detail render.
    expect(pdf.renders - before).toBe(5);
    expect(pdf.peak).toBeLessThanOrEqual(2);
    const renders = pdf.renders;
    for (let page = 0; page < 12; page++) c.request("slides.pdf", page, 0.25, { geometry });
    await settle();
    expect(pdf.renders).toBe(renders);
    // Scrolled off the page: its patch stays, as one of the recent ones.
    const shown = c.bytes;
    painter.prepare([], 8, false);
    expect(c.bytes).toBe(shown);
    c.destroy();
  });
});

describe("pages across, zoomed until the neighbours show", () => {
  const geometry = { width: 1200, height: 1600 };
  const ctx = {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    restore: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  const side = (page: number, region: Record<string, number>) => ({
    backdrop: { kind: "pdf" as const, path: "slides.pdf", page },
    geometry,
    region: region as never,
  });
  /** The centre page whole, a sliver of the one before and of the one after. */
  const view = () => [
    side(22, { minX: 1000, minY: 0, maxX: 1200, maxY: 1600 }),
    side(23, { minX: 0, minY: 0, maxX: 1200, maxY: 1600 }),
    side(24, { minX: 0, minY: 0, maxX: 200, maxY: 1600 }),
  ];

  /** Frames of the view at rest: ask, draw, let the renders land. */
  async function rest(
    painter: InstanceType<typeof VaultBackdropRenderer>,
    level: number,
    pages = view(),
  ): Promise<void> {
    for (let frame = 0; frame < 4; frame++) {
      painter.prepare(pages, level, false);
      for (const v of pages)
        painter.paint(ctx, v.backdrop, geometry, 1, { deviceScale: level, region: v.region });
      await settle();
      clock += 100;
    }
  }

  it("holds the neighbours' strips at a reduced image, with no detail", async () => {
    const c = cache();
    pdf.pages = 63;
    const painter = new VaultBackdropRenderer(c);
    await rest(painter, 2);
    // Renders at 1 or less device px per page px are the side pages' whole
    // images; at 2, the page being read (its image at the sharpest 1.44, then
    // detail). Nothing else: no patch of a neighbour.
    const widths = pdf.calls.map((call) => call.viewport.width);
    const sideImages = widths.filter((w) => w <= 600 * 2 * 1 + 1e-6);
    expect(sideImages).toHaveLength(2);
    const patches = pdf.calls.filter((call) => call.transform && call.transform[4] !== 0);
    expect(pdf.renders).toBeLessThanOrEqual(4);
    // Two strips' images are cheap; the three-page view costs about the page read.
    expect(c.bytes).toBeLessThan(70 * 1000 * 1000);
    expect(patches.length).toBeLessThanOrEqual(1);
    c.destroy();
  });

  /** The PDF worker drawing every request at once; the calls say what was drawn. */
  function withWorker(c: ReturnType<typeof cache>) {
    const drawn: Array<{ page: number; width: number; scale: number; tile: boolean }> = [];
    const worker = {
      alive: true,
      open: async () => 63,
      close: vi.fn(),
      pageSize: async () => ({ width: 600, height: 800 }),
      render: (
        _path: string,
        page: number,
        plan: { width: number; height: number; sourceScale: number },
      ) => {
        const scale = plan.sourceScale / 2;
        drawn.push({ page, width: plan.width, scale, tile: plan.width < 1200 * scale - 1 });
        const bitmap = { width: plan.width, height: plan.height, close: vi.fn() };
        return { promise: Promise.resolve({ bitmap }), cancel: vi.fn() };
      },
    };
    c.setWorker(worker as unknown as Parameters<typeof c.setWorker>[0]);
    return drawn;
  }

  // FineNotes#388: the next page, seen from the edge of the one being read,
  // stayed at 1 device px per page px for as long as one stayed there.
  it("draws the neighbours' strips sharp over the reduced image once the view rests", async () => {
    const c = cache();
    const drawn = withWorker(c);
    const painter = new VaultBackdropRenderer(c);
    await rest(painter, 1.4);
    const strips = drawn.filter((d) => d.page !== 23 && d.tile);
    expect(new Set(strips.map((d) => d.page))).toEqual(new Set([22, 24]));
    for (const strip of strips) expect(strip.scale).toBeCloseTo(1.4, 2);
    const wholes = drawn.filter((d) => d.page !== 23 && !d.tile);
    expect(wholes.map((d) => d.width)).toEqual([1200, 1200]);
    // And they are painted, over the page image.
    vi.mocked(ctx.drawImage).mockClear();
    const [left] = view();
    painter.paint(ctx, left.backdrop, geometry, 1, { deviceScale: 1.4, region: left.region });
    expect(vi.mocked(ctx.drawImage).mock.calls.length).toBeGreaterThan(1);
    c.destroy();
  });

  it("asks for no strip while the view moves, nor where the reduced image is sharp enough", async () => {
    const c = cache();
    const drawn = withWorker(c);
    const painter = new VaultBackdropRenderer(c);
    painter.prepare(view(), 1.4, false, true);
    await settle();
    await rest(painter, 0.9);
    expect(drawn.filter((d) => d.page !== 23 && d.tile)).toEqual([]);
    c.destroy();
  });

  it("with strips, settles and stays within the budget", async () => {
    const c = cache();
    const drawn = withWorker(c);
    const painter = new VaultBackdropRenderer(c);
    for (const level of [1.4, 2, 3]) {
      await rest(painter, level);
      for (let k = 0; k < 8; k++) {
        await rest(painter, level);
      }
      const renders = drawn.length;
      await rest(painter, level);
      expect(drawn.length).toBe(renders);
      expect(c.bytes).toBeLessThan(PDF_BUDGET.hard);
    }
    c.destroy();
  });

  it("keeps a strip sharp as its page becomes the one read, until that page's image is there", async () => {
    const c = cache();
    withWorker(c);
    const painter = new VaultBackdropRenderer(c);
    await rest(painter, 1.4);
    const read = side(24, { minX: 0, minY: 0, maxX: 1200, maxY: 1600 });
    painter.prepare([read], 1.4, false, true);
    vi.mocked(ctx.drawImage).mockClear();
    painter.paint(ctx, read.backdrop, geometry, 1, { deviceScale: 1.4, region: read.region });
    const now = vi.mocked(ctx.drawImage).mock.calls.length;
    expect(now).toBeGreaterThan(1);
    await rest(painter, 1.4, [read]);
    vi.mocked(ctx.drawImage).mockClear();
    painter.paint(ctx, read.backdrop, geometry, 1, { deviceScale: 1.4, region: read.region });
    expect(vi.mocked(ctx.drawImage).mock.calls).toHaveLength(1);
    c.destroy();
  });

  // FineNotes#468: scrolling, the part of the next page that came in first
  // was painted from its side image while it was a sliver at the edge; its
  // own image was already held (asked for ahead), so none landed to repaint
  // those tiles, and they stayed soft as the page became the one read.
  it("has a page that stops being a side page painted again from its own image, once", async () => {
    const c = cache();
    pdf.pages = 63;
    const painter = new VaultBackdropRenderer(c);
    const landed: Array<[string, number, unknown]> = [];
    c.onReady = (path, page, area) => landed.push([path, page, area]);
    // Page 24's own image at 1.4 is held before it shows, as `near` asks for it.
    c.request("slides.pdf", 24, 1.4, { geometry });
    await settle();
    await rest(painter, 1.4);
    landed.length = 0;
    // Most of page 24 in view now: no image of it lands, it is already held.
    const read = [
      side(23, { minX: 1000, minY: 0, maxX: 1200, maxY: 1600 }),
      side(24, { minX: 0, minY: 0, maxX: 1200, maxY: 1600 }),
    ];
    await rest(painter, 1.4, read);
    expect(landed.filter(([, page, area]) => page === 24 && !area)).toHaveLength(1);
    // And nothing more while it stays the page read.
    landed.length = 0;
    await rest(painter, 1.4, read);
    expect(landed.filter(([, page]) => page === 24)).toEqual([]);
    c.destroy();
  });

  // Found by the reviewer: side pages are known per PDF page, so a page read
  // beside its own duplicate (Duplicate page puts the copy right after it)
  // left and joined them every frame, and asked for a repaint every frame.
  it("does not keep repainting a page read beside its own duplicate", async () => {
    const c = cache();
    pdf.pages = 63;
    const painter = new VaultBackdropRenderer(c);
    const landed: Array<[string, number, unknown]> = [];
    c.onReady = (path, page, area) => landed.push([path, page, area]);
    c.request("slides.pdf", 24, 1.4, { geometry });
    await settle();
    const twins = [
      side(24, { minX: 0, minY: 0, maxX: 1200, maxY: 1600 }),
      side(24, { minX: 0, minY: 0, maxX: 200, maxY: 1600 }),
    ];
    await rest(painter, 1.4, twins);
    landed.length = 0;
    await rest(painter, 1.4, twins);
    await rest(painter, 1.4, twins);
    expect(landed.filter(([, page, area]) => page === 24 && !area)).toEqual([]);
    c.destroy();
  });

  it("clips a page to its edge, so a raster rounded up cannot poke past it and stay light", async () => {
    const c = cache();
    pdf.pages = 63;
    const painter = new VaultBackdropRenderer(c);
    // 1000 x 1333 at 1.4 rounds up to 1400 x 1867 device px: a box past the edge.
    const odd = { width: 1000, height: 1333 };
    const backdrop = { kind: "pdf" as const, path: "slides.pdf", page: 3 };
    c.request("slides.pdf", 3, 1.4, { geometry: odd });
    await settle();
    const calls: string[] = [];
    const log = (name: string) => () => calls.push(name);
    const recorder = {
      save: log("save"),
      restore: log("restore"),
      beginPath: log("beginPath"),
      clip: log("clip"),
      rect: (...args: number[]) => calls.push(`rect ${args.join(",")}`),
      fillRect: log("fillRect"),
      drawImage: log("drawImage"),
    } as unknown as CanvasRenderingContext2D;
    painter.paint(recorder, backdrop, odd, 1, { deviceScale: 1.4 });
    const draw = calls.indexOf("drawImage");
    expect(draw).toBeGreaterThan(-1);
    expect(calls.slice(0, draw)).toContain("rect 0,0,1000,1333");
    expect(calls.slice(0, draw)).toContain("clip");
    expect(calls.lastIndexOf("restore")).toBeGreaterThan(draw);
    c.destroy();
  });

  it("settles, and stays within the budget the single page needs", async () => {
    const c = cache();
    pdf.pages = 63;
    const painter = new VaultBackdropRenderer(c);
    for (const level of [1.4, 2, 3]) {
      await rest(painter, level);
      const renders = pdf.renders;
      await rest(painter, level);
      expect(pdf.renders).toBe(renders);
      expect(c.bytes).toBeLessThan(PDF_BUDGET.hard);
    }
    c.destroy();
  });

  it("gives a page its full image once most of it shows, and keeps it reduced until then", async () => {
    const c = cache();
    pdf.pages = 63;
    const painter = new VaultBackdropRenderer(c);
    const shown = (share: number) => [
      side(22, { minX: 1200 * (1 - share), minY: 0, maxX: 1200, maxY: 1600 }),
      side(23, { minX: 0, minY: 0, maxX: 1200, maxY: 1600 }),
    ];
    await rest(painter, 1.4, shown(0.3));
    expect(pdf.calls.some((call) => Math.abs(call.viewport.width - 600 * 2 * 1) < 1e-6)).toBe(true);
    // 45% shows: still a side page, so the pan across 40% does not swap rasters.
    const before = pdf.renders;
    await rest(painter, 1.4, shown(0.45));
    expect(pdf.renders).toBe(before);
    await rest(painter, 1.4, shown(0.6));
    expect(pdf.calls.some((call) => Math.abs(call.viewport.width - 600 * 2 * 1.4) < 1e-6)).toBe(
      true,
    );
    c.destroy();
  });
});

// Joost's iPad recording of 1.0.4-beta.2: after a zoom, slides went blank
// white until pdf.js finished the new scale.
describe("the page while a zoom's new scale renders", () => {
  const geometry = { width: 300, height: 400 };
  const full = { geometry };

  it("finds the nearest cached scale of the same page and area, the next one up first", async () => {
    const c = cache();
    const at = async (scale: number) => {
      await c.resolve("a.pdf", 1, scale, full);
      return c.peek("a.pdf", 1, scale, full);
    };
    const half = await at(0.5);
    const oneHalf = await at(1.5);
    const three = await at(3);
    await c.resolve("a.pdf", 10, 1, full);
    await c.resolve("b.pdf", 1, 1, full);
    await c.resolve("a.pdf", 1, 1, { geometry, region: { minX: 0, minY: 0, maxX: 64, maxY: 64 } });
    // Not page 10's, another file's or a detail patch's exact-scale raster.
    expect(c.peekNearest("a.pdf", 1, 1, full)).toBe(oneHalf);
    expect(c.peekNearest("a.pdf", 1, 2, full)).toBe(three);
    expect(c.peekNearest("a.pdf", 1, 4, full)).toBe(three); // nothing above: largest below
    expect(c.peekNearest("a.pdf", 1, 0.25, full)).toBe(half);
    expect(c.peekNearest("a.pdf", 2, 1, full)).toBeNull();
    c.destroy();
  });

  it("never offers a miss", async () => {
    const c = cache();
    await c.resolve("a.pdf", 99, 1, full); // past the last page
    expect(c.peek("a.pdf", 99, 1, full)?.ok).toBe(false);
    expect(c.peekNearest("a.pdf", 99, 2, full)).toBeNull();
    c.destroy();
  });

  it("draws the old scale instead of blank paper, then the new one once it lands", async () => {
    const c = cache();
    const painter = new VaultBackdropRenderer(c);
    const backdrop = { kind: "pdf" as const, path: "a.pdf", page: 0 };
    const paint = () => {
      const drawn: unknown[] = [];
      const ctx = {
        save: () => undefined,
        beginPath: () => undefined,
        rect: () => undefined,
        clip: () => undefined,
        restore: () => undefined,
        fillRect: () => undefined,
        drawImage: (canvas: unknown) => drawn.push(canvas),
      } as unknown as CanvasRenderingContext2D;
      painter.paint(ctx, backdrop, geometry);
      return drawn;
    };
    painter.setDeviceScale(1);
    paint();
    await settle();
    const before = c.peek("a.pdf", 0, 1, full);
    painter.setDeviceScale(2);
    expect(paint()).toEqual([before && before.ok && before.canvas]);
    await settle();
    const after = c.peek("a.pdf", 0, 2, full);
    expect(after?.ok).toBe(true);
    expect(paint()).toEqual([after && after.ok && after.canvas]);
    c.destroy();
  });

  it("draws plain paper when the page was never rasterised", () => {
    const painter = new VaultBackdropRenderer(cache());
    let drawn = 0;
    const ctx = {
      save: () => undefined,
      beginPath: () => undefined,
      rect: () => undefined,
      clip: () => undefined,
      restore: () => undefined,
      fillRect: () => undefined,
      drawImage: () => drawn++,
    } as unknown as CanvasRenderingContext2D;
    painter.setDeviceScale(1);
    painter.paint(ctx, { kind: "pdf", path: "a.pdf", page: 0 }, geometry);
    expect(drawn).toBe(0);
  });
});

describe("detail kept for small moves and going back", () => {
  const geometry = { width: 1200, height: 1600 };
  // Small patches (2.5 MB at 8x), so the memory budget never evicts them here.
  const at = (minX: number, maxX = minX + 100) => ({ minX, minY: 0, maxX, maxY: 100 });
  const area = (minX: number, maxX?: number) => ({ geometry, region: at(minX, maxX) });

  it("knows when a cached or in-flight patch covers the view", async () => {
    const c = cache();
    pdf.blocked = true;
    c.setVisibleRegions([{ path: "s.pdf", page: 0, dprScale: 8, area: area(0, 150) }]);
    await settle();
    // In flight already counts: no second render for the same view.
    expect(c.detailCovers("s.pdf", 0, 8, geometry, at(20, 120))).toBe(true);
    expect(c.detailCovers("s.pdf", 0, 8, geometry, at(60, 160))).toBe(false);
    expect(c.detailCovers("s.pdf", 1, 8, geometry, at(20, 120))).toBe(false);
    expect(c.detailCovers("s.pdf", 0, 4, geometry, at(20, 120))).toBe(false); // another level
    pdf.tasks[0].finish();
    await settle();
    expect(c.detailCovers("s.pdf", 0, 8, geometry, at(20, 120))).toBe(true);
    c.destroy();
  });

  it("does not cancel a render that still covers what is shown", async () => {
    const c = cache();
    pdf.blocked = true;
    const wide = { path: "s.pdf", page: 0, dprScale: 8, area: area(0, 150) };
    c.setVisibleRegions([wide]);
    await settle();
    // Moved a little: nothing new asked for, the running render still meets the view.
    c.setVisibleRegions(
      [],
      [{ path: "s.pdf", page: 0, dprScale: 8, geometry, region: at(10, 110) }],
    );
    expect(pdf.tasks[0].cancel).not.toHaveBeenCalled();
    // Moved far: it no longer meets anything shown.
    c.setVisibleRegions(
      [],
      [{ path: "s.pdf", page: 0, dprScale: 8, geometry, region: at(300, 400) }],
    );
    expect(pdf.tasks[0].cancel).toHaveBeenCalledOnce();
    c.destroy();
  });

  it("hands back a page's patches at one level, least recently drawn first", async () => {
    const c = cache();
    for (const x of [0, 200, 400]) {
      c.setVisibleRegions([{ path: "s.pdf", page: 0, dprScale: 8, area: area(x) }]);
      await settle();
      clock += 10;
    }
    await c.resolve("s.pdf", 0, 4, area(0)); // another level
    await c.resolve("s.pdf", 1, 8, area(0)); // another page
    const boxes = () => c.detailPatches("s.pdf", 0, 8, geometry).map((p) => p.box.x);
    expect(boxes()).toEqual([0, 200, 400]);
    clock += 10;
    c.peek("s.pdf", 0, 8, area(0)); // drawn again: now the newest
    expect(boxes()).toEqual([200, 400, 0]);
    c.destroy();
  });
});

describe("a render already running when the pen comes down", () => {
  it("runs its next slice only after the lift", async () => {
    const c = cache();
    pdf.blocked = true;
    void c.resolve("a.pdf", 0, 1);
    await settle();
    const { task } = pdf.tasks[0];
    // pdf.js hands over each next slice; with the pen up it runs at once.
    const first = vi.fn();
    task.onContinue?.(first);
    expect(first).toHaveBeenCalledOnce();
    c.setHeld(true);
    const second = vi.fn();
    task.onContinue?.(second);
    expect(second).not.toHaveBeenCalled();
    c.setHeld(false);
    expect(second).toHaveBeenCalledOnce();
    c.destroy();
  });

  it("drops held slices on clear (their renders are cancelled)", async () => {
    const c = cache();
    pdf.blocked = true;
    void c.resolve("a.pdf", 0, 1);
    await settle();
    c.setHeld(true);
    const next = vi.fn();
    pdf.tasks[0].task.onContinue?.(next);
    c.clear();
    c.setHeld(false);
    expect(next).not.toHaveBeenCalled();
    expect(pdf.tasks[0].cancel).toHaveBeenCalled();
    c.destroy();
  });
});

describe("rendering in the PDF worker", () => {
  const geometry = { width: 1200, height: 1600 };
  function fakeWorker() {
    const bitmaps: Array<{ width: number; height: number; close: ReturnType<typeof vi.fn> }> = [];
    const worker = {
      alive: true,
      open: vi.fn(async () => 12),
      close: vi.fn(),
      pageSize: vi.fn(async () => ({ width: 600, height: 800 })),
      render: vi.fn((_path: string, _page: number, plan: { width: number; height: number }) => {
        const bitmap = { width: plan.width, height: plan.height, close: vi.fn() };
        bitmaps.push(bitmap);
        return { promise: Promise.resolve({ bitmap }), cancel: vi.fn() };
      }),
    };
    return { worker, bitmaps };
  }
  const asWorker = (w: object) =>
    w as unknown as Parameters<InstanceType<typeof PdfBackdropCache>["setWorker"]>[0];

  it("forgets a PDF that the worker unlocked later, so a tap follows links again", async () => {
    const c = cache();
    const { worker } = fakeWorker();
    const refusal = Object.assign(new Error("PDF locked"), { name: "PasswordException" });
    worker.open.mockRejectedValueOnce(refusal);
    c.setWorker(asWorker(worker));
    expect((await c.resolve("Locked.pdf", 0, 2)).ok).toBe(false);
    expect(c.isLocked("Locked.pdf")).toBe(true);
    // The next page opens it again, with a password typed for another notebook.
    expect((await c.resolve("Locked.pdf", 1, 2)).ok).toBe(true);
    expect(c.isLocked("Locked.pdf")).toBe(false);
  });

  it("draws tiles and pages there, not on this thread, asking a page's size once", async () => {
    const c = cache();
    const { worker } = fakeWorker();
    c.setWorker(asWorker(worker));
    expect(c.usesWorker).toBe(true);
    const tile = { geometry, region: { minX: 0, minY: 0, maxX: 64, maxY: 64 } };
    const entry = await c.resolve("a.pdf", 2, 8, tile);
    expect(entry.ok && [entry.canvas.width, entry.canvas.height, entry.box]).toEqual([
      512,
      512,
      { x: 0, y: 0, w: 64, h: 64 },
    ]);
    const page = await c.resolve("a.pdf", 2, 0.5);
    expect(page.ok && [page.canvas.width, page.canvas.height]).toEqual([300, 400]);
    expect(worker.open).toHaveBeenCalledOnce();
    expect(worker.pageSize).toHaveBeenCalledOnce();
    expect(worker.render.mock.calls[0][2]).toMatchObject({ width: 512, height: 512 });
    expect(pdf.renders).toBe(0);
    c.destroy();
  });

  it("has the worker draw dark pages dark: a page beside its true image, a patch in its place", async () => {
    const c = cache();
    const { worker } = fakeWorker();
    c.setWorker(asWorker(worker));
    const tile = { geometry, region: { minX: 0, minY: 0, maxX: 64, maxY: 64 } };
    const asked = () =>
      worker.render.mock.calls.map((call) => (call[2] as { night?: string }).night);
    await c.resolve("a.pdf", 0, 1);
    c.setNight(true);
    await c.resolve("a.pdf", 1, 1);
    await c.resolve("a.pdf", 1, 8, tile);
    // An export's page is never dark.
    await c.renderExact("a.pdf", 1, geometry, 2);
    expect(asked()).toEqual([undefined, "copy", "only", undefined]);
    c.destroy();
  });

  it("drops the patches when the pages turn dark or light, and keeps the page images", async () => {
    const c = cache();
    const { worker, bitmaps } = fakeWorker();
    c.setWorker(asWorker(worker));
    const tile = { geometry, region: { minX: 0, minY: 0, maxX: 64, maxY: 64 } };
    await c.resolve("a.pdf", 0, 1);
    await c.resolve("a.pdf", 0, 8, tile);
    c.setNight(false);
    expect(c.detailPatches("a.pdf", 0, 8, geometry)).toHaveLength(1);
    c.setNight(true);
    expect(c.detailPatches("a.pdf", 0, 8, geometry)).toEqual([]);
    expect(bitmaps.map((b) => b.close.mock.calls.length)).toEqual([0, 1]);
    expect(c.peek("a.pdf", 0, 1)?.ok).toBe(true);
    c.destroy();
  });

  it("has the worker turn a page it could not draw itself", async () => {
    const c = cache();
    const { worker } = fakeWorker();
    const night = { width: 8, height: 8, close: vi.fn() };
    const turned = vi.fn(async () => night);
    worker.render.mockImplementation(() => ({
      promise: Promise.reject(new Error("createElementNS is not a function")),
      cancel: vi.fn(),
    }));
    vi.stubGlobal("createImageBitmap", async (canvas: unknown) => canvas);
    c.setWorker(asWorker({ ...worker, turned }));
    c.setNight(true);
    const page = await c.resolve("a.pdf", 0, 1, { geometry });
    expect(page).toMatchObject({ ok: true, night });
    expect(page.ok && page.canvas).not.toBe(night);
    const tile = { geometry, region: { minX: 0, minY: 0, maxX: 64, maxY: 64 } };
    expect(await c.resolve("a.pdf", 0, 8, tile)).toMatchObject({ canvas: night, dark: true });
    turned.mockRejectedValueOnce(new Error("worker died"));
    const plain = await c.resolve("a.pdf", 1, 1, { geometry });
    expect(plain.ok && plain.night).toBeUndefined();
    c.destroy();
    vi.unstubAllGlobals();
  });

  it("lets spare page images go once the view rests on dark pages, never those wanted", async () => {
    const timers = vi.spyOn(window, "setTimeout");
    const c = cache();
    c.setWorker(asWorker(fakeWorker().worker));
    c.setNight(true);
    const held = () => pages.filter((page) => c.peek("a.pdf", page, 3, { geometry })?.ok);
    const pages = [0, 1, 2, 3];
    // 16 MB each: one more than the soft budget keeps, as after a swipe.
    for (const page of pages) await c.resolve("a.pdf", page, 3, { geometry });
    expect(held()).toEqual(pages);
    const wanted = [0, 3].map((page) => ({
      path: "a.pdf",
      page,
      dprScale: 3,
      area: { geometry },
    }));
    timers.mockClear();
    c.setVisibleRegions(wanted, []);
    // Not in a pinch: it may yet show one of them.
    c.setHeld(true, "zoom");
    (timers.mock.calls[0][0] as () => void)();
    expect(held()).toEqual(pages);
    c.setHeld(false, "zoom");
    (timers.mock.calls[1][0] as () => void)();
    expect(held()).toEqual([0, 2, 3]);
    c.destroy();
  });

  it("draws the pages ahead again when the pages turn dark, not the one in view nor thumbnails", async () => {
    const c = cache();
    c.setWorker(asWorker(fakeWorker().worker));
    await c.resolve("a.pdf", 0, 1, { geometry });
    await c.resolve("a.pdf", 1, 1, { geometry });
    // As the sidebar asks: with an area. One is held, one is still waiting.
    await c.resolve("a.pdf", 1, 0.25, { geometry }, true, true);
    c.request("a.pdf", 2, 0.25, { geometry }, true);
    c.setNight(true, (_path, page) => page === 0);
    expect(c.peek("a.pdf", 0, 1, { geometry })?.ok).toBe(true);
    expect(c.peek("a.pdf", 1, 1, { geometry })).toBeNull();
    expect(c.peek("a.pdf", 1, 0.25, { geometry })?.ok).toBe(true);
    await vi.waitFor(() => expect(c.peek("a.pdf", 2, 0.25, { geometry })?.ok).toBe(true));
    c.destroy();
  });

  it("frees a worker bitmap when it leaves the cache, and closes what it opened there", async () => {
    const c = cache();
    const { worker, bitmaps } = fakeWorker();
    c.setWorker(asWorker(worker));
    await c.resolve("a.pdf", 0, 1);
    c.clear();
    await settle();
    expect(bitmaps[0].close).toHaveBeenCalled();
    expect(worker.close).toHaveBeenCalledWith("a.pdf");
    c.destroy();
  });

  it("reports a missing file, or a page past the end, as a miss", async () => {
    const app = { vault: { getFileByPath: () => null, readBinary: vi.fn() } };
    const c = new PdfBackdropCache(app as never);
    const { worker } = fakeWorker();
    c.setWorker(asWorker(worker));
    expect(await c.resolve("gone.pdf", 0, 1)).toMatchObject({ ok: false });
    const d = cache();
    d.setWorker(asWorker(worker));
    expect(await d.resolve("a.pdf", 12, 1)).toMatchObject({ ok: false });
    expect(worker.render).not.toHaveBeenCalled();
    c.destroy();
    d.destroy();
  });

  it("cancels a tile in the worker when it scrolls away", async () => {
    const c = cache();
    const { worker } = fakeWorker();
    let reject!: (error: Error) => void;
    const cancel = vi.fn(() => reject(new PdfRenderCancelled()));
    worker.render.mockImplementationOnce(() => ({
      promise: new Promise((_, fail) => {
        reject = fail;
      }),
      cancel,
    }));
    c.setWorker(asWorker(worker));
    const tile = { geometry, region: { minX: 0, minY: 0, maxX: 64, maxY: 64 } };
    c.setVisibleRegions([{ path: "a.pdf", page: 0, dprScale: 8, area: tile }]);
    await settle();
    c.setVisibleRegions([]);
    await settle();
    expect(cancel).toHaveBeenCalledOnce();
    expect(c.peek("a.pdf", 0, 8, tile)).toBeNull();
    c.destroy();
  });

  // A 157 MB textbook was held twice for as long as the notebook was open:
  // the pages drawn before the worker started kept this thread's copy.
  it("closes this thread's copy of the PDF once the worker draws", async () => {
    const c = cache();
    expect((await c.resolve("a.pdf", 0, 1)).ok).toBe(true);
    expect([pdf.renders, pdf.opened, pdf.destroyed]).toEqual([1, 1, 0]);
    const { worker } = fakeWorker();
    c.setWorker(asWorker(worker));
    await settle();
    expect(pdf.destroyed).toBe(1);
    expect((await c.resolve("a.pdf", 1, 1)).ok).toBe(true);
    expect(worker.render).toHaveBeenCalledOnce();
    expect([pdf.renders, pdf.opened]).toEqual([1, 1]);
    c.destroy();
  });

  it("closes it only once a render still drawing with it is done", async () => {
    const c = cache();
    pdf.blocked = true;
    const drawing = c.resolve("a.pdf", 0, 1);
    await settle();
    expect(pdf.tasks).toHaveLength(1);
    const { worker } = fakeWorker();
    c.setWorker(asWorker(worker));
    await settle();
    expect(pdf.destroyed).toBe(0);
    pdf.tasks[0].finish();
    expect((await drawing).ok).toBe(true);
    await settle();
    expect(pdf.destroyed).toBe(1);
    c.destroy();
  });

  it("hands what it read to pdf.js and to the worker without copying it", async () => {
    const read: ArrayBuffer[] = [];
    const app = {
      vault: {
        getFileByPath: (path: string) => ({ path, extension: "pdf" }),
        readBinary: () => {
          const bytes = new ArrayBuffer(8);
          read.push(bytes);
          return Promise.resolve(bytes);
        },
      },
    };
    const here = new PdfBackdropCache(app as never, PDF_BUDGET);
    await here.resolve("a.pdf", 0, 1);
    expect(pdf.data?.buffer).toBe(read[0]);
    const there = new PdfBackdropCache(app as never, PDF_BUDGET);
    const { worker } = fakeWorker();
    there.setWorker(asWorker(worker));
    await there.resolve("a.pdf", 0, 1);
    // A cache that is not the notebook view's never asks for a password.
    expect(worker.open.mock.calls[0]).toEqual(["a.pdf", read[1], false]);
    expect((worker.open.mock.calls[0] as unknown[])[1]).toBe(read[1]);
    here.destroy();
    there.destroy();
  });

  it("falls back to this thread for good when the worker dies", async () => {
    const c = cache();
    const { worker } = fakeWorker();
    worker.render.mockImplementationOnce(() => {
      worker.alive = false;
      return { promise: Promise.reject(new Error("worker died")), cancel: vi.fn() };
    });
    c.setWorker(asWorker(worker));
    const entry = await c.resolve("a.pdf", 0, 1);
    expect(entry.ok).toBe(true);
    expect(pdf.renders).toBe(1);
    expect(c.usesWorker).toBe(false);
    await c.resolve("a.pdf", 1, 1);
    expect(worker.render).toHaveBeenCalledOnce();
    c.destroy();
  });
});

describe("what is still asked for stays (FineNotes#80)", () => {
  it("keeps a page image asked for ahead, never drawn, past the soft budget", async () => {
    const c = cache();
    const ahead = { geometry: { width: 1200, height: 1600 } };
    // The next page's image, asked for each frame and not on screen yet.
    c.setVisibleRegions([{ path: "a.pdf", page: 9, dprScale: 1.4, area: ahead }]);
    await settle();
    const rendered = pdf.renders;
    for (let frame = 0; frame < 6; frame++) {
      clock += 1000;
      // Pages landing past the soft budget (7.7 MB each).
      c.request("a.pdf", frame, 2);
      c.setVisibleRegions([{ path: "a.pdf", page: 9, dprScale: 1.4, area: ahead }]);
      await settle();
    }
    expect(c.bytes).toBeGreaterThan(48 * 1024 * 1024 - 8 * 1024 * 1024);
    // Rendered once: before, it aged out and every next frame asked again.
    expect(c.peek("a.pdf", 9, 1.4, ahead)).not.toBeNull();
    expect(pdf.renders - rendered).toBe(6);
    c.destroy();
  });
});

// FineNotes#80 and the old iPads it asked about: iOS refuses a web view more
// canvases once they hold too much memory (`getContext` answers null), and a
// 2 GB iPad gets there first.
describe("memory on devices short of it", () => {
  const app = {
    vault: {
      getFileByPath: (path: string) => ({ path, extension: "pdf" }),
      readBinary: () => Promise.resolve(new ArrayBuffer(8)),
    },
  };
  /** Canvases the next `count` renders on this thread are refused. */
  function refuse(count: number): void {
    globals.createEl = (): FakeCanvas => ({
      width: 0,
      height: 0,
      getContext: () => (count-- > 0 ? null : {}),
    });
  }

  it("knows such a device by what it says of itself", () => {
    // Chromium gives its memory in GB.
    expect(lowMemoryDevice({ navigator: { deviceMemory: 2 }, OffscreenCanvas: class {} })).toBe(
      true,
    );
    expect(lowMemoryDevice({ navigator: { deviceMemory: 8 } })).toBe(false);
    // WebKit gives none; without OffscreenCanvas it is iPadOS 16.3 or older.
    expect(lowMemoryDevice({ navigator: {} })).toBe(true);
    expect(lowMemoryDevice({ navigator: {}, OffscreenCanvas: class {} })).toBe(false);
    expect(lowMemoryDevice({})).toBe(true);
  });

  it("knows a device with memory to spare, and an iPad is not one (#298)", () => {
    expect(roomyDevice({ navigator: { deviceMemory: 8 } })).toBe(true);
    expect(roomyDevice({ navigator: { deviceMemory: 32 } })).toBe(true);
    expect(roomyDevice({ navigator: { deviceMemory: 4 } })).toBe(false);
    expect(roomyDevice({ navigator: {}, OffscreenCanvas: class {} })).toBe(false);
    expect(roomyDevice({})).toBe(false);
  });

  it("grows to the screen on such a device, and no more once a canvas was refused (#298)", () => {
    const MB = 1024 * 1024;
    const c = new PdfBackdropCache(app as never, PDF_BUDGET);
    c.setScreen(3200, 2000, false);
    expect(c.memoryBudget).toEqual(PDF_BUDGET);
    c.setScreen(3200, 2000, true);
    expect(c.memoryBudget.keepDetail).toBe(90 * MB);
    expect(c.memoryBudget.hard).toBeGreaterThan(PDF_BUDGET.hard);
    // A smaller pane grows it from the base again, not from the last screen.
    c.setScreen(800, 600, true);
    expect(c.memoryBudget).toEqual(PDF_BUDGET);
    c.setScreen(3200, 2000, true);
    c.lowMemory();
    expect(c.memoryBudget).toEqual(PDF_BUDGET_LOW);
    c.setScreen(3200, 2000, true);
    expect(c.memoryBudget).toEqual(PDF_BUDGET_LOW);
  });

  it("keeps less there from the start", () => {
    const location = { origin: "app://obsidian.md" };
    vi.stubGlobal("window", { location, navigator: {} });
    expect(new PdfBackdropCache(app as never).memoryBudget).toEqual(PDF_BUDGET_LOW);
    vi.stubGlobal("window", { location, navigator: {}, OffscreenCanvas: class {} });
    expect(new PdfBackdropCache(app as never).memoryBudget).toEqual(PDF_BUDGET);
  });

  it("evicts down to its smaller soft budget, but never a page drawn just now", async () => {
    const c = new PdfBackdropCache(app as never, PDF_BUDGET_LOW);
    // 1200 x 1600 px at scale 2: 7.7 MB a page.
    for (let page = 0; page < 3; page++) c.request("a.pdf", page, 2);
    await settle();
    clock += 5000;
    expect(c.peek("a.pdf", 0, 2)).not.toBeNull();
    for (let page = 3; page < 5; page++) c.request("a.pdf", page, 2);
    await settle();
    // Five pages are 38 MB: the two old, undrawn ones go.
    expect(c.bytes).toBeLessThanOrEqual(24 * 1024 * 1024);
    expect(c.peek("a.pdf", 2, 2)).toBeNull();
    expect(c.peek("a.pdf", 0, 2)).not.toBeNull();
    expect(c.peek("a.pdf", 1, 2)).toBeNull();
  });

  it("never caches a refused canvas as a missing PDF, frees memory and tries once more", async () => {
    const c = cache();
    c.request("a.pdf", 0, 1);
    c.request("a.pdf", 1, 1);
    await settle();
    clock += 5000;
    // Page 1 is still on screen.
    expect(c.peek("a.pdf", 1, 1)).not.toBeNull();
    const landed = vi.fn();
    c.onReady = landed;
    refuse(1);
    c.request("a.pdf", 2, 1);
    await settle();
    // Tried again at once, with what was not drawn just now given back.
    expect(c.peek("a.pdf", 2, 1)).toMatchObject({ ok: true });
    expect(c.peek("a.pdf", 0, 1)).toBeNull();
    expect(c.peek("a.pdf", 1, 1)).not.toBeNull();
    expect(c.memoryBudget).toEqual(PDF_BUDGET_LOW);
    expect(landed).toHaveBeenCalledOnce();
    c.destroy();
  });

  it("says in the debug overlay what it holds, of what, and where pdf.js draws", async () => {
    const c = cache();
    c.request("a.pdf", 0, 2);
    c.request("a.pdf", 0, 8, {
      geometry: { width: 1200, height: 1600 },
      region: { minX: 0, minY: 0, maxX: 64, maxY: 64 },
    });
    await settle();
    // 7.3 MiB of page and 1 MiB of detail.
    expect(c.diagnostics()).toBe("pdf=8/96MB detail=1 main");
    c.lowMemory();
    expect(c.diagnostics()).toBe("pdf=8/64MB detail=1 main low");
    c.destroy();
  });

  it("refused again, tries on its own after a wait: a page at rest asks for nothing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("window", {
      location: { origin: "app://obsidian.md" },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    const flush = async () => {
      for (let i = 0; i < 40; i++) await Promise.resolve();
    };
    try {
      const c = cache();
      const landed = vi.fn();
      c.onReady = landed;
      // Refused when asked, when tried again at once, and after the first wait.
      refuse(3);
      c.request("a.pdf", 0, 1);
      await flush();
      expect(c.peek("a.pdf", 0, 1)).toBeNull();
      await vi.advanceTimersByTimeAsync(500);
      await flush();
      expect(c.peek("a.pdf", 0, 1)).toBeNull();
      expect(landed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1500);
      await flush();
      expect(c.peek("a.pdf", 0, 1)).toMatchObject({ ok: true });
      expect(landed).toHaveBeenCalledOnce();
      // Nothing is cached as a miss on the way, and a destroyed cache tries no more.
      refuse(9);
      c.request("a.pdf", 1, 1);
      await flush();
      c.destroy();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(c.peek("a.pdf", 1, 1)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("in the worker, a refused canvas is not tried on this thread, whose canvases share the memory", async () => {
    const c = cache();
    let refusals = 2;
    const worker = {
      alive: true,
      open: vi.fn(async () => 12),
      close: vi.fn(),
      pageSize: vi.fn(async () => ({ width: 600, height: 800 })),
      render: vi.fn((_path: string, _page: number, plan: { width: number; height: number }) => ({
        promise:
          refusals-- > 0
            ? Promise.reject(new PdfCanvasUnavailable())
            : Promise.resolve({
                bitmap: { width: plan.width, height: plan.height, close: vi.fn() },
              }),
        cancel: vi.fn(),
      })),
    };
    c.setWorker(worker as never);
    const tile = {
      geometry: { width: 1200, height: 1600 },
      region: { minX: 0, minY: 0, maxX: 64, maxY: 64 },
    };
    c.request("a.pdf", 0, 16, tile);
    await settle();
    expect(worker.render).toHaveBeenCalledTimes(2);
    expect(pdf.renders).toBe(0);
    expect(c.usesWorker).toBe(true);
    expect(c.peek("a.pdf", 0, 16, tile)).toBeNull();
    c.request("a.pdf", 0, 16, tile);
    await settle();
    expect(c.peek("a.pdf", 0, 16, tile)).toMatchObject({ ok: true });
    c.destroy();
  });

  it("cancels in-flight and deferred detail tiles immediately when a zoom starts", async () => {
    const c = cache();
    const cancel = vi.fn();
    let resolveRender: (v: unknown) => void = () => undefined;
    const worker = {
      alive: true,
      open: vi.fn(async () => 12),
      close: vi.fn(),
      pageSize: vi.fn(async () => ({ width: 600, height: 800 })),
      render: vi.fn(() => ({
        promise: new Promise((resolve) => {
          resolveRender = resolve;
        }),
        cancel,
      })),
    };
    c.setWorker(worker as never);
    const tile = {
      geometry: { width: 1200, height: 1600 },
      region: { minX: 0, minY: 0, maxX: 64, maxY: 64 },
    };
    c.setVisibleRegions([{ path: "a.pdf", page: 0, dprScale: 16, area: tile }], [], 1);
    await settle();
    expect(worker.render).toHaveBeenCalledTimes(1);
    c.setHeld(true, "zoom");
    expect(cancel).toHaveBeenCalledTimes(1);
    resolveRender({ bitmap: { width: 64, height: 64, close: vi.fn() } });
    await settle();
    c.destroy();
  });

  it("reuses a cached sidebar thumbnail as a whole-page peekNearest stand-in", async () => {
    const c = cache();
    c.request("a.pdf", 4, 0.5);
    await settle();
    const thumb = c.peek("a.pdf", 4, 0.5);
    expect(thumb).not.toBeNull();
    const stand = c.peekNearest("a.pdf", 4, 2, { geometry: { width: 1024, height: 1324 } });
    expect(stand).toBe(thumb);
    // Detail region requests must not match a bare thumbnail.
    const region = c.peekNearest("a.pdf", 4, 4, {
      geometry: { width: 1024, height: 1324 },
      region: { minX: 0, minY: 0, maxX: 256, maxY: 256 },
    });
    expect(region).toBeNull();
    c.destroy();
  });

  it("cancels queued and in-flight off-screen thumbnails via setVisibleThumbnails", async () => {
    const c = cache();
    const cancels: ReturnType<typeof vi.fn>[] = [];
    const plans: Array<{ warm?: boolean }> = [];
    const worker = {
      alive: true,
      open: vi.fn(async () => 20),
      close: vi.fn(),
      pageSize: vi.fn(async () => ({ width: 600, height: 800 })),
      render: vi.fn((_path: string, _page: number, plan: { warm?: boolean }) => {
        plans.push(plan);
        let rejectRender: (e: Error) => void = () => undefined;
        const promise = new Promise<never>((_resolve, reject) => {
          rejectRender = reject;
        });
        const cancel = vi.fn(() => rejectRender(new Error("cancelled")));
        cancels.push(cancel);
        return { promise, cancel };
      }),
    };
    c.setWorker(worker as never);
    // Request 4 thumbnails (pages 0, 1, 2, 3); solo worker mode runs page 0 first and queues 1..3.
    c.request("a.pdf", 0, 0.5, undefined, true);
    c.request("a.pdf", 1, 0.5, undefined, true);
    c.request("a.pdf", 2, 0.5, undefined, true);
    c.request("a.pdf", 3, 0.5, undefined, true);
    await settle();
    expect(worker.render).toHaveBeenCalledTimes(1);
    expect(plans[0]?.warm).toBe(false);
    // Scrolled past pages 0..2; only page 3 is still visible in the sidebar.
    c.setVisibleThumbnails(new Set(["a.pdf:3"]));
    expect(cancels[0]).toHaveBeenCalledTimes(1);
    await settle();
    // Page 3 immediately starts rendering instead of waiting behind 0, 1, 2.
    expect(worker.render).toHaveBeenCalledTimes(2);
    expect(worker.render).toHaveBeenLastCalledWith(
      "a.pdf",
      3,
      expect.objectContaining({ warm: false }),
    );
    c.destroy();
  });

  it("cancels off-screen VaultBackdropRenderer thumbnail jobs (with area) and honours configured scale", async () => {
    const c = cache();
    const cancels: ReturnType<typeof vi.fn>[] = [];
    const requestedScales: number[] = [];
    const worker = {
      alive: true,
      open: vi.fn(async () => 20),
      close: vi.fn(),
      pageSize: vi.fn(async () => ({ width: 600, height: 800 })),
      render: vi.fn(
        (_path: string, _page: number, plan: { sourceScale: number; warm?: boolean }) => {
          requestedScales.push(plan.sourceScale);
          expect(plan.warm).toBe(false);
          let rejectRender: (e: Error) => void = () => undefined;
          const promise = new Promise<never>((_resolve, reject) => {
            rejectRender = reject;
          });
          const cancel = vi.fn(() => rejectRender(new Error("cancelled")));
          cancels.push(cancel);
          return { promise, cancel };
        },
      ),
    };
    c.setWorker(worker as never);
    const thumbPainter = new VaultBackdropRenderer(c);
    // Sidebar thumbnail scale at dpr=2 (~0.469 → 0.5), while the thumbnail canvas itself is 0.234 (→ 0.25).
    thumbPainter.setDeviceScale((120 * 2 * 2) / 1024);
    const thumbGeometry = { width: 1024, height: 1448 };
    const paintCtx = {
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    for (const page of [0, 1, 2, 3]) {
      thumbPainter.paint(paintCtx, { kind: "pdf", path: "a.pdf", page }, thumbGeometry, 1, {
        deviceScale: (120 / 1024) * 2,
      });
    }
    await settle();
    // Worker runs thumbnails one at a time so the first visible page lands faster.
    expect(worker.render).toHaveBeenCalledTimes(1);
    // Uses configured 0.5 scale instead of dropping to 0.25.
    expect(requestedScales.every((s) => Math.abs(s - 0.5 * (1024 / 600)) < 1e-3)).toBe(true);

    // Scrolled past pages 0..2; only page 3 remains visible.
    const dropped = c.setVisibleThumbnails(new Set(["a.pdf:3"]));
    expect(dropped).toEqual(new Set(["a.pdf:0", "a.pdf:1", "a.pdf:2"]));
    expect(cancels[0]).toHaveBeenCalledTimes(1);
    await settle();
    // Page 3 starts right away instead of waiting behind 0, 1, 2.
    expect(worker.render).toHaveBeenCalledTimes(2);
    c.destroy();
  });

  it("never cancels main-view page renders when setVisibleThumbnails updates", async () => {
    const c = cache();
    const cancels: ReturnType<typeof vi.fn>[] = [];
    const worker = {
      alive: true,
      open: vi.fn(async () => 20),
      close: vi.fn(),
      pageSize: vi.fn(async () => ({ width: 600, height: 800 })),
      render: vi.fn(() => {
        const promise = new Promise<never>(() => undefined);
        const cancel = vi.fn();
        cancels.push(cancel);
        return { promise, cancel };
      }),
    };
    c.setWorker(worker as never);
    const mainPainter = new VaultBackdropRenderer(c);
    const pageGeometry = { width: 1200, height: 1600 };
    mainPainter.prepare(
      [
        {
          backdrop: { kind: "pdf", path: "a.pdf", page: 5 },
          geometry: pageGeometry,
          region: { minX: 0, minY: 0, maxX: 600, maxY: 800 },
        },
      ],
      1.4,
      false,
    );
    await settle();
    expect(worker.render).toHaveBeenCalledTimes(1);
    const dropped = c.setVisibleThumbnails(new Set());
    expect(dropped.size).toBe(0);
    expect(cancels[0]).not.toHaveBeenCalled();
    c.destroy();
  });

  it("settles at zoom level 3 with sidebar thumbnails visible and stays within budget", async () => {
    const c = cache();
    pdf.pages = 63;
    const mainPainter = new VaultBackdropRenderer(c);
    const thumbPainter = new VaultBackdropRenderer(c);
    thumbPainter.setDeviceScale((120 * 2 * 2) / 1024);
    const pageGeometry = { width: 1200, height: 1600 };
    const paintCtx = {
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    const region = { minX: 100, minY: 100, maxX: 500, maxY: 600 };
    const mainView = [
      {
        backdrop: { kind: "pdf" as const, path: "slides.pdf", page: 23 },
        geometry: pageGeometry,
        region,
      },
    ];
    const paintThumbs = () => {
      for (let p = 10; p < 22; p++) {
        thumbPainter.paint(
          paintCtx,
          { kind: "pdf", path: "slides.pdf", page: p },
          pageGeometry,
          1,
          {
            deviceScale: (120 / 1200) * 2,
          },
        );
      }
    };
    for (let round = 0; round < 3; round++) {
      mainPainter.prepare(mainView, 3, false);
      paintThumbs();
      await settle();
    }
    const rendersAtRest = pdf.renders;
    mainPainter.prepare(mainView, 3, false);
    paintThumbs();
    await settle();
    expect(pdf.renders).toBe(rendersAtRest);
    expect(c.bytes).toBeLessThan(PDF_BUDGET.hard);
    c.destroy();
  });
});
