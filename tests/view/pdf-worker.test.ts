/**
 * The PDF worker's protocol, with the browser's Worker replaced by a fake
 * that answers as the real worker script does.
 */
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NIGHT_IDLE_MS } from "../../src/canvas/night-gl";

vi.mock("obsidian", async () => ({
  ...(await import("./fake-obsidian")),
  loadPdfJs: () => Promise.resolve({}),
}));

const {
  PdfCanvasUnavailable,
  PdfWorker,
  PdfRenderCancelled,
  acquirePdfWorker,
  releasePdfWorker,
  pdfAssets,
  pdfJsBase,
} = await import("../../src/view/pdf-worker");
const { PdfLocked, pdfPasswords } = await import("../../src/view/pdf-password");

type Message = { fineNotesPdf: true; id: number; type: string; [key: string]: unknown };

/** How the fake answers; tests change it. */
const behaviour = {
  init: (): object => ({ ok: true }),
  hold: false,
  held: [] as Array<() => void>,
  /** Never answer `init`: a worker that hangs while starting. */
  silent: false,
  /** Answer renders as refused a canvas, as iOS does once canvases hold too much. */
  noCanvas: false,
  bitmaps: [] as Array<{ close: ReturnType<typeof vi.fn> }>,
};
let workers: FakeWorker[] = [];

class FakeWorker {
  readonly posted: Message[] = [];
  terminated = false;
  private readonly listeners = new Map<string, Array<(event: unknown) => void>>();
  constructor(
    readonly url: string,
    readonly options: object,
  ) {
    workers.push(this);
  }
  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  terminate(): void {
    this.terminated = true;
  }
  postMessage(message: Message): void {
    this.posted.push(message);
    const answer = (body: object) =>
      queueMicrotask(() =>
        this.emit("message", { data: { fineNotesPdf: true, id: message.id, ...body } }),
      );
    switch (message.type) {
      case "init":
        if (!behaviour.silent) answer(behaviour.init());
        break;
      case "open":
        answer({ ok: true, pages: 12 });
        break;
      case "size":
        answer({ ok: true, width: 600, height: 800 });
        break;
      case "searchText":
        answer({
          ok: true,
          value: {
            width: 600,
            height: 800,
            transform: [1, 0, 0, -1, 0, 800],
            items: [],
            styles: {},
            annotations: [],
          },
        });
        break;
      case "render": {
        if (behaviour.noCanvas) {
          answer({ ok: false, memory: true, error: "No canvas memory" });
          break;
        }
        const bitmap = { width: message.width, height: message.height, close: vi.fn() };
        behaviour.bitmaps.push(bitmap);
        const send = () => answer({ ok: true, bitmap });
        if (behaviour.hold) behaviour.held.push(send);
        else send();
        break;
      }
      case "cancel":
        // The real worker answers the cancelled render instead.
        answer({ ok: false, cancelled: true });
        this.posted.at(-1)!.id = message.target as number;
        break;
    }
  }
}

const globals = globalThis as Record<string, unknown>;

beforeEach(() => {
  workers = [];
  behaviour.init = () => ({ ok: true });
  behaviour.hold = false;
  behaviour.held = [];
  behaviour.silent = false;
  behaviour.noCanvas = false;
  behaviour.bitmaps = [];
  vi.stubGlobal("window", {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    location: { origin: "app://obsidian.md" },
  });
  globals.Worker = FakeWorker;
  globals.OffscreenCanvas = class {};
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:worker");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete globals.Worker;
  delete globals.OffscreenCanvas;
});

describe("PdfWorker", () => {
  it("starts a module worker with pdf.js from where Obsidian loaded it", async () => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { name: "capacitor://localhost/lib/pdfjs/pdf.min.mjs" } as PerformanceEntry,
    ]);
    const worker = await PdfWorker.start();
    expect(worker?.alive).toBe(true);
    expect(workers[0].options).toEqual({ type: "module" });
    expect(workers[0].posted[0]).toMatchObject({
      type: "init",
      base: "capacitor://localhost/lib/pdfjs/",
      assets: { cMapUrl: "capacitor://localhost/lib/pdfjs/cmaps/", cMapPacked: true },
    });
    worker?.destroy();
    expect(worker?.alive).toBe(false);
    expect(workers[0].terminated).toBe(true);
  });

  it("falls back to the app bundle's place for pdf.js", () => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([]);
    expect(pdfJsBase()).toBe("app://obsidian.md/lib/pdfjs/");
  });

  it("points pdf.js at the folders Obsidian ships beside it, as its own viewer does", () => {
    expect(pdfAssets("capacitor://localhost/lib/pdfjs/")).toEqual({
      cMapUrl: "capacitor://localhost/lib/pdfjs/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "capacitor://localhost/lib/pdfjs/standard_fonts/",
      wasmUrl: "capacitor://localhost/lib/pdfjs/wasm/",
      iccUrl: "capacitor://localhost/lib/pdfjs/iccs/",
    });
  });

  it("is unavailable without workers or OffscreenCanvas, or if pdf.js fails to load in it", async () => {
    delete globals.OffscreenCanvas;
    expect(await PdfWorker.start()).toBeNull();
    globals.OffscreenCanvas = class {};
    behaviour.init = () => ({ ok: false, error: "import failed" });
    expect(await PdfWorker.start()).toBeNull();
    expect(workers.at(-1)?.terminated).toBe(true);
  });

  it("gives up on a worker that never answers", async () => {
    behaviour.silent = true;
    expect(await PdfWorker.start(20)).toBeNull();
    expect(workers[0].terminated).toBe(true);
  });

  it("opens a PDF, reads a page's size and renders a bitmap of the planned size", async () => {
    const worker = (await PdfWorker.start())!;
    const bytes = new ArrayBuffer(8);
    expect(await worker.open("a.pdf", bytes)).toBe(12);
    expect(await worker.pageSize("a.pdf", 3)).toEqual({ width: 600, height: 800 });
    const { bitmap } = await worker.render("a.pdf", 3, { sourceScale: 2, width: 512, height: 256 })
      .promise;
    expect([bitmap.width, bitmap.height]).toEqual([512, 256]);
    expect(workers[0].posted.find((m) => m.type === "render")).toMatchObject({
      path: "a.pdf",
      page: 3,
      sourceScale: 2,
    });
    worker.close("a.pdf");
    expect(workers[0].posted.at(-1)).toMatchObject({ type: "close", path: "a.pdf" });
    worker.destroy();
  });

  it("rejects a cancelled render as cancelled, and frees a bitmap that lands after", async () => {
    const worker = (await PdfWorker.start())!;
    behaviour.hold = true;
    const render = worker.render("a.pdf", 0, { sourceScale: 1, width: 10, height: 10 });
    render.cancel();
    render.cancel(); // twice is once
    expect(workers[0].posted.filter((m) => m.type === "cancel")).toHaveLength(1);
    await expect(render.promise).rejects.toBeInstanceOf(PdfRenderCancelled);
    // The worker had finished it anyway: its bitmap arrives unasked and is freed.
    behaviour.held[0]();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(behaviour.bitmaps[0].close).toHaveBeenCalled();
    worker.destroy();
  });

  it("tells a refused canvas from a failed render, and stays alive", async () => {
    const worker = (await PdfWorker.start())!;
    behaviour.noCanvas = true;
    const render = worker.render("a.pdf", 0, { sourceScale: 4, width: 1024, height: 1024 });
    await expect(render.promise).rejects.toBeInstanceOf(PdfCanvasUnavailable);
    expect(worker.alive).toBe(true);
    worker.destroy();
  });

  it("fails every pending call when the worker dies", async () => {
    const worker = (await PdfWorker.start())!;
    behaviour.hold = true;
    const render = worker.render("a.pdf", 0, { sourceScale: 1, width: 10, height: 10 });
    workers[0].emit("error", { message: "out of memory" });
    await expect(render.promise).rejects.toThrow("out of memory");
    expect(worker.alive).toBe(false);
    await expect(worker.open("b.pdf", new ArrayBuffer(1))).rejects.toThrow("closed");
  });

  it("ignores messages that are not its own, such as pdf.js's", async () => {
    const worker = (await PdfWorker.start())!;
    workers[0].emit("message", { data: { sourceName: "worker", targetName: "main" } });
    workers[0].emit("message", { data: null });
    expect(await worker.open("a.pdf", new ArrayBuffer(1))).toBe(12);
    worker.destroy();
  });

  it("yields searchText until in-flight renders finish", async () => {
    behaviour.hold = true;
    const worker = await PdfWorker.start();
    expect(worker).not.toBeNull();
    const render = worker!.render("book.pdf", 0, { sourceScale: 1, width: 100, height: 100 });
    const search = worker!.searchText("book.pdf", 5);
    await Promise.resolve();
    await Promise.resolve();
    // searchText has not even been posted to the worker while the render is active.
    expect(workers[0].posted.some((m) => m.type === "searchText")).toBe(false);
    // Finish the render: searchText proceeds immediately after.
    behaviour.held.shift()!();
    await render.promise;
    const text = await search;
    expect(text.width).toBe(600);
    expect(workers[0].posted.some((m) => m.type === "searchText")).toBe(true);
    worker!.destroy();
  });
});

describe("the shared worker", () => {
  it("starts once for every user and stops when the last lets go", async () => {
    const [a, b] = await Promise.all([acquirePdfWorker(), acquirePdfWorker()]);
    expect(a).toBe(b);
    expect(workers).toHaveLength(1);
    releasePdfWorker();
    await Promise.resolve();
    expect(workers[0].terminated).toBe(false);
    releasePdfWorker();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(workers[0].terminated).toBe(true);
    releasePdfWorker(); // one too many: harmless
    const c = await acquirePdfWorker();
    expect(workers).toHaveLength(2);
    expect(c).not.toBe(a);
    releasePdfWorker();
  });
});

describe("worker script interactive open race", () => {
  afterEach(() => {
    pdfPasswords.configure(null, null);
    pdfPasswords.askAgain();
  });

  type UpdatePassword = (password: string | Error) => void;
  interface FakeLoadingTask {
    promise: Promise<{ numPages: number; destroy: ReturnType<typeof vi.fn> }>;
    onPassword?: ((update: UpdatePassword, reason: number) => void) | null;
  }

  function makeLockedDoc(correct: string | null) {
    const destroy = vi.fn();
    const task: FakeLoadingTask = {
      promise: Promise.resolve({ numPages: 0, destroy }),
    };
    task.promise = new Promise((resolve, reject) => {
      const update: UpdatePassword = (password) => {
        if (password instanceof Error) {
          reject(Object.assign(new Error("No password given"), { name: "PasswordException" }));
        } else if (password === correct) {
          resolve({ numPages: 7, destroy });
        } else {
          ask(2);
        }
      };
      const ask = (reason: number): void => {
        if (!task.onPassword) {
          reject(Object.assign(new Error("No password given"), { name: "PasswordException" }));
        } else {
          task.onPassword(update, reason);
        }
      };
      queueMicrotask(() => (correct === null ? resolve({ numPages: 7, destroy }) : ask(1)));
    });
    return { task, destroy };
  }

  async function startScriptWorker(
    getDocument: (params: { data: ArrayBuffer }) => FakeLoadingTask,
  ) {
    const blobs = new Map<string, Blob>();
    vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      const url = `blob:script-${blobs.size}`;
      blobs.set(url, obj as Blob);
      return url;
    });

    class ScriptWorker {
      private readonly mainListeners = new Map<string, Array<(event: unknown) => void>>();
      private readonly workerListeners: Array<(event: { data: unknown }) => void> = [];
      private readonly inbox: unknown[] = [];
      private ready = false;

      constructor(url: string) {
        const blob = blobs.get(url);
        if (!blob) throw new Error("Missing worker blob");
        const selfObj = {
          fonts: {},
          addEventListener: (type: string, fn: (event: { data: unknown }) => void) => {
            if (type === "message") this.workerListeners.push(fn);
          },
          postMessage: (data: unknown) => {
            queueMicrotask(() => {
              for (const fn of this.mainListeners.get("message") ?? []) fn({ data });
            });
          },
          __fakeImport: () => Promise.resolve({ getDocument }),
        };
        void blob.text().then((source) => {
          const patched = source.replace(/await import\([^)]+\)/g, "await self.__fakeImport()");
          vm.runInNewContext(patched, {
            self: selfObj,
            globalThis: selfObj,
            OffscreenCanvas: globals.OffscreenCanvas,
            Map,
            Set,
            Error,
            Promise,
            performance,
            setTimeout,
            clearTimeout,
          });
          this.ready = true;
          for (const msg of this.inbox.splice(0)) this.deliverToWorker(msg);
        });
      }

      addEventListener(type: string, listener: (event: unknown) => void): void {
        this.mainListeners.set(type, [...(this.mainListeners.get(type) ?? []), listener]);
      }

      postMessage(data: unknown): void {
        if (!this.ready) {
          this.inbox.push(data);
          return;
        }
        this.deliverToWorker(data);
      }

      private deliverToWorker(data: unknown): void {
        queueMicrotask(() => {
          for (const fn of this.workerListeners) fn({ data });
        });
      }

      terminate(): void {
        this.workerListeners.length = 0;
      }
    }

    globals.Worker = ScriptWorker;
    const worker = await PdfWorker.start();
    if (!worker) throw new Error("ScriptWorker failed to start");
    return worker;
  }

  it("prompts and unlocks when an interactive open arrives during a failing background open", async () => {
    const prompt = vi.fn().mockResolvedValue("secret");
    pdfPasswords.configure(null, prompt);
    pdfPasswords.askAgain();

    const getDocument = vi.fn(() => makeLockedDoc("secret").task);
    const worker = await startScriptWorker(getDocument);

    const background = worker.open("locked.pdf", new ArrayBuffer(4), false);
    const interactive = worker.open("locked.pdf", new ArrayBuffer(4), true);

    await expect(background).rejects.toBeInstanceOf(PdfLocked);
    await expect(interactive).resolves.toBe(7);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(prompt).toHaveBeenCalledWith("locked.pdf", false);
    expect(getDocument).toHaveBeenCalledTimes(2);

    worker.destroy();
  });

  it("shares a single getDocument and refcount when the in-flight background open succeeds", async () => {
    const prompt = vi.fn().mockResolvedValue("secret");
    pdfPasswords.configure(null, prompt);
    pdfPasswords.askAgain();

    let destroyed: ReturnType<typeof vi.fn> | undefined;
    const getDocument = vi.fn(() => {
      const { task, destroy } = makeLockedDoc(null);
      destroyed = destroy;
      return task;
    });
    const worker = await startScriptWorker(getDocument);

    const [bgPages, fgPages] = await Promise.all([
      worker.open("plain.pdf", new ArrayBuffer(4), false),
      worker.open("plain.pdf", new ArrayBuffer(4), true),
    ]);

    expect(bgPages).toBe(7);
    expect(fgPages).toBe(7);
    expect(getDocument).toHaveBeenCalledTimes(1);
    expect(prompt).not.toHaveBeenCalled();

    worker.close("plain.pdf");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(destroyed).not.toHaveBeenCalled();

    worker.close("plain.pdf");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(destroyed).toHaveBeenCalledTimes(1);

    worker.destroy();
  });

  describe("a page in its night colours", () => {
    /** Canvases of the worker, with a graphics card that works, or one that does not. */
    function offscreen(card: { lost?: boolean; refused?: boolean; throws?: boolean }) {
      const calls = { contexts: 0, table: 0 };
      const kinds: string[] = [];
      class Canvas {
        kind = "page";
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext(type: string) {
          if (type === "2d") return {};
          this.kind = "night";
          calls.contexts++;
          if (card.refused) return null;
          const size = (key: "width" | "height") => this[key];
          const gl: Record<string, unknown> = {
            NO_ERROR: 0,
            getError: () => 0,
            getParameter: () => 8192,
            getProgramParameter: () => true,
            createShader: () => ({}),
            createProgram: () => ({}),
            isContextLost: () => card.lost === true,
            texImage3D: (...a: unknown[]) => (calls.table = (a[9] as Uint8Array).length),
            get drawingBufferWidth() {
              return size("width");
            },
            get drawingBufferHeight() {
              return size("height");
            },
          };
          return new Proxy(gl, { get: (o, k: string) => (k in o ? o[k] : () => null) });
        }
        transferToImageBitmap() {
          if (card.throws) throw new Error("the context is lost");
          kinds.push(this.kind);
          return { kind: this.kind, width: this.width, height: this.height, close: vi.fn() };
        }
      }
      globals.OffscreenCanvas = Canvas;
      return { calls, kinds };
    }
    const openPage = async () => {
      const page = {
        getViewport: () => ({ width: 60, height: 80 }),
        render: () => ({ promise: Promise.resolve() }),
      };
      const doc = { numPages: 1, getPage: () => Promise.resolve(page), destroy: vi.fn() };
      const worker = await startScriptWorker(() => ({ promise: Promise.resolve(doc) }) as never);
      await worker.open("a.pdf", new ArrayBuffer(4));
      const render = (night?: "copy" | "only") =>
        worker.render("a.pdf", 0, {
          sourceScale: 1,
          width: 60,
          height: 80,
          ...(night ? { night } : {}),
        }).promise;
      return { render, worker };
    };

    it("comes beside the true image, or in its place, with one context for all", async () => {
      const { calls } = offscreen({});
      const { render, worker } = await openPage();
      expect(await render()).toMatchObject({ bitmap: { kind: "page" } });
      expect(calls.contexts).toBe(0);
      const copy = await render("copy");
      expect(copy).toMatchObject({
        bitmap: { kind: "page", width: 60 },
        night: { kind: "night", width: 60, height: 80 },
      });
      expect(copy.dark).toBeUndefined();
      expect(await render("only")).toMatchObject({ bitmap: { kind: "night" }, dark: true });
      const drawnElsewhere = { width: 30, height: 40, close: vi.fn() };
      expect(await worker.turned(drawnElsewhere as never)).toMatchObject({
        kind: "night",
        width: 30,
      });
      expect(drawnElsewhere.close).toHaveBeenCalledOnce();
      expect(calls).toEqual({ contexts: 1, table: 33 ** 3 * 4 });
    });

    it("gives its memory back when idle and keeps its context, also where that fails", async () => {
      const card = { throws: false };
      const { calls, kinds } = offscreen(card);
      const idle = vi.spyOn(globalThis, "setTimeout");
      const { render } = await openPage();
      const flush = () => {
        const timer = idle.mock.calls.filter(([, ms]) => ms === NIGHT_IDLE_MS).at(-1);
        (timer![0] as () => void)();
      };
      await render("only");
      kinds.length = 0;
      flush();
      expect(kinds).toEqual(["night", "night", "night", "night"]);
      await render("only");
      expect(calls.contexts).toBe(1);

      card.throws = true;
      expect(flush).not.toThrow();
      card.throws = false;
      expect(await render("only")).toMatchObject({ bitmap: { kind: "night" }, dark: true });
      expect(calls.contexts).toBe(2);
      idle.mockRestore();
    });

    it.each([{ refused: true }, { lost: true }])(
      "is left out when the graphics card fails (%o), and not asked of it again at once",
      async (card) => {
        const { calls } = offscreen(card);
        const { render } = await openPage();
        for (const night of ["copy", "only"] as const) {
          const image = await render(night);
          expect(image).toMatchObject({ bitmap: { kind: "page" } });
          expect([image.night, image.dark]).toEqual([undefined, undefined]);
        }
        expect(calls.contexts).toBe(1);
      },
    );
  });

  it("starts only one interactive retry when two interactive opens wait on a failing background open", async () => {
    const prompt = vi.fn().mockResolvedValue("secret-two");
    pdfPasswords.configure(null, prompt);
    pdfPasswords.askAgain();

    const getDocument = vi.fn(() => makeLockedDoc("secret-two").task);
    const worker = await startScriptWorker(getDocument);

    const background = worker.open("two.pdf", new ArrayBuffer(4), false);
    const first = worker.open("two.pdf", new ArrayBuffer(4), true);
    const second = worker.open("two.pdf", new ArrayBuffer(4), true);

    await expect(background).rejects.toBeInstanceOf(PdfLocked);
    await expect(Promise.all([first, second])).resolves.toEqual([7, 7]);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(getDocument).toHaveBeenCalledTimes(2);

    worker.destroy();
  });

  it("yields searchText until in-flight renders finish", async () => {
    behaviour.hold = true;
    const worker = await PdfWorker.start();
    expect(worker).not.toBeNull();
    const render = worker!.render("book.pdf", 0, { sourceScale: 1, width: 100, height: 100 });
    const search = worker!.searchText("book.pdf", 5);
    await Promise.resolve();
    await Promise.resolve();
    // searchText has not even been posted to the worker while the render is active.
    expect(workers[0].posted.some((m) => m.type === "searchText")).toBe(false);
    // Finish the render: searchText proceeds immediately after.
    behaviour.held.shift()!();
    await render.promise;
    const text = await search;
    expect(text.width).toBe(600);
    expect(workers[0].posted.some((m) => m.type === "searchText")).toBe(true);
    worker!.destroy();
  });

  it("cleans up pages after searchText and skips getAnnotations in the worker script", async () => {
    const cleanup = vi.fn();
    const getAnnotations = vi.fn(async () => []);
    const getTextContent = vi.fn(async () => ({
      items: [{ str: "Hello", transform: [12, 0, 0, 12, 10, 100], width: 30, height: 12 }],
      styles: {},
    }));
    const page = {
      getViewport: () => ({ width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] }),
      getTextContent,
      getAnnotations,
      cleanup,
    };
    const getDocument = vi.fn(() => ({
      promise: Promise.resolve({
        numPages: 5,
        getPage: vi.fn(async () => page),
        destroy: vi.fn(async () => undefined),
      }),
    }));
    const worker = await startScriptWorker(getDocument);
    await worker.open("book.pdf", new ArrayBuffer(4), false);

    const res = await worker.searchText("book.pdf", 0);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].str).toBe("Hello");
    expect(getTextContent).toHaveBeenCalledTimes(1);
    expect(getAnnotations).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledTimes(1);

    worker.destroy();
  });
});
