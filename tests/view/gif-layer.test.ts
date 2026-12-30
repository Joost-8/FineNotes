/**
 * What plays and when (`view/gif-layer.ts`): with the pen down nothing moves,
 * the tiles are told only of pictures the page shows through, and what plays
 * gives its memory back. The renderer, the GIF's own player and the canvases
 * are stand-ins; what they draw is checked in the UI gallery.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ImageElement, type InkDocument, blankPage } from "../../src/model/document";
import { makeGif } from "../canvas/make-gif";

const notices: string[] = [];
vi.mock("obsidian", () => ({
  Notice: class {
    constructor(message: string) {
      notices.push(message);
    }
  },
}));

const players: FakePlayer[] = [];
let opaque = true;
let workerFails = false;

class FakePlayer {
  canvas = fakeCanvas();
  ready = false;
  opaque = false;
  index = 0;
  paused = false;
  ended = false;
  due = 0;
  disposed = false;
  constructor(
    _worker: unknown,
    readonly file: { frames: unknown[] },
    _bytes: ArrayBuffer,
    at: number,
    private readonly onFrame: (first: boolean) => void,
    readonly onFailed: () => void,
  ) {
    this.index = at;
    players.push(this);
  }
  arrive(): void {
    this.ready = true;
    this.opaque = opaque;
    this.due = performance.now() + 100;
    this.onFrame(true);
  }
  get waiting(): boolean {
    return this.ready && !this.paused && !this.ended;
  }
  show(now: number): boolean {
    this.index = (this.index + 1) % this.file.frames.length;
    this.due = now + 100;
    return true;
  }
  resume(): void {
    this.paused = this.ended = false;
    this.due = performance.now();
  }
  dispose(): void {
    this.disposed = true;
  }
}

vi.mock("../../src/view/gif-player", () => ({
  GifPlayer: FakePlayer,
}));
vi.mock("../../src/view/gif-worker-client", () => ({
  GifWorker: class {
    constructor() {
      if (workerFails) throw new Error("no worker");
    }
    dispose(): void {}
  },
}));

const { GifLayer, gifSettingChanged } = await import("../../src/view/gif-layer");

let draws = 0;
function fakeCanvas() {
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, prop) => {
      if (prop === "canvas") return canvas;
      if (prop === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (prop in target) return target[prop];
      return () => {
        if (prop === "drawImage") draws++;
      };
    },
    set: (target, prop, value) => {
      target[prop] = value;
      return true;
    },
  });
  const canvas = {
    width: 0,
    height: 0,
    style: {} as Record<string, string>,
    getContext: () => ctx,
    remove: () => undefined,
  };
  return canvas;
}

const gif = (w = 40, h = 20) =>
  makeGif(w, h, [
    { w: 1, h: 1, indices: [0] },
    { w: 1, h: 1, indices: [1] },
  ]);

const img = (id: string, extra: Partial<ImageElement> = {}): ImageElement => ({
  id,
  path: "a.gif",
  x: 10,
  y: 10,
  w: 200,
  h: 100,
  ...extra,
});

const globals = globalThis as unknown as Record<string, unknown>;
const listeners: Record<string, () => void> = {};

function setup(images: ImageElement[], files: Record<string, Uint8Array> = { "a.gif": gif() }) {
  const page = { ...blankPage("p1", { width: 800, height: 1000 }), images };
  const doc = { pages: [page] } as unknown as InkDocument;
  const state = {
    busy: false,
    moving: false,
    setting: true,
    less: false,
    eink: false,
    low: false,
    over: false,
  };
  const versions: Record<string, number> = {};
  const calls = {
    played: [] as string[][],
    invalidated: 0,
    refreshed: 0,
    changed: 0,
    over: 0,
    read: 0,
  };
  let scrollY = 0;
  let zoom = 1;
  const ownerDocument = {
    hidden: false,
    addEventListener: (name: string, fn: () => void) => void (listeners[name] = fn),
    removeEventListener: (name: string) => void delete listeners[name],
  };
  const renderer = {
    onStale: null as ((page: string | null, area: unknown) => void) | null,
    playingPainter: null as ((image: ImageElement) => unknown) | null,
    isTransient: false,
    pagesOnScreen: () => [
      {
        box: { index: 0, id: "p1", x: 0, y: 0, width: 800, height: 1000 },
        x: 0,
        y: -scrollY,
        scale: zoom,
        dpr: 1,
        view: { w: 800, h: 600 },
      },
    ],
    shownImages: (p: { images: ImageElement[] }) => p.images,
    isImageHidden: () => false,
    paperOf: () => "#ffffff",
    hasOver: () => state.over,
    paintOver: () => void calls.over++,
    setPlayedImages: (set: Set<ImageElement>) =>
      void calls.played.push([...set].map(({ id }) => id)),
    invalidateRegion: () => {
      calls.invalidated++;
      renderer.onStale?.("p1", { minX: 0, minY: 0, maxX: 5, maxY: 5 });
    },
    refreshAll: () => void calls.refreshed++,
  };
  let wanted = false;
  const canvases: ReturnType<typeof fakeCanvas>[] = [];
  const layer = new GifLayer(renderer as never, {
    stage: { ownerDocument } as unknown as HTMLElement,
    above: {
      before: (c: ReturnType<typeof fakeCanvas>) => void canvases.push(c),
    } as unknown as HTMLElement,
    busy: () => state.busy || state.moving,
    moving: () => state.moving,
    setting: () => state.setting,
    lessMotion: () => state.less,
    eink: () => state.eink,
    lowMemory: () => state.low,
    repaint: () => void (wanted = true),
    changed: () => void calls.changed++,
  });
  layer.setFiles({
    paintImage: () => undefined,
    readGif: (path: string) => (calls.read++, Promise.resolve(files[path]?.slice().buffer ?? null)),
    versionOf: (path: string) => versions[path] ?? 0,
  } as never);
  const paint = (): void => {
    wanted = false;
    layer.beforePaint(doc);
    layer.afterPaint(doc, { usePressure: false });
  };
  /** Paint whenever asked to, as the surface's frame loop does, for `ms`. */
  const run = async (ms: number): Promise<void> => {
    for (let t = 0; t < ms; t += 10) {
      await vi.advanceTimersByTimeAsync(10);
      if (wanted) paint();
    }
  };
  /** From nothing to playing. */
  const start = async (): Promise<void> => {
    paint();
    await run(30);
    for (const player of players) if (!player.ready) player.arrive();
    await run(20);
  };
  return {
    layer,
    canvases,
    doc,
    page,
    state,
    calls,
    versions,
    renderer,
    paint,
    run,
    start,
    ownerDocument,
    zoomTo: (to: number) => void (zoom = to),
    scrollTo: (y: number) => void (scrollY = y),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  players.length = notices.length = 0;
  opaque = true;
  workerFails = false;
  draws = 0;
  globals.window = globalThis;
  globals.createEl = () => fakeCanvas();
});

afterEach(() => {
  vi.useRealTimers();
  delete globals.window;
  delete globals.createEl;
});

/** Press the Play or Pause button of a selection of the page's pictures. */
function press(t: ReturnType<typeof setup>): void {
  t.layer.actions(t.page.images)[0]?.run?.();
}

describe("GifLayer", () => {
  it("plays a GIF in view, one player for every copy of a file", async () => {
    const t = setup([img("a"), img("b", { y: 200 }), img("png", { path: "b.png" })]);
    await t.start();
    expect(players).toHaveLength(1);
    expect(t.layer.state(t.page.images[0])).toBe("playing");
    expect(t.layer.state(t.page.images[2])).toBeNull();
    const before = players[0].index;
    await t.run(110);
    expect(players[0].index).not.toBe(before);
  });

  it("asks for no paint of the page while it plays", async () => {
    const t = setup([img("a")]);
    await t.start();
    const paint = vi.spyOn(t.renderer, "pagesOnScreen");
    draws = 0;
    await t.run(1000);
    expect(draws).toBeGreaterThan(5);
    expect(paint).not.toHaveBeenCalled();
    expect(t.calls.invalidated).toBe(0);
  });

  it("holds its frame while the pen is down, and for a moment after", async () => {
    const t = setup([img("a")]);
    await t.start();
    t.state.busy = true;
    await t.run(120);
    const held = players[0].index;
    await t.run(3000);
    expect(players[0].index).toBe(held);
    t.state.busy = false;
    t.renderer.onStale?.("p1", { minX: 0, minY: 0, maxX: 5, maxY: 5 });
    await t.run(700);
    expect(players[0].index).toBe(held);
    await t.run(150);
    expect(players[0].index).not.toBe(held);
  });

  it("shows new ink over it at once, before it moves again", async () => {
    const t = setup([img("a")]);
    await t.start();
    t.state.over = true;
    t.renderer.onStale?.("p1", { minX: 20, minY: 20, maxX: 40, maxY: 40 });
    t.paint();
    expect(t.calls.over).toBe(1);
  });

  it("leaves a picture the page shows through out of the tiles, and an opaque one in", async () => {
    const whole = setup([img("a")]);
    await whole.start();
    expect(whole.calls.played).toEqual([]);
    players.length = 0;
    opaque = false;
    const clear = setup([img("a")]);
    await clear.start();
    expect(clear.calls.played).toEqual([["a"]]);
    expect(clear.calls.invalidated).toBe(1);
    players.length = 0;
    opaque = true;
    const faint = setup([img("a", { opacity: 0.5 })]);
    await faint.start();
    expect(faint.calls.played).toEqual([["a"]]);
  });

  it("pauses and plays on the button, whatever the setting", async () => {
    const t = setup([img("a")]);
    t.state.setting = false;
    await t.start();
    expect(players).toHaveLength(0);
    expect(t.layer.state(t.page.images[0])).toBe("still");
    expect(t.layer.actions([t.page.images[0]])[0]).toMatchObject({ icon: "play" });
    press(t);
    await t.start();
    expect(t.layer.actions([t.page.images[0]])[0]).toMatchObject({ icon: "pause" });
    press(t);
    await t.run(50);
    const held = players[0].index;
    await t.run(2000);
    expect(players[0].index).toBe(held);
    expect(players[0].disposed).toBe(false);
  });

  it("comes back into view on the frame it was paused on", async () => {
    const t = setup([img("a")]);
    await t.start();
    await t.run(110);
    press(t);
    const held = players[0].index;
    expect(held).toBe(1);
    t.scrollTo(900);
    t.paint();
    await t.run(1000);
    expect(players[0].disposed).toBe(true);
    t.scrollTo(0);
    t.paint();
    await t.run(1000);
    expect(players[1].index).toBe(held);
  });

  it("stands still with reduced motion until asked, and always on e-ink", async () => {
    const t = setup([img("a")]);
    t.state.less = true;
    await t.start();
    expect(players).toHaveLength(0);
    expect(t.layer.state(t.page.images[0])).toBe("still");
    t.state.eink = true;
    expect(t.layer.actions([t.page.images[0]])).toEqual([]);
    press(t);
    await t.run(1000);
    expect(players).toHaveLength(0);
  });

  it("says so when a GIF is too large to play here", async () => {
    const t = setup([img("a")], { "a.gif": gif(4000, 3000) });
    await t.start();
    expect(players).toHaveLength(0);
    press(t);
    await t.run(50);
    expect(notices).toHaveLength(1);
    t.paint();
    await t.run(1000);
    expect(notices).toHaveLength(1);
    expect(t.layer.state(t.page.images[0])).toBe("still");
  });

  it("follows the setting while a notebook is open", async () => {
    const t = setup([img("a")]);
    await t.start();
    t.state.setting = false;
    gifSettingChanged();
    await t.run(50);
    expect(players[0].disposed).toBe(true);
    expect(t.layer.state(t.page.images[0])).toBe("still");
  });

  it("stops one that was asked to play when the setting goes off, and plays it again when asked", async () => {
    const t = setup([img("a")]);
    await t.start();
    press(t);
    press(t);
    expect(t.layer.state(t.page.images[0])).toBe("playing");
    t.state.setting = false;
    gifSettingChanged();
    await t.run(1000);
    expect(players[0].disposed).toBe(true);
    press(t);
    await t.start();
    expect(t.layer.state(t.page.images[0])).toBe("playing");
  });

  it("offers the button for a selection that holds ink and pictures too", async () => {
    const t = setup([img("png", { path: "b.png" }), img("a")]);
    await t.start();
    expect(t.layer.actions(t.page.images)).toHaveLength(1);
    expect(t.layer.actions([t.page.images[0]])).toEqual([]);
    press(t);
    expect(t.layer.state(t.page.images[1])).toBe("still");
  });

  it("goes on playing zoomed far in", async () => {
    const t = setup([img("a", { w: 780, h: 900 })]);
    t.state.over = true;
    await t.start();
    t.zoomTo(6);
    t.paint();
    await t.run(1000);
    expect(players[0].disposed).toBe(false);
    expect(t.layer.state(t.page.images[0])).toBe("playing");
    // The view with its margin, not all of the picture at six times its size.
    const { width, height } = t.canvases[0];
    expect(width * height).toBeGreaterThan(400_000);
    expect(width * height).toBeLessThanOrEqual(800 * 600 * 1.5 * 1.5);
  });

  it("keeps within the memory there is when ink first lies over it zoomed in", async () => {
    const t = setup([img("a", { w: 780, h: 900 })]);
    t.state.low = true;
    await t.start();
    t.zoomTo(12);
    t.paint();
    t.state.over = true;
    t.renderer.onStale?.("p1", { minX: 0, minY: 0, maxX: 5, maxY: 5 });
    t.paint();
    const { width, height } = t.canvases[0];
    expect(width * height * 12).toBeLessThanOrEqual(40 * 1024 * 1024);
  });

  it("makes no canvas anew while the page moves, and does once it rests", async () => {
    const t = setup([img("a", { w: 780, h: 900 })]);
    t.zoomTo(3);
    await t.start();
    t.state.moving = true;
    draws = 0;
    for (let y = 0; y <= 1500; y += 100) {
      t.scrollTo(y);
      t.paint();
    }
    expect(draws).toBe(0);
    t.state.moving = false;
    await t.run(1000);
    expect(draws).toBeGreaterThan(0);
    expect(t.canvases[0].style.display).toBe("");
  });

  it("does not begin under the pen", async () => {
    opaque = false;
    const t = setup([img("a")]);
    t.paint();
    await t.run(30);
    t.state.busy = true;
    t.paint();
    players[0].arrive();
    await t.run(1000);
    expect(t.calls.invalidated).toBe(0);
    t.state.busy = false;
    await t.run(1700);
    expect(t.calls.played).toEqual([["a"]]);
  });

  it("does not read a file it will never play", async () => {
    const t = setup([img("a")]);
    t.state.eink = true;
    await t.start();
    expect(t.calls.read).toBe(0);
  });

  it("gives a dragged picture the frame it plays", async () => {
    const t = setup([img("a")]);
    expect(t.renderer.playingPainter?.(img("a"))).toBeNull();
    await t.start();
    expect(t.renderer.playingPainter?.(img("a"))).not.toBeNull();
    expect(t.renderer.playingPainter?.(img("b", { path: "b.png" }))).toBeNull();
  });

  it("lets go of a GIF that is deleted, replaced or out of view", async () => {
    const t = setup([img("a")]);
    await t.start();
    t.page.images = [];
    t.paint();
    await t.run(1000);
    expect(players[0].disposed).toBe(true);

    t.page.images = [img("a")];
    await t.start();
    t.versions["a.gif"] = 1;
    t.paint();
    await t.run(1000);
    expect(players[1].disposed).toBe(true);
    expect(players).toHaveLength(3);
  });

  it("keeps a moved picture playing where it is now", async () => {
    const t = setup([img("a")]);
    await t.start();
    expect(t.canvases[0].style.transform).toContain("translate(10px, 10px)");
    // As TransformImage does it, and as an undo that brings back another object.
    t.page.images[0].x = 300;
    t.paint();
    expect(t.canvases[0].style.transform).toContain("translate(300px, 10px)");
    t.page.images = [img("a", { y: 50 })];
    t.paint();
    expect(t.canvases[0].style.transform).toContain("translate(10px, 50px)");
    await t.run(1200);
    expect(players).toHaveLength(1);
    expect(players[0].disposed).toBe(false);
  });

  it("gives everything back when it has been out of sight for a while", async () => {
    const t = setup([img("a")]);
    await t.start();
    t.ownerDocument.hidden = true;
    listeners.visibilitychange();
    const held = players[0].index;
    await t.run(5000);
    expect([players[0].index, players[0].disposed]).toEqual([held, false]);
    await t.run(6000);
    expect(players[0].disposed).toBe(true);
    t.ownerDocument.hidden = false;
    listeners.visibilitychange();
    await t.start();
    expect(players).toHaveLength(2);
  });

  it("leaves a still GIF, a broken one and a missing one to the tiles", async () => {
    const still = makeGif(4, 4, [{ w: 1, h: 1, indices: [0] }]);
    const files = { "one.gif": still, "bad.gif": Uint8Array.of(1, 2, 3) };
    const paths = ["one.gif", "bad.gif", "gone.gif"];
    const t = setup(
      paths.map((path) => img(path, { path })),
      files,
    );
    await t.start();
    expect(players).toHaveLength(0);
    expect(t.page.images.map((image) => t.layer.state(image))).toEqual([null, null, null]);
  });

  it("puts a GIF back in the tiles when its frames cannot be read", async () => {
    opaque = false;
    const t = setup([img("a")]);
    await t.start();
    players[0].onFailed();
    await t.run(1000);
    expect(t.calls.played.at(-1)).toEqual([]);
    expect(t.layer.state(t.page.images[0])).toBeNull();
  });

  it("stays still where no worker can start", async () => {
    workerFails = true;
    const t = setup([img("a")]);
    await t.start();
    await t.run(1000);
    expect(players).toHaveLength(0);
    expect(t.layer.state(t.page.images[0])).toBeNull();
  });

  it("stops for good when it is destroyed", async () => {
    const t = setup([img("a")]);
    await t.start();
    t.layer.destroy();
    expect(players[0].disposed).toBe(true);
    expect(t.renderer.onStale).toBeNull();
    expect(listeners.visibilitychange).toBeUndefined();
    t.paint();
    await t.run(1000);
    expect(players).toHaveLength(1);
  });
});
