/**
 * The decode cache's bookkeeping — deduplication, buckets, misses, staleness,
 * concurrency — with the DOM decode step replaced by a controllable fake.
 * `image-cache.ts` only type-imports Obsidian, so it loads under Node.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { ImageElement } from "../../src/model/document";
import { fakeContext, asCanvasContext, type FakeContext } from "../canvas/fake-canvas";
import { coverFitSource } from "../../src/model/cover-picture";

interface FakeCanvas {
  width: number;
  height: number;
}

interface Pending {
  sizeFor: (w: number, h: number) => { width: number; height: number };
  resolve: (canvas: FakeCanvas) => void;
  reject: (error: Error) => void;
}

const pending: Pending[] = [];
const vectors: Array<{ resolve: (loaded: unknown) => void; reject: (error: Error) => void }> = [];

vi.mock("../../src/view/image-import", () => ({
  decodeToCanvas: vi.fn(
    (_bytes: ArrayBuffer, _mime: string, sizeFor: Pending["sizeFor"]) =>
      new Promise((resolve, reject) => {
        pending.push({
          sizeFor,
          resolve: (canvas) => resolve({ canvas, naturalWidth: 4000, naturalHeight: 3000 }),
          reject,
        });
      }),
  ),
  loadImage: vi.fn(() => new Promise((resolve, reject) => vectors.push({ resolve, reject }))),
  releaseCanvas: vi.fn((canvas: FakeCanvas) => {
    canvas.width = 0;
    canvas.height = 0;
  }),
}));

const { VaultImageCache } = await import("../../src/view/image-cache");

function fakeApp(files: Record<string, string>): App {
  return {
    vault: {
      getFileByPath: (path: string) => (path in files ? { path, extension: files[path] } : null),
      readBinary: () => Promise.resolve(new ArrayBuffer(8)),
    },
  } as unknown as App;
}

function image(path: string, w = 600, h = 450): ImageElement {
  return { id: "i1", path, x: 0, y: 0, w, h };
}

/** A fake 2D context that also records `drawImage`. */
function ctxWithDraws(): { ctx: FakeContext; draws: FakeCanvas[] } {
  const ctx = fakeContext();
  const draws: FakeCanvas[] = [];
  Object.assign(ctx, { drawImage: (canvas: FakeCanvas) => draws.push(canvas) });
  return { ctx, draws };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

/** Settle the oldest pending decode at the size it asked for. */
async function land(): Promise<FakeCanvas> {
  await flush();
  const job = pending.shift();
  if (!job) throw new Error("no decode pending");
  const canvas = job.sizeFor(4000, 3000);
  job.resolve(canvas);
  await flush();
  return canvas;
}

beforeEach(() => {
  pending.length = 0;
  vectors.length = 0;
});

describe("VaultImageCache", () => {
  it("draws a stand-in, decodes once, then draws the picture", async () => {
    const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
    const ready: string[] = [];
    cache.onReady = (path) => ready.push(path);

    const first = ctxWithDraws();
    cache.paintImage(asCanvasContext(first.ctx), image("a.jpg"), 1.5);
    expect(first.draws).toHaveLength(0);
    expect(first.ctx.ops.some((op) => op.op === "fillRect")).toBe(true);

    const canvas = await land();
    // 600 page px at 1.5 device px each wants 900 px: the 1024 bucket.
    expect(canvas).toEqual({ width: 1024, height: 768 });
    expect(ready).toEqual(["a.jpg"]);

    const second = ctxWithDraws();
    cache.paintImage(asCanvasContext(second.ctx), image("a.jpg"), 1.5);
    expect(second.draws).toEqual([canvas]);
    expect(pending).toHaveLength(0);
  });

  it("shares one decode between placements of the same file", async () => {
    const cache = new VaultImageCache(fakeApp({ "a.png": "png" }));
    const { ctx } = ctxWithDraws();
    cache.paintImage(asCanvasContext(ctx), image("a.png"), 1.5);
    cache.paintImage(asCanvasContext(ctx), { ...image("a.png"), id: "i2" }, 1.5);
    cache.paintImage(asCanvasContext(ctx), image("a.png", 300, 225), 1.5);
    await flush();
    expect(pending).toHaveLength(1);
  });

  it("draws a larger decode for a smaller need without decoding again", async () => {
    const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
    const { ctx } = ctxWithDraws();
    cache.paintImage(asCanvasContext(ctx), image("a.jpg"), 3);
    const big = await land();
    const small = ctxWithDraws();
    cache.paintImage(asCanvasContext(small.ctx), image("a.jpg"), 1);
    expect(small.draws).toEqual([big]);
    await flush();
    expect(pending).toHaveLength(0);
  });

  it("marks a missing file once and keeps drawing the placeholder", async () => {
    const cache = new VaultImageCache(fakeApp({}));
    const ready: string[] = [];
    cache.onReady = (path) => ready.push(path);
    const { ctx } = ctxWithDraws();
    cache.paintImage(asCanvasContext(ctx), image("gone.png"), 1);
    await flush();
    expect(ready).toEqual(["gone.png"]);
    const again = ctxWithDraws();
    cache.paintImage(asCanvasContext(again.ctx), image("gone.png"), 1);
    expect(again.ctx.ops.some((op) => op.op === "strokeRect")).toBe(true);
    expect(again.draws).toHaveLength(0);
    await flush();
    expect(pending).toHaveLength(0);
  });

  it("treats a file that will not decode as missing", async () => {
    const cache = new VaultImageCache(fakeApp({ "bad.png": "png" }));
    const ready: string[] = [];
    cache.onReady = (path) => ready.push(path);
    cache.paintImage(asCanvasContext(fakeContext()), image("bad.png"), 1);
    await flush();
    pending.shift()?.reject(new Error("The picture could not be decoded"));
    await flush();
    expect(ready).toEqual(["bad.png"]);
    const again = fakeContext();
    cache.paintImage(asCanvasContext(again), image("bad.png"), 1);
    expect(again.ops.some((op) => op.op === "strokeRect")).toBe(true);
  });

  it("forgets a changed file, dropping a decode of the old one", async () => {
    const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
    const ready: string[] = [];
    cache.onReady = (path) => ready.push(path);
    cache.paintImage(asCanvasContext(fakeContext()), image("a.jpg"), 1);
    await flush();
    expect(cache.forget("a.jpg")).toBe(true);
    expect(cache.forget("never-seen.png")).toBe(false);
    await land();
    expect(ready).toEqual([]);
    // Painted again, it decodes afresh.
    cache.paintImage(asCanvasContext(fakeContext()), image("a.jpg"), 1);
    await land();
    expect(ready).toEqual(["a.jpg"]);
  });

  it("runs at most two decodes at once", async () => {
    const files = { "a.jpg": "jpg", "b.jpg": "jpg", "c.jpg": "jpg" };
    const cache = new VaultImageCache(fakeApp(files));
    for (const path of Object.keys(files)) {
      cache.paintImage(asCanvasContext(fakeContext()), image(path), 1);
    }
    await flush();
    expect(pending).toHaveLength(2);
    await land();
    await flush();
    expect(pending).toHaveLength(2);
  });

  it("draws only a cropped picture's part, decoded for the whole picture", async () => {
    const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
    const cropped: ImageElement = {
      ...image("a.jpg", 300, 225),
      crop: { x: 0.5, y: 0, w: 0.5, h: 1 },
    };
    cache.paintImage(asCanvasContext(fakeContext()), cropped, 1.5);
    // 300 page px is half the picture: 600 x 1.5 = 900 device px, the 1024 bucket.
    const canvas = await land();
    expect(canvas).toEqual({ width: 1024, height: 768 });
    const ctx = fakeContext();
    const calls: unknown[][] = [];
    Object.assign(ctx, { drawImage: (...args: unknown[]) => calls.push(args) });
    cache.paintImage(asCanvasContext(ctx), cropped, 1.5);
    expect(calls).toEqual([[canvas, 512, 0, 512, 768, 0, 0, 300, 225]]);
    // A missing picture still shows its placeholder at the visible box.
    const gone = new VaultImageCache(fakeApp({}));
    gone.paintImage(asCanvasContext(fakeContext()), cropped, 1);
    await flush();
    const again = fakeContext();
    gone.paintImage(asCanvasContext(again), cropped, 1);
    expect(again.ops.find((op) => op.op === "fillRect")).toMatchObject({ w: 300, h: 225 });
  });

  it("stays quiet after it is destroyed", async () => {
    const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
    const ready: string[] = [];
    cache.onReady = (path) => ready.push(path);
    cache.paintImage(asCanvasContext(fakeContext()), image("a.jpg"), 1);
    await flush();
    cache.destroy();
    await land();
    expect(ready).toEqual([]);
  });

  describe("prepare", () => {
    it("resolves only once the picture is decoded at the size asked for", async () => {
      const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
      let done = false;
      const ready = cache.prepare([image("a.jpg")], 2).then(() => (done = true));
      await flush();
      expect(done).toBe(false);
      const canvas = await land();
      await ready;
      // 600 page px at 2 device px each wants 1200 px: the 2048 bucket.
      expect(canvas.width).toBe(2048);

      const { ctx, draws } = ctxWithDraws();
      cache.paintImage(asCanvasContext(ctx), image("a.jpg"), 2);
      expect(draws).toEqual([canvas]);
    });

    it("does not settle for a smaller decode that lands first", async () => {
      const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
      const { ctx } = ctxWithDraws();
      cache.paintImage(asCanvasContext(ctx), image("a.jpg", 300, 225), 1);
      let done = false;
      const ready = cache.prepare([image("a.jpg")], 3).then(() => (done = true));
      await flush();
      expect(pending).toHaveLength(2);
      await land();
      expect(done).toBe(false);
      const big = await land();
      await ready;
      expect(big.width).toBe(2048);
    });

    it("returns at once for a picture already decoded, and for none", async () => {
      const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
      await cache.prepare([], 2);
      const first = cache.prepare([image("a.jpg")], 1);
      await land();
      await first;
      await cache.prepare([image("a.jpg")], 1);
      expect(pending).toHaveLength(0);
    });

    it("resolves for a missing file, which then paints as missing", async () => {
      const cache = new VaultImageCache(fakeApp({}));
      await cache.prepare([image("gone.jpg")], 2);
      expect(pending).toHaveLength(0);
    });

    it("asks again when the file changes mid-decode", async () => {
      const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
      const ready = cache.prepare([image("a.jpg")], 1);
      await flush();
      cache.forget("a.jpg");
      await flush();
      // The old decode lands and is dropped; the fresh one is what counts.
      expect(pending).toHaveLength(2);
      await land();
      const fresh = await land();
      await ready;
      const { ctx, draws } = ctxWithDraws();
      cache.paintImage(asCanvasContext(ctx), image("a.jpg"), 1);
      expect(draws).toEqual([fresh]);
    });

    it("resolves when the cache is destroyed mid-decode", async () => {
      const cache = new VaultImageCache(fakeApp({ "a.jpg": "jpg" }));
      const ready = cache.prepare([image("a.jpg")], 1);
      await flush();
      cache.destroy();
      await expect(ready).resolves.toBeUndefined();
    });
  });
});

describe("cover pictures", () => {
  /** A fake context recording each `drawImage` with its arguments. */
  function coverCtx(): { ctx: FakeContext; draws: unknown[][] } {
    const ctx = fakeContext();
    const draws: unknown[][] = [];
    Object.assign(ctx, { drawImage: (...args: unknown[]) => draws.push(args) });
    return { ctx, draws };
  }

  it("draws nothing, not even a stand-in, while the picture decodes", async () => {
    const cache = new VaultImageCache(fakeApp({ "c.jpg": "jpg" }));
    const { ctx, draws } = coverCtx();
    expect(cache.paintCover(asCanvasContext(ctx), "c.jpg", 600, 800, 1)).toBe(false);
    expect(draws).toHaveLength(0);
    expect(ctx.ops.some((op) => op.op === "fillRect" || op.op === "strokeRect")).toBe(false);
    await flush();
    expect(pending).toHaveLength(1);
  });

  it("fills the cover from the picture's middle, cropped like object-fit: cover", async () => {
    const cache = new VaultImageCache(fakeApp({ "c.jpg": "jpg" }));
    const ready: string[] = [];
    cache.onReady = (path) => ready.push(path);
    cache.paintCover(asCanvasContext(coverCtx().ctx), "c.jpg", 600, 800, 1);
    const canvas = await land();
    expect(ready).toEqual(["c.jpg"]);

    const { ctx, draws } = coverCtx();
    expect(cache.paintCover(asCanvasContext(ctx), "c.jpg", 600, 800, 1)).toBe(true);
    // A landscape picture on a portrait cover: its full height, the middle of its width.
    const src = coverFitSource(canvas.width, canvas.height, 600, 800);
    expect(src).not.toBeNull();
    expect(src?.sy).toBe(0);
    expect(src?.sh).toBe(canvas.height);
    expect(src?.sx).toBeGreaterThan(0);
    expect(draws).toEqual([[canvas, src?.sx, src?.sy, src?.sw, src?.sh, 0, 0, 600, 800]]);
  });

  it("leaves a missing picture's cover to its design, without an error", async () => {
    const cache = new VaultImageCache(fakeApp({}));
    const { ctx, draws } = coverCtx();
    expect(cache.paintCover(asCanvasContext(ctx), "gone.jpg", 600, 800, 1)).toBe(false);
    await cache.prepareCover("gone.jpg", 600, 800, 1);
    const again = coverCtx();
    expect(cache.paintCover(asCanvasContext(again.ctx), "gone.jpg", 600, 800, 1)).toBe(false);
    expect([...draws, ...again.draws]).toHaveLength(0);
    expect(again.ctx.ops).toHaveLength(0);
    expect(pending).toHaveLength(0);
  });

  it("prepareCover waits for the decode, after which the cover draws at once", async () => {
    const cache = new VaultImageCache(fakeApp({ "c.jpg": "jpg" }));
    let done = false;
    const ready = cache.prepareCover("c.jpg", 600, 800, 2).then(() => (done = true));
    await flush();
    expect(done).toBe(false);
    // The first decode tells the shape; a sharper one may follow for the crop.
    while (pending.length > 0 || !done) {
      if (pending.length > 0) await land();
      else await flush();
    }
    await ready;
    const { ctx, draws } = coverCtx();
    expect(cache.paintCover(asCanvasContext(ctx), "c.jpg", 600, 800, 2)).toBe(true);
    expect(draws).toHaveLength(1);
    await flush();
    expect(pending).toHaveLength(0);
  });
});

describe("SVG vector sources", () => {
  async function landVector(width = 16, height = 12) {
    await flush();
    const source = { width, height };
    const release = vi.fn();
    const job = vectors.shift();
    if (!job) throw new Error("no SVG pending");
    job.resolve({ img: source, width, height, release });
    await flush();
    return { source, release };
  }
  it("evicts SVG sources under the existing hard cache budget", async () => {
    const app = fakeApp({ "a.svg": "svg", "b.svg": "svg" });
    const cache = new VaultImageCache(app);
    // Charged as one 4500 x 4000 bitmap each (72 MB): two exceed the 128 MB cap.
    const firstReady = cache.prepare([image("a.svg")], 1);
    const first = await landVector(4500, 4000);
    await firstReady;
    const secondReady = cache.prepare([image("b.svg")], 1);
    const second = await landVector(4500, 4000);
    await secondReady;
    expect(first.release).toHaveBeenCalledOnce();
    expect(second.release).not.toHaveBeenCalled();
    cache.destroy();
    expect(second.release).toHaveBeenCalledOnce();
  });
  it("draws the original SVG source at any zoom, without a pixel canvas or another decode", async () => {
    const cache = new VaultImageCache(fakeApp({ "figure.svg": "svg" }));
    const ready = cache.prepare([image("figure.svg")], 1);
    const { source, release } = await landVector();
    await ready;
    for (const scale of [0.25, 2, 12, 100]) {
      const { ctx, draws } = ctxWithDraws();
      cache.paintImage(asCanvasContext(ctx), image("figure.svg"), scale);
      expect(draws).toEqual([source]);
      await cache.prepare([image("figure.svg")], scale);
    }
    expect(pending).toHaveLength(0);
    expect(vectors).toHaveLength(0);
    expect(release).not.toHaveBeenCalled();
    cache.destroy();
    expect(release).toHaveBeenCalledOnce();
  });
  it("shares the source between repeated and cropped placements", async () => {
    const cache = new VaultImageCache(fakeApp({ "figure.SVG": "SVG" }));
    const first = image("figure.SVG");
    const second = { ...first, id: "i2", w: 300, h: 225, crop: { x: 0.5, y: 0, w: 0.5, h: 1 } };
    cache.paintImage(asCanvasContext(fakeContext()), first, 1);
    cache.paintImage(asCanvasContext(fakeContext()), second, 12);
    await flush();
    expect(vectors).toHaveLength(1);
    const { source } = await landVector();
    const ctx = fakeContext();
    const calls: unknown[][] = [];
    Object.assign(ctx, { drawImage: (...args: unknown[]) => calls.push(args) });
    cache.paintImage(asCanvasContext(ctx), second, 12);
    // The whole picture at twice the box's width, shifted so its right half
    // fills the box, clipped to it: never a source rectangle, which an SVG
    // without an intrinsic size would read in the browser's 300 x 150.
    expect(calls).toEqual([[source, -300, 0, 600, 225]]);
    expect(ctx.ops.map((op) => op.op)).toEqual(["save", "beginPath", "rect", "clip", "restore"]);
    cache.destroy();
  });
  it("releases sources on file changes and drops a stale in-flight source", async () => {
    const cache = new VaultImageCache(fakeApp({ "figure.svg": "svg" }));
    cache.paintImage(asCanvasContext(fakeContext()), image("figure.svg"), 1);
    const first = await landVector();
    expect(cache.forget("figure.svg")).toBe(true);
    expect(first.release).toHaveBeenCalledOnce();
    cache.paintImage(asCanvasContext(fakeContext()), image("figure.svg"), 12);
    await flush();
    cache.forget("figure.svg");
    const stale = await landVector();
    expect(stale.release).toHaveBeenCalledOnce();
    cache.destroy();
  });
  it("resolves pending SVG preparation on unload and releases a late source", async () => {
    const cache = new VaultImageCache(fakeApp({ "figure.svg": "svg" }));
    const ready = cache.prepare([image("figure.svg")], 12);
    await flush();
    cache.destroy();
    await ready;
    const late = await landVector();
    expect(late.release).toHaveBeenCalledOnce();
  });
  it("marks malformed SVGs as missing and allows retry after a file change", async () => {
    const cache = new VaultImageCache(fakeApp({ "figure.svg": "svg" }));
    const ready = cache.prepare([image("figure.svg")], 12);
    await flush();
    vectors.shift()?.reject(new Error("Invalid SVG"));
    await ready;
    const { ctx, draws } = ctxWithDraws();
    cache.paintImage(asCanvasContext(ctx), image("figure.svg"), 12);
    expect(draws).toHaveLength(0);
    expect(ctx.ops.some((op) => op.op === "strokeRect")).toBe(true);
    cache.forget("figure.svg");
    const retry = cache.prepare([image("figure.svg")], 12);
    await landVector();
    await retry;
    cache.destroy();
  });

  it("charges a vector source more than its text: parsed document and one bitmap", async () => {
    const cache = new VaultImageCache(fakeApp({ "icon.svg": "svg" }));
    const ready = cache.prepare([image("icon.svg")], 1);
    await landVector(24, 24);
    await ready;
    // 8 bytes of text x 16, plus 24 x 24 x 4.
    expect((cache as unknown as { bitmaps: { bytes: number } }).bitmaps.bytes).toBe(8 * 16 + 2304);
    cache.destroy();
  });
});

describe("SVGs too heavy to draw from vectors", () => {
  function appWith(text: string): App {
    const bytes = new TextEncoder().encode(text);
    return {
      vault: {
        getFileByPath: (path: string) => ({ path, extension: "svg" }),
        readBinary: () => Promise.resolve(bytes.buffer.slice(0)),
      },
    } as unknown as App;
  }
  const big = `<svg xmlns="http://www.w3.org/2000/svg"><path d="${"L1 2 ".repeat(14000)}"/></svg>`;
  const filtered =
    '<svg xmlns="http://www.w3.org/2000/svg"><filter id="b"/><circle filter="url(#b)"/></svg>';

  it.each([
    ["over 64 KB", big],
    ["with an applied filter", filtered],
  ])("draws an SVG %s from bitmap buckets, sized as a vector", async (_label, text) => {
    const cache = new VaultImageCache(appWith(text));
    const ready = cache.prepare([image("plot.svg")], 1.5);
    await flush();
    // The first decode reads the file, finds it heavy and loads no vector source.
    expect(vectors).toHaveLength(0);
    const canvas = await land();
    await ready;
    // 600 page px at 1.5 wants 900 px: the 1024 bucket, at the SVG's 4:3.
    expect(canvas).toEqual({ width: 1024, height: 768 });
    const { ctx, draws } = ctxWithDraws();
    cache.paintImage(asCanvasContext(ctx), image("plot.svg"), 1.5);
    expect(draws).toEqual([canvas]);
    // Zoomed in, it asks for a larger bitmap, never for the vectors.
    cache.paintImage(asCanvasContext(ctx), image("plot.svg"), 3);
    expect(await land()).toEqual({ width: 2048, height: 1536 });
    expect(vectors).toHaveLength(0);
    cache.destroy();
  });

  it("keeps a filter that is only defined, never applied, as vectors", async () => {
    const unused = '<svg xmlns="http://www.w3.org/2000/svg"><defs><filter id="b"/></defs></svg>';
    const cache = new VaultImageCache(appWith(unused));
    const ready = cache.prepare([image("art.svg")], 1);
    const { source } = await (async () => {
      await flush();
      const job = vectors.shift();
      if (!job) throw new Error("no SVG pending");
      const loaded = { img: { width: 16, height: 12 }, width: 16, height: 12, release: vi.fn() };
      job.resolve(loaded);
      await flush();
      return { source: loaded.img };
    })();
    await ready;
    const { ctx, draws } = ctxWithDraws();
    cache.paintImage(asCanvasContext(ctx), image("art.svg"), 4);
    expect(draws).toEqual([source]);
    expect(pending).toHaveLength(0);
    cache.destroy();
  });

  it("decides again when the file changes", async () => {
    let text = big;
    const app = appWith(big);
    app.vault.readBinary = () => Promise.resolve(new TextEncoder().encode(text).buffer);
    const cache = new VaultImageCache(app);
    const first = cache.prepare([image("plot.svg")], 1);
    await land();
    await first;
    text = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    cache.forget("plot.svg");
    cache.paintImage(asCanvasContext(fakeContext()), image("plot.svg"), 1);
    await flush();
    expect(vectors).toHaveLength(1);
    expect(pending).toHaveLength(0);
    cache.destroy();
  });
});
