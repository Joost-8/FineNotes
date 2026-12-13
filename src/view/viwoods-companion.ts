/**
 * Preview ink through FineNotes Viwoods Companion, on Android
 * (`input/fast-ink.ts` says what it is; `input/viwoods-link.ts` speaks to
 * it). This is the part with the DOM, the timers and the network:
 *
 * - it finds the companion when the plugin starts and whenever Obsidian
 *   comes back to the front;
 * - while the notebook in front has the pen in hand, it keeps the
 *   companion told where the pages are on screen, less whatever is
 *   layered over them, in the pen's colour and width;
 * - once a pen stroke ends and FineNotes has painted it, it has the
 *   stroke's preview cleared. A stroke FineNotes did not keep as ink (a
 *   tap on a control, a scribble that erased) is cleared just the same.
 *
 * Without the companion, it costs one refused connection to 127.0.0.1 per
 * look. Nothing about the notes is ever sent: only rectangles and a pen.
 */

import { Platform, type Plugin, requestUrl } from "obsidian";
import {
  type Box,
  PREVIEW_OFF,
  type PreviewState,
  previewRegions,
  previewWidth,
  strokeClearRect,
} from "../input/fast-ink";
import { STATE_REFRESH_MS, ViwoodsLink, type ViwoodsTransport } from "../input/viwoods-link";

/** Where the companion listens: the loopback address only. */
const COMPANION_URL = "http://127.0.0.1:47811";

/** How long a request may take before the companion counts as gone, ms. */
const REQUEST_TIMEOUT_MS = 2000;

/**
 * How long after FineNotes paints a stroke its preview is cleared, ms, on
 * top of two frames: the panel shows FineNotes' ink first, so the two
 * never leave a gap between them.
 */
const CLEAR_AFTER_PAINT_MS = 30;

/** The pen and the pages, for preview ink, as the notebook in front has them. */
export interface PreviewInk {
  /** `#rrggbb`. */
  color: string;
  /** The pen's width, page px. */
  size: number;
  /** CSS px per page px. */
  scale: number;
  /** The pages, client px, given the pane's place: a board's whole pane. */
  pages: Box[];
}

/** The notebook in front, as preview ink sees it. */
export interface PreviewSource {
  /** The drawing surface: what the pages are drawn in. */
  readonly previewPane: HTMLElement | null;
  /** The pen and the pages, with the pane at `pane`; null while the pen draws nothing here. */
  previewInk(pane: Box): PreviewInk | null;
}

export interface ViwoodsCompanionHost {
  /** Whether the setting allows preview ink. */
  enabled(): boolean;
  /** The notebook in front, if it is one. */
  source(): PreviewSource | null;
}

export class ViwoodsCompanion {
  private readonly link = new ViwoodsLink(transport(), () => performance.now());
  /** The document listened to while running; null when stopped. */
  private doc: Document | null = null;
  private timer = 0;
  private frame = 0;
  private observer: MutationObserver | null = null;
  /** The pen stroke under way: its samples' bounds, client px. */
  private stroke: Box | null = null;
  /** The width the preview is drawn at, screen px, for clearing it. */
  private width = 1;

  constructor(private readonly host: ViwoodsCompanionHost) {}

  /**
   * Run for as long as `plugin` is loaded, on Android only: the companion
   * is an Android app, so nowhere else is there one to find.
   */
  install(plugin: Plugin): void {
    if (Platform.isAndroidApp !== true) return;
    this.start();
    plugin.register(() => this.stop());
    const workspace = plugin.app.workspace;
    plugin.registerEvent(workspace.on("active-leaf-change", () => this.refresh()));
    plugin.registerEvent(workspace.on("layout-change", () => this.refresh()));
  }

  /** Start looking for the companion and keeping it told. */
  private start(): void {
    if (this.doc) return;
    const doc = activeDocument;
    this.doc = doc;
    doc.addEventListener("visibilitychange", this.onVisibility);
    doc.addEventListener("pointerdown", this.onPointerDown, { capture: true, passive: true });
    doc.addEventListener("pointermove", this.onPointerMove, { capture: true, passive: true });
    doc.addEventListener("pointerup", this.onPointerUp, { capture: true, passive: true });
    doc.addEventListener("pointercancel", this.onPointerUp, { capture: true, passive: true });
    // A menu, a modal or a popover opening over the page.
    this.observer = new MutationObserver(() => this.refresh());
    this.observer.observe(doc.body, { childList: true });
    this.timer = window.setInterval(() => this.refresh(), STATE_REFRESH_MS);
    if (this.host.enabled()) void this.find();
  }

  /** A setting changed: the switch itself, or the pen, which the preview draws with. */
  settingsChanged(): void {
    if (this.doc && this.host.enabled()) void this.find();
    this.refresh();
  }

  /** Stop, and take any preview off the panel. */
  private stop(): void {
    const doc = this.doc;
    if (!doc) return;
    this.doc = null;
    doc.removeEventListener("visibilitychange", this.onVisibility);
    doc.removeEventListener("pointerdown", this.onPointerDown, { capture: true });
    doc.removeEventListener("pointermove", this.onPointerMove, { capture: true });
    doc.removeEventListener("pointerup", this.onPointerUp, { capture: true });
    doc.removeEventListener("pointercancel", this.onPointerUp, { capture: true });
    this.observer?.disconnect();
    this.observer = null;
    window.clearInterval(this.timer);
    window.cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.link.off();
  }

  /** Look again whether the companion is there (the setting was turned on, a notebook opened). */
  find(): Promise<boolean> {
    if (this.link.present) return Promise.resolve(true);
    return this.link.probe().then((found) => {
      if (found) this.refresh();
      return found;
    });
  }

  /** Tell the companion what is on screen, at the next frame (the page moved, a notebook opened). */
  refresh(): void {
    if (!this.doc || this.frame !== 0 || !this.link.present) return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = 0;
      this.link.update(this.state());
    });
  }

  /** For the diagnostics export. */
  report(): ReturnType<ViwoodsLink["report"]> & { running: boolean } {
    return { running: this.doc !== null, ...this.link.report() };
  }

  /** What the companion should draw now. Read in a frame, when the layout is fresh anyway. */
  private state(): PreviewState {
    if (!this.host.enabled() || this.doc?.visibilityState !== "visible") return PREVIEW_OFF;
    const source = this.host.source();
    const paneEl = source?.previewPane;
    if (!source || !paneEl || !paneEl.isConnected) return PREVIEW_OFF;
    const pane = boxOf(paneEl.getBoundingClientRect());
    const ink = source.previewInk(pane);
    if (!ink) return PREVIEW_OFF;
    const dpr = window.devicePixelRatio || 1;
    const regions = previewRegions(ink.pages, pane, layersOver(paneEl, pane), dpr);
    if (regions.length === 0) return PREVIEW_OFF;
    this.width = previewWidth(ink.size, ink.scale, dpr);
    return { regions, color: ink.color, width: this.width };
  }

  private readonly onVisibility = (): void => {
    if (this.doc?.visibilityState !== "visible") {
      this.link.off();
      return;
    }
    // Back in front: the companion may have been installed, started or stopped meanwhile.
    if (this.host.enabled()) void this.find().then(() => this.refresh());
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType !== "pen" || !this.link.present) return;
    this.stroke = { left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY };
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const s = this.stroke;
    if (!s || e.pointerType !== "pen") return;
    for (const c of e.getCoalescedEvents?.() ?? [e]) {
      s.left = Math.min(s.left, c.clientX);
      s.top = Math.min(s.top, c.clientY);
      s.right = Math.max(s.right, c.clientX);
      s.bottom = Math.max(s.bottom, c.clientY);
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.pointerType !== "pen") {
      // A finger lifted: the page may have moved under it.
      this.refresh();
      return;
    }
    const s = this.stroke;
    this.stroke = null;
    if (!s) return;
    const rect = strokeClearRect(s, this.width, window.devicePixelRatio || 1);
    // FineNotes paints the stroke as the pen lifts; the frame after next has it on screen.
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() =>
        window.setTimeout(() => this.link.clear(rect), CLEAR_AFTER_PAINT_MS),
      ),
    );
  };
}

/** The companion over HTTP on the loopback address, through Obsidian's `requestUrl`. */
function transport(): ViwoodsTransport {
  const ask = (path: string, init: { method?: string; body?: unknown }): Promise<unknown> =>
    withTimeout(
      requestUrl({
        url: COMPANION_URL + path,
        method: init.method ?? "GET",
        // Plain text, not JSON: the companion reads it the same, with no preflight.
        ...(init.body !== undefined
          ? { contentType: "text/plain", body: JSON.stringify(init.body) }
          : {}),
      }).then((r) => r.json as unknown),
    );
  return {
    get: (path) => ask(path, {}),
    post: (path, body) => ask(path, { method: "POST", body }),
  };
}

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("timeout")), REQUEST_TIMEOUT_MS);
    p.then(
      (v) => {
        window.clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        window.clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

function boxOf(r: DOMRect): Box {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

/**
 * What is layered over the pane, client px: anything a pen pressed there
 * would land on instead of the page. The pane's siblings at every level up
 * to the body (a floating toolbar, a sidebar, Obsidian's drawers, a menu
 * or a popover on the body) that show, take the pen, overlap the pane and
 * are on top of it where they overlap.
 */
function layersOver(pane: HTMLElement, paneBox: Box): Box[] {
  const doc = pane.ownerDocument;
  const out: Box[] = [];
  for (let child: HTMLElement = pane; child.parentElement; child = child.parentElement) {
    for (const sibling of Array.from(child.parentElement.children)) {
      if (sibling === child || !sibling.instanceOf(HTMLElement)) continue;
      const r = sibling.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const over = {
        left: Math.max(r.left, paneBox.left),
        top: Math.max(r.top, paneBox.top),
        right: Math.min(r.right, paneBox.right),
        bottom: Math.min(r.bottom, paneBox.bottom),
      };
      if (over.right <= over.left || over.bottom <= over.top) continue;
      const style = getComputedStyle(sibling);
      if (style.visibility === "hidden" || style.pointerEvents === "none") continue;
      // Behind the page (a backdrop) is no cover: what is hit in its middle tells.
      const hit = doc.elementFromPoint((over.left + over.right) / 2, (over.top + over.bottom) / 2);
      if (hit && sibling.contains(hit)) out.push(boxOf(r));
    }
  }
  return out;
}
