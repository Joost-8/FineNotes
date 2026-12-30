/**
 * pdf.js in a background worker, so PDF pages render without taking time
 * from the thread that scrolls the page and draws the ink.
 *
 * The worker loads Obsidian's own pdf.js (the files `loadPdfJs` loads, from
 * the app bundle; not a public API, hence the fallback) in "fake worker"
 * mode, so parsing and drawing share its one thread, and draws into an
 * OffscreenCanvas, handing back an ImageBitmap. Measured with the beta's PDF
 * test on an iPad (2026-10-03): it starts, its fonts load, its pages are
 * pixel-identical to the main thread's, and handing a page back costs
 * nothing. research/PDF_RENDERING.md has the recipe and its sources.
 *
 * One worker serves every open notebook (`acquirePdfWorker`); if it cannot
 * start, callers get `null` and render on the main thread as before.
 */

import { loadPdfJs } from "obsidian";
import { NIGHT_IDLE_MS, makeNightProgram, nightKit } from "../canvas/night-gl";
import { PdfLocked, type PdfUnlock, pdfPasswords } from "./pdf-password";
import {
  type TextWorker,
  type WorkerPageText,
  keptOperators,
  shapePageText,
} from "./pdf-worker-text";

/** Tags this module's messages: pdf.js's own worker code posts on the same port. */
const TAG = "fineNotesPdf";
/** Starting the worker and loading pdf.js into it; past this it counts as unavailable. */
const START_TIMEOUT_MS = 15_000;

/** What to draw: pdf.js's viewport scale, the bitmap's size, and an optional offset. */
export interface PdfWorkerPlan {
  /** `false`: draw none of the PDF's own annotations (`PdfBackdrop.annotations`). */
  annotations?: false;
  /** Whether to retain the parsed PDF page in `warmPages` (thumbnails set `false`). */
  warm?: boolean;
  sourceScale: number;
  width: number;
  height: number;
  transform?: readonly number[];
  /**
   * The page in its night colours (`night-gl.ts`): beside the true one
   * (`"copy"`), or in its place (`"only"`). Left out of the answer where the
   * worker has no WebGL 2.
   */
  night?: "copy" | "only";
}

/** A page drawn: its image, and what {@link PdfWorkerPlan.night} asked for. */
export interface PdfWorkerImage {
  bitmap: ImageBitmap;
  /** The same page in its night colours. */
  night?: ImageBitmap;
  /** `bitmap` itself is in its night colours. */
  dark?: true;
}

export interface PdfWorkerRender {
  promise: Promise<PdfWorkerImage>;
  cancel: () => void;
}

/** A render the caller cancelled; not a failure. */
export class PdfRenderCancelled extends Error {
  constructor() {
    super("PDF render cancelled");
    this.name = "PdfRenderCancelled";
  }
}

/** The worker was refused a canvas: out of canvas memory (iOS), not a fault of the PDF. */
export class PdfCanvasUnavailable extends Error {
  constructor() {
    super("No canvas memory for the PDF page");
    this.name = "PdfCanvasUnavailable";
  }
}

/** How long the worker does without night colours after its graphics card refused them, ms. */
const NIGHT_REST_MS = 10_000;

const WORKER_SOURCE = `
self.activeWindow = self;
const TAG = ${JSON.stringify(TAG)};
const shapePageText = (${shapePageText.toString()});
const keptOperators = (${keptOperators.toString()});
const makeNightProgram = (${makeNightProgram.toString()});
let nightKit = null;
let nightPass = null;
let nightRest = 0;
let nightIdle = 0;
// WebKit keeps the last images' buffers, 100 MB on the iPad, whatever size the
// canvas is given; tiny images take their place. The context stays: a new one
// in the middle of a swipe drops frames there.
const flushNight = () => {
  if (!nightPass) return;
  try {
    for (let i = 0; i < 4; i++) {
      nightPass.gl.drawArrays(nightPass.gl.TRIANGLE_STRIP, 0, 4);
      nightPass.canvas.transferToImageBitmap().close();
    }
  } catch {
    // The context was lost. An error out of a timer would end the worker.
    nightPass = null;
  }
};
// The page on the canvas in its night colours, or null. The graphics memory
// it took is given back: a page image is up to 36 MB.
const nightImage = (page) => {
  if (!nightKit || performance.now() < nightRest) return null;
  clearTimeout(nightIdle);
  nightIdle = setTimeout(flushNight, ${NIGHT_IDLE_MS});
  let image = null;
  try {
    if (!nightPass || nightPass.gl.isContextLost()) {
      nightPass = makeNightProgram(new OffscreenCanvas(1, 1), nightKit);
    }
    if (nightPass) {
      const { canvas, gl, part, maxSize } = nightPass;
      const { width, height } = page;
      if (width > maxSize || height > maxSize) return null;
      canvas.width = width;
      canvas.height = height;
      if (gl.drawingBufferWidth === width && gl.drawingBufferHeight === height) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, page);
        gl.viewport(0, 0, width, height);
        gl.uniform4f(part, 0, 0, 1, 1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (gl.getError() === gl.NO_ERROR) image = canvas.transferToImageBitmap();
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      canvas.width = canvas.height = 1;
      if (image && !gl.isContextLost()) return image;
    }
  } catch {
    // As where there is no WebGL 2.
  }
  if (image) image.close();
  nightPass = null;
  nightRest = performance.now() + ${NIGHT_REST_MS};
  return null;
};
let lib = null;
let assets = {};
const docs = new Map();
const tasks = new Map();
const pageUsers = new Map();
const warmPages = new Map();
const MAX_WARM_PAGES = 4;
const cancelled = new Set();
const asks = new Map();
let nextAsk = 1;
const ownerDocument = {
  fonts: self.fonts,
  createElement: (name) => (name === "canvas" ? new OffscreenCanvas(1, 1) : null),
};
const reply = (id, body, transfer) => self.postMessage({ [TAG]: true, id, ...body }, transfer || []);
const startOpen = (path, bytes, openId, interactive) => {
  const task = lib.getDocument({ data: bytes, ownerDocument, ...assets });
  // A locked PDF: the page asks for its password (pdf-password.ts).
  task.onPassword = (update, reason) => {
    const ask = nextAsk++;
    asks.set(ask, update);
    self.postMessage({ [TAG]: true, password: true, open: openId, ask, reason });
  };
  const entry = { users: 0, interactive, promise: task.promise };
  docs.set(path, entry);
  entry.promise.catch(() => docs.get(path) === entry && docs.delete(path));
  return entry;
};
const doc = (path) => {
  const open = docs.get(path);
  if (!open) throw new Error("PDF not open: " + path);
  return open.promise;
};
const evictWarm = (key) => {
  const page = warmPages.get(key);
  if (!page) return;
  warmPages.delete(key);
  if (!pageUsers.has(key) && typeof page.cleanup === "function") page.cleanup();
};
const keepWarm = (key, page) => {
  if (warmPages.has(key)) warmPages.delete(key);
  warmPages.set(key, page);
  while (warmPages.size > MAX_WARM_PAGES) {
    evictWarm(warmPages.keys().next().value);
  }
};
const usePage = async (path, pageIndex, fn, warm = false) => {
  const key = path + "\\0" + pageIndex;
  pageUsers.set(key, (pageUsers.get(key) || 0) + 1);
  let page = null;
  try {
    page = warmPages.get(key) || (await (await doc(path)).getPage(pageIndex + 1));
    return await fn(page);
  } finally {
    const left = (pageUsers.get(key) || 1) - 1;
    if (left <= 0) {
      pageUsers.delete(key);
      if (warm && page) keepWarm(key, page);
      else if (page && !warmPages.has(key) && typeof page.cleanup === "function") page.cleanup();
    } else {
      pageUsers.set(key, left);
    }
  }
};
self.addEventListener("message", async (event) => {
  const m = event.data;
  if (!m || m[TAG] !== true) return;
  const id = m.id;
  if (m.type === "password") {
    const update = asks.get(m.ask);
    asks.delete(m.ask);
    if (update) update(typeof m.password === "string" ? m.password : new Error("PDF locked"));
    return;
  }
  try {
    if (m.type === "init") {
      if (!lib) {
        lib = await import(m.base + "pdf.min.mjs");
        globalThis.pdfjsWorker = await import(m.base + "pdf.worker.min.mjs");
      }
      // Fetch them from here: left to choose, pdf.js reads document.baseURI,
      // which a worker has not, and no page is open to fetch them for us.
      assets = m.assets ? { ...m.assets, useWorkerFetch: true } : {};
      reply(id, { ok: true });
    } else if (m.type === "open") {
      let open = docs.get(m.path);
      // A foreground open must not fail on an in-flight background open that
      // cannot prompt: share it if it unlocks, else open interactively.
      while (open && !open.interactive && m.interactive) {
        open.users++;
        try {
          return reply(id, { ok: true, pages: (await open.promise).numPages });
        } catch {
          open.users--;
          if (docs.get(m.path) === open) docs.delete(m.path);
          open = docs.get(m.path);
        }
      }
      if (!open) open = startOpen(m.path, m.bytes, id, !!m.interactive);
      open.users++;
      reply(id, { ok: true, pages: (await open.promise).numPages });
    } else if (m.type === "close") {
      const open = docs.get(m.path);
      if (open && --open.users <= 0) {
        docs.delete(m.path);
        const prefix = m.path + "\\0";
        for (const key of [...warmPages.keys()]) {
          if (key.startsWith(prefix)) evictWarm(key);
        }
        open.promise.then((d) => d.destroy()).catch(() => undefined);
      }
    } else if (m.type === "share") {
      // Another use of a PDF already open here (its text, beside its pages): no bytes needed.
      const open = docs.get(m.path);
      if (!open) return reply(id, { ok: true });
      open.users++;
      reply(id, { ok: true, pages: (await open.promise).numPages });
    } else if (m.type === "text") {
      const value = await usePage(m.path, m.page, async (page) => {
        const content = await page.getTextContent();
        const annotations = await page.getAnnotations().catch(() => []);
        return shapePageText(page.getViewport({ scale: 1 }), content, annotations);
      });
      reply(id, { ok: true, value });
    } else if (m.type === "searchText") {
      const value = await usePage(m.path, m.page, async (page) => {
        const content = await page.getTextContent();
        return shapePageText(page.getViewport({ scale: 1 }), content, null);
      });
      reply(id, { ok: true, value });
    } else if (m.type === "ops") {
      const value = await usePage(m.path, m.page, async (page) =>
        keptOperators(await page.getOperatorList(), m.keep),
      );
      reply(id, { ok: true, value });
    } else if (m.type === "dest") {
      reply(id, { ok: true, value: await (await doc(m.path)).getDestination(m.name) });
    } else if (m.type === "pageIndex") {
      reply(id, { ok: true, value: await (await doc(m.path)).getPageIndex(m.ref) });
    } else if (m.type === "size") {
      const v = await usePage(m.path, m.page, (page) => page.getViewport({ scale: 1 }));
      reply(id, { ok: true, width: v.width, height: v.height });
    } else if (m.type === "night") {
      nightKit = m.kit;
    } else if (m.type === "turn") {
      const night = nightImage(m.bitmap);
      m.bitmap.close();
      reply(id, { ok: true, night }, night ? [night] : []);
    } else if (m.type === "render") {
      if (cancelled.delete(id)) return reply(id, { ok: false, cancelled: true });
      const outcome = await usePage(m.path, m.page, async (page) => {
        if (cancelled.delete(id)) return { cancelled: true };
        const viewport = page.getViewport({ scale: m.sourceScale });
        const canvas = new OffscreenCanvas(m.width, m.height);
        // iOS answers null once its canvases hold too much memory.
        const context = canvas.getContext("2d");
        if (!context) {
          canvas.width = canvas.height = 0;
          return { memory: true };
        }
        const task = page.render({
          canvasContext: context,
          viewport,
          ...(m.transform ? { transform: m.transform } : {}),
          ...(m.annotations === false ? { annotationMode: 0 } : {}),
        });
        tasks.set(id, task);
        try {
          await task.promise;
        } finally {
          tasks.delete(id);
        }
        const night = m.night ? nightImage(canvas) : null;
        if (night && m.night === "only") {
          canvas.width = canvas.height = 0;
          return { bitmap: night, dark: true };
        }
        return { bitmap: canvas.transferToImageBitmap(), night };
      }, m.warm !== false);
      if (outcome.cancelled) return reply(id, { ok: false, cancelled: true });
      if (outcome.memory) return reply(id, { ok: false, memory: true, error: "No canvas memory" });
      const { bitmap, night, dark } = outcome;
      reply(id, { ok: true, bitmap, night, dark }, night ? [bitmap, night] : [bitmap]);
    } else if (m.type === "cancel") {
      const task = tasks.get(m.target);
      if (task) task.cancel();
      else if (cancelled.size < 4096) cancelled.add(m.target);
    }
  } catch (error) {
    reply(id, {
      ok: false,
      locked: m.type === "open" && !!error && error.name === "PasswordException",
      cancelled: cancelled.delete(id) || (error && error.name === "RenderingCancelledException"),
      error: String((error && error.message) || error),
    });
  }
});
`;

interface Reply {
  ok: boolean;
  cancelled?: boolean;
  /** Refused a canvas (`PdfCanvasUnavailable`). */
  memory?: boolean;
  /** An open failed for want of a password. */
  locked?: boolean;
  error?: string;
  pages?: number;
  width?: number;
  height?: number;
  bitmap?: ImageBitmap;
  night?: ImageBitmap | null;
  dark?: boolean;
  /** What a text, operator or destination question was answered with. */
  value?: unknown;
}

/** Give back the images of an answer nobody waits for. */
function closeImages(reply: Reply): void {
  reply.bitmap?.close();
  reply.night?.close();
}

interface Pending {
  resolve: (reply: Reply) => void;
  reject: (error: Error) => void;
}

/**
 * Where Obsidian serves its pdf.js from: the URL `loadPdfJs` actually loaded,
 * else its place in the app bundle. Call after `loadPdfJs()` has resolved.
 */
export function pdfJsBase(): string {
  const loaded =
    typeof performance === "undefined" || typeof performance.getEntriesByType !== "function"
      ? undefined
      : performance
          .getEntriesByType("resource")
          .map((entry) => entry.name)
          .find((name) => /\/pdf(\.min)?\.mjs(\?|$)/.test(name));
  if (loaded) return loaded.slice(0, loaded.lastIndexOf("/") + 1);
  return `${window.location.origin}/lib/pdfjs/`;
}

/** The files pdf.js reads beside itself, which every `getDocument` is given. */
export interface PdfAssets {
  cMapUrl: string;
  cMapPacked: true;
  standardFontDataUrl: string;
  wasmUrl: string;
  iccUrl: string;
}

/**
 * Where pdf.js finds its cMaps, standard fonts, JPEG 2000 decoder and colour
 * profile: the folders Obsidian ships next to its pdf.js and gives its own
 * PDF viewer. Without the cMaps a CJK font with no /ToUnicode draws nothing
 * (FineNotes#49). Call after `loadPdfJs()` has resolved.
 */
export function pdfAssets(base = pdfJsBase()): PdfAssets {
  return {
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
  };
}

/** The worker's pdf.js wants a password for the PDF opening as message `open`. */
interface PasswordAsk {
  password: true;
  open: number;
  ask: number;
  reason: number;
}

export class PdfWorker implements TextWorker {
  private readonly pending = new Map<number, Pending>();
  /** Openings under way, by message id, for the worker's password questions. */
  private readonly unlocks = new Map<number, PdfUnlock>();
  private next = 1;
  private dead = false;
  /** The worker has been given the {@link nightKit}. */
  private knowsNight = false;
  /** Active interactive calls (renders, visible page text, sizes): search text waits for them. */
  private highPriority = 0;
  private readonly idleWaiters: Array<() => void> = [];

  private constructor(
    private readonly worker: Worker,
    private readonly url: string,
  ) {
    worker.addEventListener("message", (event: MessageEvent<Reply & { id?: number }>) => {
      const data = event.data as (Reply & { id?: number; [TAG]?: boolean }) | null;
      if (!data || data[TAG] !== true) return;
      const asked = data as unknown as PasswordAsk;
      if (asked.password === true) {
        this.answerPassword(asked.open, asked.ask, asked.reason);
        return;
      }
      if (data.id === undefined) return;
      const waiting = this.pending.get(data.id);
      if (!waiting) {
        closeImages(data);
        return;
      }
      this.pending.delete(data.id);
      waiting.resolve(data);
    });
    worker.addEventListener("error", (event) => {
      this.fail(new Error(event.message || "PDF worker failed"));
    });
  }

  /** Start a worker with Obsidian's pdf.js in it, or `null` if that is not possible here. */
  static async start(timeoutMs = START_TIMEOUT_MS): Promise<PdfWorker | null> {
    if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return null;
    let started: PdfWorker | null = null;
    let timer = 0;
    try {
      await loadPdfJs();
      const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
      started = new PdfWorker(new Worker(url, { type: "module" }), url);
      const base = pdfJsBase();
      const ready = started.call({ type: "init", base, assets: pdfAssets(base) });
      const late = new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error("PDF worker did not start")), timeoutMs);
      });
      const reply = await Promise.race([ready, late]);
      if (!reply.ok) throw new Error(reply.error ?? "PDF worker did not start");
      return started;
    } catch {
      started?.destroy();
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  }

  /** False once the worker has died; then every call rejects. */
  get alive(): boolean {
    return !this.dead;
  }

  /**
   * Open `bytes` (which are transferred) as `path`; resolves to its page
   * count. A locked PDF is unlocked as on this thread (`pdf-password.ts`);
   * one that stays locked rejects with `PdfLocked`.
   */
  async open(path: string, bytes: ArrayBuffer, interactive = true): Promise<number> {
    const id = this.next;
    const unlock = pdfPasswords.unlock(path, interactive);
    this.unlocks.set(id, unlock);
    try {
      const reply = await this.call({ type: "open", path, bytes, interactive }, [bytes]);
      if (reply.ok && reply.pages !== undefined) {
        unlock.opened();
        return reply.pages;
      }
      if (unlock.gaveUp || reply.locked) throw new PdfLocked(path);
      throw new Error(reply.error ?? "PDF did not open");
    } finally {
      unlock.done();
      this.unlocks.delete(id);
    }
  }

  /** The worker's pdf.js asks for the password of the PDF opening as message `open`. */
  private answerPassword(open: number, ask: number, reason: number): void {
    const unlock = this.unlocks.get(open);
    const reply = (password: string | null): void => {
      this.post({ type: "password", ask, password });
    };
    if (!unlock) return reply(null);
    unlock.next(reason).then(reply, () => reply(null));
  }

  /**
   * One more use of `path` if it is open here already (its pages are drawn
   * here), with its page count; `null` if it is not: then `open` it.
   */
  async share(path: string): Promise<number | null> {
    const reply = await this.call({ type: "share", path });
    if (!reply.ok) throw new Error(reply.error ?? "PDF did not open");
    return reply.pages ?? null;
  }

  /** A page's size, text and links (`page` is 0-based), from a PDF opened here. */
  async pageText(path: string, page: number): Promise<WorkerPageText> {
    return (await this.withHighPriority(() =>
      this.ask({ type: "text", path, page }),
    )) as WorkerPageText;
  }

  /**
   * A page's text items only (no annotations, no links), yielding while any
   * render or interactive text read is in flight so moving through pages is
   * never starved by search indexing (`page` is 0-based).
   */
  async searchText(path: string, page: number): Promise<WorkerPageText> {
    await this.waitUntilIdle();
    return (await this.ask({ type: "searchText", path, page })) as WorkerPageText;
  }

  /** A page's operators among `keep`, for finding its pictures (yields to interactive renders). */
  async operators(
    path: string,
    page: number,
    keep: readonly number[],
  ): Promise<{ fnArray: number[]; argsArray: unknown[] }> {
    await this.waitUntilIdle();
    return (await this.ask({ type: "ops", path, page, keep: [...keep] })) as {
      fnArray: number[];
      argsArray: unknown[];
    };
  }

  /** A named destination of the PDF (a link's target). */
  destination(path: string, name: string): Promise<unknown> {
    return this.ask({ type: "dest", path, name });
  }

  /** The 0-based index of the page a destination's reference names. */
  async pageIndex(path: string, ref: unknown): Promise<number> {
    const index = await this.ask({ type: "pageIndex", path, ref });
    if (typeof index !== "number") throw new Error("PDF page reference unresolved");
    return index;
  }

  /** Drop one `open` of `path`; the document closes when none are left. */
  close(path: string): void {
    this.post({ type: "close", path });
  }

  /** A page's size at scale 1, in PDF points (`page` is 0-based). */
  async pageSize(path: string, page: number): Promise<{ width: number; height: number }> {
    const reply = await this.withHighPriority(() => this.call({ type: "size", path, page }));
    if (!reply.ok || reply.width === undefined || reply.height === undefined) {
      throw new Error(reply.error ?? "PDF page size unavailable");
    }
    return { width: reply.width, height: reply.height };
  }

  /**
   * Render `page` (0-based) of `path` as planned. Cancelling rejects with
   * `PdfRenderCancelled`; out of canvas memory, with `PdfCanvasUnavailable`.
   */
  render(path: string, page: number, plan: PdfWorkerPlan): PdfWorkerRender {
    if (plan.night) this.teachNight();
    const id = this.next;
    let cancelled = false;
    const promise = this.withHighPriority(() =>
      this.call({ type: "render", path, page, ...plan }),
    ).then((reply) => {
      const { bitmap, night, dark } = reply;
      if (reply.ok && bitmap && !cancelled)
        return { bitmap, ...(night ? { night } : {}), ...(dark ? { dark: true as const } : {}) };
      closeImages(reply);
      if (cancelled || reply.cancelled) throw new PdfRenderCancelled();
      if (reply.memory) throw new PdfCanvasUnavailable();
      throw new Error(reply.error ?? "PDF render failed");
    });
    return {
      promise,
      cancel: () => {
        if (cancelled) return;
        cancelled = true;
        this.post({ type: "cancel", target: id });
      },
    };
  }

  /** `bitmap` (which is transferred) in its night colours; `null` without WebGL 2 there. */
  async turned(bitmap: ImageBitmap): Promise<ImageBitmap | null> {
    this.teachNight();
    return (await this.call({ type: "turn", bitmap }, [bitmap])).night ?? null;
  }

  private teachNight(): void {
    if (this.knowsNight) return;
    this.knowsNight = true;
    this.post({ type: "night", kit: nightKit() });
  }

  destroy(): void {
    if (this.dead) return;
    this.fail(new Error("PDF worker closed"));
  }

  private async withHighPriority<T>(work: () => Promise<T>): Promise<T> {
    this.highPriority++;
    try {
      return await work();
    } finally {
      this.highPriority--;
      if (this.highPriority === 0) this.wakeIdle();
    }
  }

  private async waitUntilIdle(): Promise<void> {
    while (this.highPriority > 0 && !this.dead) {
      await new Promise<void>((resolve) => this.idleWaiters.push(resolve));
    }
  }

  private wakeIdle(): void {
    for (const resolve of this.idleWaiters.splice(0)) resolve();
  }

  private fail(error: Error): void {
    this.dead = true;
    this.wakeIdle();
    for (const waiting of this.pending.values()) waiting.reject(error);
    this.pending.clear();
    this.worker.terminate();
    URL.revokeObjectURL(this.url);
  }

  private async ask(message: object): Promise<unknown> {
    const reply = await this.call(message);
    if (!reply.ok) throw new Error(reply.error ?? "PDF worker could not answer");
    return reply.value;
  }

  private post(message: object, transfer: Transferable[] = []): number {
    const id = this.next++;
    if (!this.dead) this.worker.postMessage({ [TAG]: true, id, ...message }, transfer);
    return id;
  }

  private call(message: object, transfer: Transferable[] = []): Promise<Reply> {
    if (this.dead) return Promise.reject(new Error("PDF worker closed"));
    return new Promise<Reply>((resolve, reject) => {
      const id = this.post(message, transfer);
      this.pending.set(id, { resolve, reject });
    });
  }
}

let shared: { worker: Promise<PdfWorker | null>; users: number } | null = null;

/**
 * The one PDF worker every notebook shares, started on first use; `null` if
 * it cannot run here (render on the main thread then). Pair with
 * `releasePdfWorker`.
 */
export function acquirePdfWorker(): Promise<PdfWorker | null> {
  shared ??= { worker: PdfWorker.start(), users: 0 };
  shared.users++;
  return shared.worker;
}

/** One user is done with the shared worker; the last one stops it. */
export function releasePdfWorker(): void {
  if (!shared || --shared.users > 0) return;
  const { worker } = shared;
  shared = null;
  void worker.then((started) => started?.destroy());
}
