/**
 * Animated GIFs playing on the page (discussion #622).
 *
 * The tiles keep a GIF's first frame, as every still render of the page does
 * (thumbnails, exports, the AI's page image). Where one plays, a small canvas
 * of its own lies over the dry layer and under the wet one, and only that
 * canvas is drawn per frame: no tile, no other part of the page.
 *
 * What lies over the picture on the page (ink, pictures, tables) is drawn on
 * that canvas too. It is not traced again for each frame: all of it, the
 * highlighter's multiply and the night's screen included, changes a colour
 * `c` under it to `a * c + b`. Painted once over white (`a + b`) and once
 * over black (`b`), it is laid over any frame with one multiply and one add.
 *
 * Playing never costs the pen: see `canvas/gif-plan.ts`.
 */

import { Notice } from "obsidian";
import { grow, staleRect, unite } from "../canvas/damage";
import { type GifFile, parseGif } from "../canvas/gif-file";
import {
  PLAY_BUDGET,
  PLAY_BUDGET_LOW,
  type PlayCandidate,
  type PlayWish,
  REST_BEFORE_PLAY_MS,
  REST_PER_LOAD,
  areaPixels,
  choosePlaying,
  drawnCost,
  holds,
  meet,
  ownDetail,
  playCost,
  playLoad,
  playedArea,
  playedScale,
  plays,
} from "../canvas/gif-plan";
import { cropOf, cropSourceRect } from "../canvas/image-crop";
import { imageBounds } from "../canvas/image-geometry";
import { extensionOf } from "../canvas/image-raster";
import type { PixelRect } from "../canvas/layer-rect";
import {
  type ImagePainter,
  type InkPass,
  type Renderer,
  drawPlacedImage,
} from "../canvas/renderer";
import { t } from "../i18n/translate";
import type { Bounds, ImageElement, InkDocument, Page } from "../model/document";
import { GifPlayer } from "./gif-player";
import type { GifWorker } from "./gif-worker-client";
import { type HostWindow, onWindowMoved, winOf } from "./host-window";
import type { SelectionAction } from "./selection-bar-model";

/** Where the GIF files come from: `VaultImageCache`. */
export interface GifFiles {
  /** The file's bytes, a copy the caller may give away, or null when it is not there. */
  readGif(path: string, most: number): Promise<ArrayBuffer | null>;
  /** Changes when the file at `path` does. */
  versionOf(path: string): number;
}

/** What the layer asks of the surface it is part of. */
export interface GifHost {
  /** The layers' parent, and the layer the GIFs lie under. */
  stage: HTMLElement;
  above: HTMLElement;
  /** The pen is down or the page is moving. */
  busy: () => boolean;
  /** The page is moving. */
  moving: () => boolean;
  /** Settings › Play GIFs. */
  setting: () => boolean;
  lessMotion: () => boolean;
  eink: () => boolean;
  lowMemory: () => boolean;
  /** Ask for a paint of the page, which calls {@link GifLayer.beforePaint} and `afterPaint`. */
  repaint: () => void;
  /** A picture began or stopped: its button shows the other state. */
  changed: () => void;
}

/** A view that is not looked at gives its memory back after this long, ms. */
const HIDDEN_RELEASE_MS = 10_000;
/** A GIF file larger than this stays still. */
const MAX_FILE_BYTES = 48 * 1024 * 1024;

type Place = ReturnType<Renderer["pagesOnScreen"]>[number];

/** One placed picture that plays. */
interface Entry {
  key: string;
  pageId: string;
  image: ImageElement;
  /** How the picture lay when the canvas was last checked ({@link lookOf}). */
  look: string;
  player: GifPlayer;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** The part of the page the canvas holds, or null when it must be made (again). */
  area: Bounds | null;
  /** The same in px of the page at `scale` device px per page px. */
  px: PixelRect;
  scale: number;
  /** Something lies over the picture there. */
  over: boolean;
  /** The colour of the page it lies on. */
  paper: string;
  /** What lies over it, as a multiply and an add; made when a frame first needs them. */
  tint: CanvasRenderingContext2D | null;
  add: CanvasRenderingContext2D | null;
  /** Page px changed since the canvas, and since `tint` and `add`, were painted. */
  stale?: Bounds;
  staleOver?: Bounds;
  /** A frame was shown while the canvas was out of sight. */
  behind: boolean;
  /** It has taken the place of the still picture, which waits for the page to rest. */
  begun: boolean;
  shown: boolean;
}

interface Known {
  version: number;
  /** Null: not animated, or not to be read. Undefined while it is read. */
  file?: GifFile | null;
  bytes: number;
}

const release = (ctx: CanvasRenderingContext2D | null): void => {
  // WebKit frees a canvas's memory only once it has no size.
  if (ctx) ctx.canvas.width = ctx.canvas.height = 0;
};

const keyOf = (page: Page, image: ImageElement): string => `${page.id}|${image.id}`;

/** All that decides how a picture is drawn: the commands change it in place. */
function lookOf(image: ImageElement): string {
  const { x, y, w, h, rotation, crop, flipX, flipY, opacity } = image;
  return JSON.stringify([x, y, w, h, rotation, crop, flipX, flipY, opacity]);
}

/** The size on the page of all of a picture, what its crop leaves out included. */
function wholeOf(image: ImageElement): { w: number; h: number } {
  const crop = cropOf(image);
  return { w: image.w / crop.w, h: image.h / crop.h };
}

/** Draws pictures of the file `player` plays, on the frame it shows. */
function painterOf(player: GifPlayer): ImagePainter {
  return {
    paintImage: (to, image) => {
      const { width, height } = player.file;
      const from = cropSourceRect(cropOf(image), width, height);
      if (!(from.sw > 0) || !(from.sh > 0)) return;
      to.drawImage(player.canvas, from.sx, from.sy, from.sw, from.sh, 0, 0, image.w, image.h);
    },
  };
}

const isGif = (image: ImageElement): boolean => !image.sticky && extensionOf(image.path) === "gif";

const live = new Set<GifLayer>();

/** Settings › Play GIFs changed: every open notebook follows. */
export function gifSettingChanged(): void {
  for (const layer of live) layer.settingChanged();
}

export class GifLayer {
  private files: GifFiles | null = null;
  private worker: GifWorker | null = null;
  /** The worker could not start: every GIF stays still. */
  private broken = false;
  private readonly known = new Map<string, Known>();
  private readonly players = new Map<string, GifPlayer>();
  private readonly opening = new Set<string>();
  private entries: Entry[] = [];
  private played: ReadonlySet<ImageElement> = new Set();
  private readonly wishes = new Map<string, PlayWish>();
  /** Files whose Play was pressed and not answered yet. */
  private readonly pressed = new Set<string>();
  /** The frame a paused GIF was left on, for when it comes back into view. */
  private readonly left = new Map<string, number>();
  private ink: InkPass = { usePressure: false };
  /** Nothing plays before this moment, ms. */
  private quietAt = 0;
  private timer = 0;
  private hiddenTimer = 0;
  private seen = true;
  /** The layer itself is having tiles painted again: not a change by the pen. */
  private own = false;
  /** Which pictures play is to be decided again once the page rests. */
  private undecided = false;
  /** How much of the screen's detail is drawn, so that all fits in memory. */
  private detail = 1;
  /** How much playing holds the page up ({@link playLoad}), and when it may go on, ms. */
  private load = 0;
  private restUntil = 0;
  /** When the timer was to wake. */
  private wakeAt = 0;
  private win: HostWindow = window;
  private unbind: () => void = () => {};
  private readonly stopMoves: () => void;

  /** `renderer`: whose pages the pictures lie on. */
  constructor(
    private renderer: Renderer | null,
    private readonly host: GifHost,
  ) {
    live.add(this);
    if (renderer) {
      renderer.onStale = (pageId, area) => this.onStale(pageId, area);
      renderer.playingPainter = (image) => {
        const player = this.players.get(image.path);
        return player?.ready && !image.sticky ? painterOf(player) : null;
      };
    }
    this.bindWindow();
    this.stopMoves = onWindowMoved(host.stage, () => {
      this.bindWindow();
      this.onVisibility();
    });
  }

  /** Timers and the news of being seen come from the window the notebook is shown in. */
  private bindWindow(): void {
    this.unbind();
    const { stage } = this.host;
    const win = winOf(stage);
    const doc = stage.ownerDocument;
    const observer = win.IntersectionObserver
      ? new win.IntersectionObserver((records) => {
          this.seen = records[records.length - 1]?.isIntersecting !== false;
          this.onVisibility();
        })
      : null;
    this.win = win;
    this.seen = true;
    doc.addEventListener("visibilitychange", this.onVisibility);
    observer?.observe(stage);
    this.unbind = () => {
      win.clearTimeout(this.timer);
      win.clearTimeout(this.hiddenTimer);
      this.timer = this.hiddenTimer = 0;
      doc.removeEventListener("visibilitychange", this.onVisibility);
      observer?.disconnect();
    };
  }

  setFiles(painter: ImagePainter | null): void {
    this.reset();
    this.known.clear();
    this.files = painter && "readGif" in painter ? (painter as ImagePainter & GifFiles) : null;
  }

  destroy(): void {
    live.delete(this);
    this.reset();
    this.stopMoves();
    this.unbind();
    if (this.renderer) this.renderer.onStale = this.renderer.playingPainter = null;
    this.renderer = null;
    this.files = null;
  }

  /** Stop everything and give the memory back; the tiles show the first frames again. */
  reset(): void {
    this.win.clearTimeout(this.timer);
    this.win.clearTimeout(this.hiddenTimer);
    this.timer = this.hiddenTimer = 0;
    for (const path of [...this.players.keys()]) this.dropPlayer(path);
    this.opening.clear();
    this.worker?.dispose();
    this.worker = null;
    if (!this.renderer || this.played.size === 0) return;
    this.played = new Set();
    this.renderer.setPlayedImages(this.played);
    this.own = true;
    this.renderer.refreshAll();
    this.own = false;
  }

  /** Switched off, the setting also stops what was asked to play before; Play still works after. */
  settingChanged(): void {
    if (!this.host.setting()) {
      for (const [path, wish] of [...this.wishes]) if (wish === "play") this.wishes.delete(path);
    }
    this.undecided = true;
    this.host.repaint();
  }

  // --- The button ------------------------------------------------------------

  /** Whether a picture plays or stands still, or null for one that cannot play here. */
  state(image: ImageElement): "playing" | "still" | null {
    if (this.broken || this.host.eink() || !isGif(image)) return null;
    if (!this.known.get(image.path)?.file) return null;
    const player = this.players.get(image.path);
    if (player) return player.paused || player.ended ? "still" : "playing";
    return "still";
  }

  /** The Play or Pause button of a selection with a GIF in it; none for any other. */
  actions(selected: readonly ImageElement[]): SelectionAction[] {
    const images = selected.filter((image) => this.state(image) !== null);
    if (images.length === 0) return [];
    const playing = images.some((image) => this.state(image) === "playing");
    return [
      {
        id: "play-gif",
        icon: playing ? "pause" : "play",
        label: t(playing ? "surface.selectionBar.pauseGif" : "surface.selectionBar.playGif"),
        group: "crop",
        bar: true,
        menu: "none",
        run: () => this.toggle(images, !playing),
      },
    ];
  }

  /** Play or pause pictures, and with them the others of the same files. */
  private toggle(images: readonly ImageElement[], play: boolean): void {
    for (const path of new Set(images.map((image) => image.path))) {
      this.wishes.set(path, play ? "play" : "pause");
      if (play) this.pressed.add(path);
      else this.pressed.delete(path);
      const player = this.players.get(path);
      if (player && play) player.resume();
      else if (player) player.paused = true;
    }
    // Asked for, it starts now; whether there is room is for `decide`, which says so if not.
    if (play) this.quietAt = 0;
    this.undecided = true;
    this.host.changed();
    this.host.repaint();
  }

  private wants(path: string): boolean {
    const wish = this.wishes.get(path);
    // Paused, it keeps its canvas and the frame it was left on.
    if (wish === "pause") return this.players.has(path) || this.left.has(path);
    return plays(wish, {
      setting: this.host.setting(),
      lessMotion: this.host.lessMotion(),
      eink: this.host.eink(),
    });
  }

  private get budget(): number {
    return this.host.lowMemory() ? PLAY_BUDGET_LOW : PLAY_BUDGET;
  }

  // --- With every paint of the page ------------------------------------------

  /** Before the dry layer is painted: decide what plays, so its tiles are painted to match. */
  beforePaint(doc: InkDocument): void {
    const renderer = this.renderer;
    if (!renderer || !this.files || this.broken) return;
    this.follow(doc);
    const now = performance.now();
    if (this.host.busy()) this.quietAt = now + REST_BEFORE_PLAY_MS;
    const places = renderer.pagesOnScreen(doc.pages.length);
    const some = places.some(({ box }) => doc.pages[box.index].images.some(isGif));
    if (some || this.players.size > 0) {
      if (now >= this.quietAt) this.decide(doc, renderer, places);
      else this.undecided = true;
    }
    for (const entry of this.entries) {
      if (entry.begun || !entry.player.ready) continue;
      // Its first frame costs a paint of all of it: not under the pen.
      if (now >= this.quietAt) entry.begun = true;
      else this.undecided = true;
    }
    this.syncPlayed(doc, renderer);
    this.schedule();
  }

  /** After the dry layer is painted: the canvases follow the page, and what changed on it. */
  afterPaint(doc: InkDocument, ink: InkPass): void {
    const renderer = this.renderer;
    if (!renderer || this.entries.length === 0) return;
    this.ink = ink;
    const places = new Map(
      renderer.pagesOnScreen(doc.pages.length).map((place) => [place.box.id, place]),
    );
    const shown = new Set(
      [...places.values()].flatMap(({ box }) => renderer.shownImages(doc.pages[box.index])),
    );
    for (const entry of this.entries) {
      const place = places.get(entry.pageId);
      const page = place && doc.pages[place.box.index];
      const view = place && this.viewOf(place);
      const need =
        place &&
        page &&
        view &&
        entry.begun &&
        !renderer.isImageHidden(entry.image) &&
        shown.has(entry.image)
          ? meet(imageBounds(entry.image), {
              minX: Math.max(0, view.minX),
              minY: Math.max(0, view.minY),
              maxX: Math.min(place.box.width, view.maxX),
              maxY: Math.min(place.box.height, view.maxY),
            })
          : null;
      // One too large for its canvas goes on as it is while the page moves,
      // its still picture beside it; one the page shows through has none.
      const late =
        need !== null &&
        !(entry.area && holds(entry.area, need)) &&
        !this.played.has(entry.image) &&
        this.host.moving();
      entry.shown = need !== null && !(late && !entry.area);
      entry.canvas.style.display = entry.shown ? "" : "none";
      if (late) this.undecided = true;
      if (!place || !page || !view || !need || !entry.shown) continue;
      if (!late) this.bringUp(renderer, entry, page, place, view, need);
      const f = place.scale / entry.scale;
      const x = (place.x + entry.px.x * f) / place.dpr;
      const y = (place.y + entry.px.y * f) / place.dpr;
      entry.canvas.style.transform = `translate(${x}px, ${y}px) scale(${f})`;
    }
    if (this.undecided) this.schedule();
  }

  /** Draw the playing pictures into `ctx`, a picture of the pane in device px. */
  drawInto(ctx: CanvasRenderingContext2D, doc: InkDocument): void {
    for (const place of this.renderer?.pagesOnScreen(doc.pages.length) ?? []) {
      for (const entry of this.entries) {
        if (entry.pageId !== place.box.id || !entry.shown || !entry.area) continue;
        const f = place.scale / entry.scale;
        const { x, y, w, h } = entry.px;
        ctx.drawImage(entry.canvas, place.x + x * f, place.y + y * f, w * f, h * f);
      }
    }
  }

  /** Keep to the document: a picture may have been moved, turned, cropped or deleted. */
  private follow(doc: InkDocument): void {
    this.entries = this.entries.filter((entry) => {
      const page = doc.pages.find((candidate) => candidate.id === entry.pageId);
      const image = page?.images.find((candidate) => candidate.id === entry.image.id);
      const { path } = entry.image;
      const same = this.known.get(path)?.version === this.files?.versionOf(path);
      if (!image || image.path !== path || !same) {
        this.dropEntry(entry);
        return false;
      }
      const look = lookOf(image);
      if (look !== entry.look) entry.area = null;
      entry.image = image;
      entry.look = look;
      return true;
    });
  }

  /** The part of a page in view, page px. */
  private viewOf(place: Place): Bounds {
    return {
      minX: -place.x / place.scale,
      minY: -place.y / place.scale,
      maxX: (place.view.w - place.x) / place.scale,
      maxY: (place.view.h - place.y) / place.scale,
    };
  }

  private decide(doc: InkDocument, renderer: Renderer, places: readonly Place[]): void {
    this.undecided = false;
    const all: Array<PlayCandidate & { page: Page; image: ImageElement }> = [];
    for (const place of places) {
      const page = doc.pages[place.box.index];
      const view = this.viewOf(place);
      for (const image of renderer.shownImages(page)) {
        if (!isGif(image)) continue;
        const bounds = imageBounds(image);
        const area = meet(bounds, view) && playedArea(bounds, place.box, view);
        if (!area) continue;
        const known = this.read(image.path);
        if (!known?.file || !this.wants(image.path)) continue;
        const key = keyOf(page, image);
        const over = renderer.hasOver(page, image, area);
        const scale = playedScale(place.scale, known.file, wholeOf(image), over);
        all.push({
          key,
          path: image.path,
          page,
          image,
          cost: playCost(known.file, known.bytes),
          drawn: drawnCost(areaPixels(area, scale), over),
          asked: this.wishes.get(image.path) === "play",
          playing: this.entries.some((entry) => entry.key === key),
        });
      }
    }
    const { keys: chosen, detail } = choosePlaying(all, this.budget);
    this.detail = detail;
    this.answer(all, chosen);
    this.entries = this.entries.filter((entry) => {
      if (chosen.has(entry.key)) return true;
      this.dropEntry(entry);
      return false;
    });
    const paths = new Set<string>();
    for (const { key, page, image } of all) {
      if (!chosen.has(key)) continue;
      paths.add(image.path);
      if (this.entries.some((entry) => entry.key === key)) continue;
      const player = this.players.get(image.path);
      if (player) this.addEntry(key, page.id, image, player);
      else void this.openPlayer(image.path);
    }
    for (const path of [...this.players.keys()]) if (!paths.has(path)) this.dropPlayer(path);
    this.order(all.map((candidate) => candidate.key));
  }

  /** Say so when a GIF whose Play was just pressed does not fit, no copy of it. */
  private answer(all: readonly PlayCandidate[], chosen: ReadonlySet<string>): void {
    let refused = false;
    for (const path of new Set(all.map((candidate) => candidate.path))) {
      if (!this.pressed.delete(path)) continue;
      if (all.some((candidate) => candidate.path === path && chosen.has(candidate.key))) continue;
      this.wishes.delete(path);
      refused = true;
    }
    if (refused) new Notice(t("surface.notice.gifTooLarge"));
  }

  /** The canvases in the order of the pictures, which overlap as they do on the page. */
  private order(keys: readonly string[]): void {
    const wanted = [...this.entries].sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key));
    if (wanted.every((entry, i) => entry === this.entries[i])) return;
    this.entries = wanted;
    for (const entry of wanted) this.host.above.before(entry.canvas);
  }

  /** Tell the tiles which pictures to leave out: those the page shows through. */
  private syncPlayed(doc: InkDocument, renderer: Renderer): void {
    const next = new Set<ImageElement>();
    for (const { image, player, begun } of this.entries) {
      if (begun && (!player.opaque || image.opacity !== undefined)) next.add(image);
    }
    const before = this.played;
    if (next.size === before.size && [...next].every((image) => before.has(image))) return;
    this.played = next;
    renderer.setPlayedImages(next);
    this.own = true;
    doc.pages.forEach((page, index) => {
      for (const image of page.images) {
        if (next.has(image) !== before.has(image))
          renderer.invalidateRegion(index, imageBounds(image));
      }
    });
    this.own = false;
  }

  private onStale(pageId: string | null, area: Bounds | null): void {
    if (!this.own) this.quietAt = performance.now() + REST_BEFORE_PLAY_MS;
    for (const entry of this.entries) {
      if (pageId !== null && entry.pageId !== pageId) continue;
      if (!area) entry.area = null;
      else {
        entry.stale = unite(entry.stale, area);
        entry.staleOver = unite(entry.staleOver, area);
      }
    }
  }

  // --- Files and players -----------------------------------------------------

  /** What is known of the file at `path`; asked for when it is not. */
  private read(path: string): Known | undefined {
    const files = this.files;
    if (!files || this.host.eink()) return undefined;
    const version = files.versionOf(path);
    const had = this.known.get(path);
    if (had?.version === version) return had;
    this.dropPlayer(path);
    this.left.delete(path);
    const known: Known = { version, bytes: 0 };
    this.known.set(path, known);
    void files
      .readGif(path, MAX_FILE_BYTES)
      .catch(() => null)
      .then((bytes) => {
        const file = bytes && parseGif(new Uint8Array(bytes));
        known.file = file && file.frames.length > 1 ? file : null;
        known.bytes = bytes?.byteLength ?? 0;
        if (!known.file || this.files !== files) return;
        this.undecided = true;
        this.host.changed();
        this.host.repaint();
      });
    return known;
  }

  private async openPlayer(path: string): Promise<void> {
    const { files } = this;
    const known = this.known.get(path);
    if (!files || !known?.file || this.opening.has(path)) return;
    this.opening.add(path);
    const [bytes, client] = await Promise.all([
      files.readGif(path, MAX_FILE_BYTES).catch(() => null),
      import("./gif-worker-client").catch(() => null),
    ]);
    // Reset, or the file replaced, meanwhile.
    if (!this.opening.delete(path) || this.files !== files || this.known.get(path) !== known)
      return;
    if (!bytes) return;
    try {
      if (client) this.worker ??= new client.GifWorker(() => this.fail());
    } catch {
      // Told below.
    }
    if (!this.worker) {
      this.fail();
      return;
    }
    const player = new GifPlayer(
      this.worker,
      known.file,
      bytes,
      this.left.get(path) ?? 0,
      (first) => {
        if (first) {
          this.host.changed();
          this.host.repaint();
        } else this.schedule();
      },
      () => {
        known.file = null;
        this.dropPlayer(path);
        this.host.changed();
        this.host.repaint();
      },
    );
    player.paused = this.wishes.get(path) === "pause";
    this.players.set(path, player);
    this.undecided = true;
    this.host.repaint();
  }

  /** No worker here: the pictures stay as the tiles have them. */
  private fail(): void {
    this.broken = true;
    this.reset();
    this.host.changed();
    this.host.repaint();
  }

  /** Stop a file playing, and with it every picture of it. */
  private dropPlayer(path: string): void {
    const player = this.players.get(path);
    if (!player) return;
    if (player.paused) this.left.set(path, player.index);
    else this.left.delete(path);
    this.entries = this.entries.filter((entry) => {
      if (entry.player !== player) return true;
      this.dropEntry(entry);
      return false;
    });
    player.dispose();
    this.players.delete(path);
  }

  private addEntry(key: string, pageId: string, image: ImageElement, player: GifPlayer): void {
    const canvas = createEl("canvas", { cls: "goodobsidian-canvas goodobsidian-canvas-gif" });
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    this.host.above.before(canvas);
    this.entries.push({
      key,
      pageId,
      image,
      look: lookOf(image),
      player,
      canvas,
      ctx,
      area: null,
      px: { x: 0, y: 0, w: 1, h: 1 },
      scale: 1,
      over: false,
      paper: "",
      tint: null,
      add: null,
      behind: false,
      begun: false,
      shown: false,
    });
  }

  private dropEntry(entry: Entry): void {
    entry.canvas.remove();
    release(entry.ctx);
    this.dropOver(entry);
  }

  private dropOver(entry: Entry): void {
    release(entry.tint);
    release(entry.add);
    entry.tint = entry.add = null;
  }

  // --- Frames ----------------------------------------------------------------

  private readonly onVisibility = (): void => {
    this.win.clearTimeout(this.hiddenTimer);
    this.hiddenTimer = 0;
    if (this.visible) {
      if (!this.files) return;
      this.undecided = true;
      this.host.repaint();
    } else if (this.players.size > 0) {
      this.hiddenTimer = this.win.setTimeout(() => this.reset(), HIDDEN_RELEASE_MS);
    }
  };

  private get visible(): boolean {
    return this.seen && !this.host.stage.ownerDocument.hidden;
  }

  /** Wake for the next frame due, or once the page has rested. */
  private schedule(): void {
    this.win.clearTimeout(this.timer);
    this.timer = 0;
    if (!this.visible) return;
    let due = this.undecided ? this.quietAt : Infinity;
    const from = Math.max(this.quietAt, this.restUntil);
    for (const { player } of this.entries) {
      if (player.ready && player.waiting) due = Math.min(due, Math.max(player.due, from));
    }
    if (due === Infinity) return;
    const now = performance.now();
    this.wakeAt = Math.max(now, due);
    this.timer = this.win.setTimeout(this.tick, this.wakeAt - now);
  }

  private readonly tick = (): void => {
    this.timer = 0;
    if (!this.visible || !this.renderer) return;
    const now = performance.now();
    if (this.host.busy()) this.quietAt = now + REST_BEFORE_PLAY_MS;
    if (now >= this.quietAt) {
      if (this.undecided) {
        // The paint asked for decides, and schedules what follows.
        this.host.repaint();
        return;
      }
      let ended = false;
      let drawn = false;
      for (const player of new Set(this.entries.map((entry) => entry.player))) {
        // A timer may come a hair early.
        if (!player.ready || !player.waiting || player.due > now + 2) continue;
        if (player.show(now)) {
          this.drawFrame(player);
          drawn = true;
        } else ended ||= player.ended;
      }
      if (drawn) {
        const end = performance.now();
        this.load = playLoad(this.load, end - now, now - this.wakeAt);
        this.restUntil = end + this.load * REST_PER_LOAD;
      }
      if (ended) this.host.changed();
    }
    this.schedule();
  };

  /** The frame `player` now shows, on each of its canvases. */
  private drawFrame(player: GifPlayer): void {
    for (const entry of this.entries) {
      if (entry.player !== player) continue;
      if (entry.shown && entry.area) this.compose(entry, null, true);
      else entry.behind = true;
    }
  }

  /** Make the canvas of `entry` hold what is in view, at the zoom it is seen at, as the page is now. */
  private bringUp(
    renderer: Renderer,
    entry: Entry,
    page: Page,
    place: Place,
    view: Bounds,
    need: Bounds,
  ): void {
    const { image, player } = entry;
    entry.paper = renderer.paperOf(page);
    const scaleOf = (part: Bounds): number => {
      const scale = playedScale(place.scale, player.file, wholeOf(image), entry.over);
      const own = ownDetail(drawnCost(areaPixels(part, scale), entry.over), this.budget);
      return scale * Math.min(this.detail, own);
    };
    let area = entry.area && holds(entry.area, need) ? entry.area : null;
    if (area && entry.stale) entry.over = renderer.hasOver(page, image, area);
    let scale = area ? scaleOf(area) : 0;
    // Mid-zoom the canvas is stretched, as the tiles are.
    if (!area || (entry.scale !== scale && !renderer.isTransient)) {
      // At another zoom another part is in view: the old one could be far too large.
      area = playedArea(imageBounds(image), place.box, view);
      if (!area) return;
      entry.over = renderer.hasOver(page, image, area);
      scale = scaleOf(area);
      entry.area = area;
      entry.scale = scale;
      entry.px = areaPixels(area, scale);
      entry.canvas.width = entry.px.w;
      entry.canvas.height = entry.px.h;
      entry.canvas.style.width = `${entry.px.w / place.dpr}px`;
      entry.canvas.style.height = `${entry.px.h / place.dpr}px`;
      entry.stale = entry.staleOver = undefined;
      entry.behind = false;
      this.dropOver(entry);
      this.compose(entry, null, false);
    } else if (entry.behind) {
      entry.behind = false;
      entry.stale = undefined;
      this.compose(entry, null, false);
    } else if (entry.stale) {
      const rect = this.rectOf(entry, entry.stale);
      entry.stale = undefined;
      if (rect) this.compose(entry, rect, false);
    }
  }

  private rectOf(entry: Entry, area: Bounds): PixelRect | null {
    const { px, scale } = entry;
    return staleRect(grow(area, 1 / scale), scale, px.x, px.y, px.w, px.h);
  }

  /**
   * Draw the frame and what lies over it, all of the canvas or only `rect`.
   * `frame`: another frame of the same page, so what lies over it is laid on
   * as a whole; otherwise that changed, and is painted once, as it is.
   */
  private compose(entry: Entry, rect: PixelRect | null, frame: boolean): void {
    const { ctx, px, scale, image, player } = entry;
    const at = rect ?? { x: 0, y: 0, w: px.w, h: px.h };
    const painter = painterOf(player);
    const draw = (element: ImageElement): void => {
      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, -px.x, -px.y);
      drawPlacedImage(ctx, element, painter, scale);
      ctx.restore();
    };
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(at.x, at.y, at.w, at.h);
    ctx.clip();
    ctx.clearRect(at.x, at.y, at.w, at.h);
    ctx.imageSmoothingQuality = "medium";
    if (!entry.over) {
      draw(image);
      ctx.restore();
      return;
    }
    const solid = { ...image };
    delete solid.opacity;
    draw(solid);
    // Under its soft edges is the page: blended over nothing, they would turn white.
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = entry.paper;
    ctx.fillRect(at.x, at.y, at.w, at.h);
    ctx.globalCompositeOperation = "source-over";
    if (frame && this.makeOver(entry) && entry.tint && entry.add) {
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(entry.tint.canvas, 0, 0);
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(entry.add.canvas, 0, 0);
    } else {
      this.paintOver(entry, ctx, at);
    }
    // Only where the picture is: the rest of the page is the tiles'.
    ctx.globalCompositeOperation = "destination-in";
    draw(image);
    ctx.restore();
  }

  private paintOver(entry: Entry, ctx: CanvasRenderingContext2D, at: PixelRect): void {
    const { px, scale, image } = entry;
    const region = {
      minX: (px.x + at.x) / scale,
      minY: (px.y + at.y) / scale,
      maxX: (px.x + at.x + at.w) / scale,
      maxY: (px.y + at.y + at.h) / scale,
    };
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, -px.x, -px.y);
    this.renderer?.paintOver(ctx, entry.pageId, image, scale, region, at, this.ink);
    ctx.restore();
  }

  /** Bring `tint` and `add` up to date. False where there is no canvas to be had. */
  private makeOver(entry: Entry): boolean {
    const { px } = entry;
    let at: PixelRect | null = { x: 0, y: 0, w: px.w, h: px.h };
    if (entry.tint && entry.add) {
      at = entry.staleOver ? this.rectOf(entry, entry.staleOver) : null;
    } else {
      const make = (): CanvasRenderingContext2D | null => {
        const canvas = createEl("canvas");
        canvas.width = px.w;
        canvas.height = px.h;
        return canvas.getContext("2d");
      };
      entry.tint = make();
      entry.add = make();
    }
    entry.staleOver = undefined;
    const { tint, add } = entry;
    if (!tint || !add) return false;
    if (!at) return true;
    for (const [ctx, ground] of [
      [add, "#000000"],
      [tint, "#ffffff"],
    ] as const) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(at.x, at.y, at.w, at.h);
      ctx.clip();
      ctx.fillStyle = ground;
      ctx.fillRect(at.x, at.y, at.w, at.h);
      this.paintOver(entry, ctx, at);
      if (ctx === tint) {
        // (a + b) - b
        ctx.globalCompositeOperation = "difference";
        ctx.drawImage(add.canvas, 0, 0);
      }
      ctx.restore();
    }
    return true;
  }
}
