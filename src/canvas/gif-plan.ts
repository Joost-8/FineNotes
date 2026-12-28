/**
 * Which animated pictures play, how large each is drawn, and when a frame may
 * be shown. PURE: `view/gif-layer.ts` carries the decisions out.
 *
 * Playing must never cost the pen anything, so a picture holds its frame
 * while the pen is down or the page moves, and for a moment after. And an
 * iPad's web view is ended, not slowed, when memory runs out, so what plays
 * has a budget; a picture that does not fit it stays still.
 */

import type { Bounds } from "../model/document";
import type { PixelRect } from "./layer-rect";

/** Frames wait this long after the pen lifts or the page stops, ms: a word is written in one go. */
export const REST_BEFORE_PLAY_MS = 800;

/** Memory all playing pictures of one notebook view may take together. */
export const PLAY_BUDGET = 96 * 1024 * 1024;
export const PLAY_BUDGET_LOW = 40 * 1024 * 1024;

/** What the reader wants of a picture: said by its Play or Pause button, else nothing. */
export type PlayWish = "play" | "pause" | undefined;

/**
 * Whether a picture plays: as its button said, else as the setting has it
 * unless the system asks for less motion. Never on an e-ink screen, where
 * every frame is a slow redraw that leaves a ghost.
 */
export function plays(
  wish: PlayWish,
  by: { setting: boolean; lessMotion: boolean; eink: boolean },
): boolean {
  if (by.eink) return false;
  if (wish) return wish === "play";
  return by.setting && !by.lessMotion;
}

/** `a` and `b` where both are, or null. */
export function meet(a: Bounds, b: Bounds): Bounds | null {
  const out = {
    minX: Math.max(a.minX, b.minX),
    minY: Math.max(a.minY, b.minY),
    maxX: Math.min(a.maxX, b.maxX),
    maxY: Math.min(a.maxY, b.maxY),
  };
  return out.maxX > out.minX && out.maxY > out.minY ? out : null;
}

/** Whether `outer` holds all of `inner`, to a thousandth of a px. */
export function holds(outer: Bounds, inner: Bounds): boolean {
  const e = 1e-3;
  return (
    outer.minX <= inner.minX + e &&
    outer.minY <= inner.minY + e &&
    outer.maxX >= inner.maxX - e &&
    outer.maxY >= inner.maxY - e
  );
}

/** Drawn this much of the view past its edges, so a short scroll finds it there. */
const VIEW_MARGIN = 0.25;

/**
 * The part of a picture worth a canvas (page px): all of it on its page when
 * that is no more than a view holds, so moving the page never makes it again;
 * of a larger one what is in view or just outside it.
 */
export function playedArea(
  picture: Bounds,
  page: { width: number; height: number },
  view: Bounds,
): Bounds | null {
  const x = (view.maxX - view.minX) * VIEW_MARGIN;
  const y = (view.maxY - view.minY) * VIEW_MARGIN;
  const near = {
    minX: view.minX - x,
    minY: view.minY - y,
    maxX: view.maxX + x,
    maxY: view.maxY + y,
  };
  const onPage = meet(picture, { minX: 0, minY: 0, maxX: page.width, maxY: page.height });
  if (!onPage) return null;
  const size = (b: Bounds): number => (b.maxX - b.minX) * (b.maxY - b.minY);
  return meet(onPage, near) && size(onPage) <= size(view) ? onPage : meet(onPage, near);
}

/** The whole px of the page drawn at `scale` that `area` touches. */
export function areaPixels(area: Bounds, scale: number): PixelRect {
  // A hair over a whole px is that px, not the next one.
  const x = Math.floor(area.minX * scale + 1e-6);
  const y = Math.floor(area.minY * scale + 1e-6);
  return {
    x,
    y,
    w: Math.max(1, Math.ceil(area.maxX * scale - 1e-6) - x),
    h: Math.max(1, Math.ceil(area.maxY * scale - 1e-6) - y),
  };
}

/**
 * How large to draw a picture, device px per page px: as the page is when
 * ink lies over it, since that must stay sharp; else no larger than its own
 * pixels, which is all there is to see.
 */
export function playedScale(
  scale: number,
  natural: { width: number; height: number },
  whole: { w: number; h: number },
  over: boolean,
): number {
  if (over) return scale;
  const own = Math.max(natural.width / (whole.w || 1), natural.height / (whole.h || 1));
  return Number.isFinite(own) && own > 0 ? Math.min(scale, own) : scale;
}

/**
 * Bytes a playing picture takes at any zoom: at its own size the frame, the
 * one kept to put back, two on their way from the worker and the canvas they
 * land on; and the file.
 */
export function playCost(natural: { width: number; height: number }, fileBytes: number): number {
  return natural.width * natural.height * 4 * 5 + fileBytes;
}

/** Bytes for it as drawn: its canvas, and two that hold what lies over it, if anything does. */
export function drawnCost(drawn: { w: number; h: number }, over: boolean): number {
  return drawn.w * drawn.h * 4 * (over ? 3 : 1);
}

/**
 * The detail one picture alone may take, whatever {@link choosePlaying} gave
 * all: that is decided at rest, and a zoom is drawn at its end before that.
 */
export function ownDetail(drawn: number, budget: number): number {
  return drawn > 0 ? Math.min(1, Math.sqrt((budget * 0.75) / drawn)) : 1;
}

export interface PlayCandidate {
  key: string;
  /** The file it plays: its copies share the frames, so {@link playCost} counts once. */
  path: string;
  cost: number;
  /** {@link drawnCost} at full detail. */
  drawn: number;
  /** Its Play button was pressed: it goes before those that play by themselves. */
  asked: boolean;
  /** It is playing already: it is not stopped for one that came into view later. */
  playing: boolean;
}

/** Drawn coarser than this, a picture had better stand still. */
const MIN_DETAIL = 0.5;

/**
 * The pictures that play within `budget`, the most wanted first, and how much
 * of the screen's detail they are drawn with: zoomed far in they are drawn a
 * little coarser sooner than stopped. In steps, so a short scroll keeps it.
 */
export function choosePlaying(
  all: readonly PlayCandidate[],
  budget: number,
): { keys: Set<string>; detail: number } {
  const rank = (c: PlayCandidate): number => (c.asked ? 2 : 0) + (c.playing ? 1 : 0);
  const keys = new Set<string>();
  const paths = new Set<string>();
  let fixed = 0;
  let drawn = 0;
  for (const c of [...all].sort((a, b) => rank(b) - rank(a))) {
    const cost = paths.has(c.path) ? 0 : c.cost;
    if (fixed + cost + (drawn + c.drawn) * MIN_DETAIL * MIN_DETAIL > budget) continue;
    fixed += cost;
    paths.add(c.path);
    drawn += c.drawn;
    keys.add(c.key);
  }
  const fit = drawn > 0 ? Math.sqrt((budget - fixed) / drawn) : 1;
  return { keys, detail: fit >= 1 ? 1 : Math.max(MIN_DETAIL, Math.floor(fit * 8) / 8) };
}

/** A timer this late, ms, says nothing: an iPad fires them up to about 25 ms late when idle. */
const LATE_ANYWAY_MS = 25;
/** One long hiccup, of ours or not, does not stop the pictures for seconds. */
const MOST_LOAD_MS = 100;

/**
 * How much the last frames held the page up, ms: the script's own time, and
 * how late the timer came, which is when the browser was still painting the
 * frame before. Falls off slowly. The next frame waits {@link REST_PER_LOAD}
 * times as long, so playing never takes more than a quarter of the time.
 */
export function playLoad(before: number, scriptMs: number, lateMs: number): number {
  const now = scriptMs + Math.max(0, lateMs - LATE_ANYWAY_MS);
  return Math.max(before * 0.9, Math.min(now, MOST_LOAD_MS));
}
export const REST_PER_LOAD = 3;
