/**
 * Links to a spot on a page (discussion #571):
 * `[[Biology.notebook#page=2&at=409,316,180,174&id=qbyjgzcy.14|Mitochondria]]`.
 * `at` is the place in page px, x, y, width, height; `id` is one of the
 * elements there. The link carries all of it, so copying one changes nothing
 * in the notebook. Following it looks for the element first, wherever it is
 * now, then for the place on the page.
 *
 * PURE: no DOM, no Obsidian.
 */

import { drawnBounds } from "./board";
import type { Bounds, Page } from "./document";
import { displayText } from "./text-links";

/** What may follow the page in a link's subpath: `&at=…`, `&id=…`. For the readers of page links. */
export const SPOT_TAIL = "(?:&(?:at|id)=[^&#|]*)*";

export interface SpotRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpotLink {
  /** 1-based, as links count. */
  page: number;
  at: SpotRect | null;
  id: string | null;
}

/** The lists of a page a link's `id` may be in. */
const LISTS = ["strokes", "images", "textBoxes", "tables", "graphs", "equations"] as const;

/** What a link is copied from: a lasso's selection, or no elements for PDF text. */
export type SpotElements = Partial<Pick<Page, (typeof LISTS)[number]>>;

const SPOT_RE = new RegExp(`^#?\\s*(?:page\\s*=?\\s*|p)(\\d+)\\s*(${SPOT_TAIL})\\s*$`, "i");
/** An id a link can hold as it is; any other is left out. */
const ID_RE = /^[\w.-]+$/;

/** The subpath of a link to `bounds` (page px) on page `page` (1-based), and the element `id` there. */
export function spotSubpath(page: number, bounds: Bounds, id: string | null): string {
  const x = Math.max(0, Math.floor(bounds.minX));
  const y = Math.max(0, Math.floor(bounds.minY));
  const w = Math.max(1, Math.ceil(bounds.maxX) - x);
  const h = Math.max(1, Math.ceil(bounds.maxY) - y);
  const at = [x, y, w, h].every(Number.isFinite) ? `&at=${[x, y, w, h].join(",")}` : "";
  return `#page=${page}${at}${id !== null && ID_RE.test(id) ? `&id=${id}` : ""}`;
}

/** The spot a link's subpath names, or `null` for any other subpath, a plain `#page=3` included. */
export function parseSpot(subpath: string): SpotLink | null {
  let text = subpath.trim();
  try {
    text = decodeURIComponent(text);
  } catch {
    // Not an escape after all: the text as written.
  }
  const match = SPOT_RE.exec(text);
  if (!match || match[2] === "") return null;
  const values = new Map<string, string>();
  for (const part of match[2].slice(1).split("&")) {
    const eq = part.indexOf("=");
    values.set(part.slice(0, eq).toLowerCase(), part.slice(eq + 1).trim());
  }
  const numbers = (values.get("at") ?? "").split(",").map((n) => (n.trim() ? Number(n) : NaN));
  const [x, y, w, h] = numbers;
  const good = numbers.length === 4 && numbers.every(Number.isFinite) && w > 0 && h > 0;
  const id = values.get("id") ?? "";
  return {
    page: Number(match[1]),
    at: good ? { x, y, w, h } : null,
    id: ID_RE.test(id) ? id : null,
  };
}

/** One element's bounds, page px: its page with nothing else on it, measured. */
function boundsOf(page: Page, own: SpotElements): Bounds | null {
  const bare = { id: page.id, kind: page.kind, geometry: page.geometry, backdrop: page.backdrop };
  return drawnBounds({ ...bare, strokes: [], images: [], textBoxes: [], ...own });
}

/** Every element of `lists` alone, with its id. */
function* each(lists: SpotElements): Generator<{ id: string; own: SpotElements }> {
  for (const key of LISTS) {
    for (const element of lists[key] ?? []) yield { id: element.id, own: { [key]: [element] } };
  }
}

/**
 * The element a link to a selection follows: the one nearest the top left
 * of its `bounds`, so that a link finds the whole spot again from where that
 * element is. `null` when none has an id a link can hold.
 */
export function anchorOf(page: Page, lists: SpotElements, bounds: Bounds): string | null {
  let best: string | null = null;
  let bestAway = Infinity;
  for (const { id, own } of each(lists)) {
    const b = ID_RE.test(id) ? boundsOf(page, own) : null;
    if (!b) continue;
    const away = Math.abs(b.minX - bounds.minX) + Math.abs(b.minY - bounds.minY);
    if (away < bestAway) {
      best = id;
      bestAway = away;
    }
  }
  return best;
}

/** How far outside its spot an element may reach and still count as in place: rounding, a wide pen. */
const IN_PLACE_PX = 4;

/** The spot now that its element is at `b`: `at` itself while the element is in it, else moved along. */
function rectNow(at: SpotRect | null, b: Bounds): SpotRect {
  const own = { x: b.minX, y: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY };
  if (!at) return own;
  const inPlace =
    b.minX >= at.x - IN_PLACE_PX &&
    b.minY >= at.y - IN_PLACE_PX &&
    b.maxX <= at.x + at.w + IN_PLACE_PX &&
    b.maxY <= at.y + at.h + IN_PLACE_PX;
  return inPlace ? at : { ...own, w: Math.max(own.w, at.w), h: Math.max(own.h, at.h) };
}

/**
 * Where a link's spot is now: the page's index and the place on it (`null`:
 * the page alone), or `index: null` when the element and the page are gone.
 */
export interface FoundSpot {
  index: number | null;
  rect: SpotRect | null;
}

/**
 * Where the spot a subpath names is in the notebook now, or `null` when the
 * subpath names none: the element by its id, on its page first and then on
 * any other; else the place on the page; else nowhere.
 */
export function findSpot(pages: readonly Page[], subpath: string): FoundSpot | null {
  const spot = parseSpot(subpath);
  if (!spot) return null;
  const named = pages[spot.page - 1] as Page | undefined;
  for (const page of spot.id === null ? [] : named ? [named, ...pages] : pages) {
    for (const { id, own } of each(page)) {
      if (id !== spot.id) continue;
      const bounds = boundsOf(page, own);
      if (bounds) return { index: pages.indexOf(page), rect: rectNow(spot.at, bounds) };
    }
  }
  return named ? { index: spot.page - 1, rect: spot.at } : { index: null, rect: null };
}

/** `findSpot` for a link written in the open notebook; `null` for one elsewhere, or to no spot. */
export function spotInThisNotebook(
  target: string,
  pages: readonly Page[],
  isThisNotebook: (path: string) => boolean,
): FoundSpot | null {
  const hash = target.indexOf("#");
  if (hash < 0 || !isThisNotebook(target.slice(0, hash).trim())) return null;
  return findSpot(pages, target.slice(hash));
}

/** The longest a link's words get before they are cut at a word. */
const MAX_WORDS = 60;

/** `text` as a link's words: one line, without what would end a link, cut at a word; "" for none. */
export function spotWords(text: string): string {
  const line = displayText(text)
    .replace(/[[\]|\\`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length <= MAX_WORDS) return line;
  const cut = line.slice(0, MAX_WORDS);
  const space = line[MAX_WORDS] === " " ? MAX_WORDS : cut.lastIndexOf(" ");
  // A long word, or writing without spaces: cut between characters, never inside one.
  const kept = space > MAX_WORDS / 2 ? cut.slice(0, space) : [...cut].slice(0, -1).join("");
  return `${kept.replace(/[\s,;:.]+$/, "")}…`;
}

/**
 * Where to scroll so that the middle of `rect` on the page laid out at `box`
 * is the pane's middle. Along an axis the whole page fits in, `rest` stays;
 * a row of pages (`row`) stays on its page.
 */
export function spotScroll(
  box: { x: number; y: number; width: number; height: number },
  rect: SpotRect,
  view: { scale: number; w: number; h: number; row: boolean },
  rest: { x: number; y: number },
): { x: number; y: number } {
  const { scale } = view;
  const along = (from: number, size: number, middle: number, pane: number): number =>
    Math.min(
      Math.max((from + middle) * scale - pane / 2, from * scale),
      (from + size) * scale - pane,
    );
  const x = rect.x + rect.w / 2;
  const y = rect.y + rect.h / 2;
  return {
    x: box.width * scale > view.w ? along(box.x, box.width, x, view.w) : rest.x,
    y: !view.row
      ? (box.y + y) * scale - view.h / 2
      : box.height * scale > view.h
        ? along(box.y, box.height, y, view.h)
        : rest.y,
  };
}
