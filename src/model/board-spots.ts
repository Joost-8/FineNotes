/**
 * Bookmarks on a board that remember their spot (FineNotes#440). A page of a
 * notebook fits on screen, so a bookmark on it is a flag (`Page.bookmarked`).
 * A board is one endless page: a flag can only take you to its start. On a
 * board, Bookmark keeps the view instead, the page point in the middle of it
 * and its zoom, and a board can hold several. They are listed under their
 * board in the page sidebar, with the same ribbon; a tap goes back there.
 *
 * On disk (`serialize.ts`):
 * - `spots` is a list of elements on the page, so the per-device layout joins
 *   two devices' spots by id and never drops one for being absent
 *   (`device-pages-union.ts`).
 * - `bookmarked: true` stays the board's start, as before. A board with spots
 *   and no start bookmark is still written `bookmarked: true`, beside
 *   `spotsOnly: true`: a FineNotes from before spots shows such a board
 *   bookmarked, and this reader knows the start was never bookmarked.
 * - An older FineNotes that saves the notebook would drop the spots, so its
 *   files name the `spots` feature (`format-features.ts`) and older builds
 *   hold it read-only. That holds for the per-device layout too: an older
 *   build on the device that bookmarked a spot would rewrite that device's
 *   page file without it, and the join takes a file's absence as its device's
 *   word.
 *
 * Pure: no DOM, no Obsidian.
 */

import { type Command } from "./commands";
import { type BoardSpotMark, type InkDocument, type Page, type PageGeometry } from "./document";
import { mintedId } from "./dot-ids";
import { WRITING_SCALE } from "./units";
import { t } from "../i18n/translate";

/** Whether a page carries any bookmark: its own flag, or a spot on a board. */
export function hasBookmark(page: Pick<Page, "bookmarked" | "spots">): boolean {
  return page.bookmarked === true || (page.spots?.length ?? 0) > 0;
}

/** The next free spot id in the notebook: a dot in the per-device layout, else `bs<N>`. */
export function nextSpotId(doc: Pick<InkDocument, "pages">): string {
  const minted = mintedId(doc);
  if (minted) return minted;
  let max = 0;
  for (const page of doc.pages) {
    for (const spot of page.spots ?? []) {
      const m = /^bs(\d+)$/.exec(spot.id);
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return `bs${max + 1}`;
}

/**
 * A page's spots as stored, or none: each needs an id not seen before in the
 * notebook, a finite point and a finite zoom greater than 0. Anything else is
 * dropped, never mended: a zoom of 0 is no view to go back to.
 */
export function normalizeSpots(raw: unknown, seen: Set<string>): BoardSpotMark[] {
  if (!Array.isArray(raw)) return [];
  const out: BoardSpotMark[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const { id, x, y, zoom } = item as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || seen.has(id)) continue;
    if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(zoom) || !(zoom > 0)) continue;
    seen.add(id);
    out.push({ id, x, y, zoom });
  }
  return out;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// --- On disk -------------------------------------------------------------------

/**
 * The bookmark fields of a page as stored: `bookmarked` for the start or for
 * any spot, so an older reader still lists the board, and `spotsOnly` when
 * the spots are the only reason.
 */
export function storedBookmark(page: Pick<Page, "bookmarked" | "spots">): {
  bookmarked?: true;
  spotsOnly?: true;
} {
  const start = page.bookmarked === true;
  const spots = (page.spots?.length ?? 0) > 0;
  if (start) return { bookmarked: true };
  return spots ? { bookmarked: true, spotsOnly: true } : {};
}

/**
 * Whether a stored page's start is bookmarked: only a literal `true`, and not
 * when `spotsOnly` says it was written for the spots. Without spots the flag
 * is the start whatever `spotsOnly` says (an older build may have taken the
 * spots away and kept the flag it saw).
 */
export function readStartBookmark(
  raw: { bookmarked?: unknown; spotsOnly?: unknown },
  spots: number,
): boolean {
  if (raw.bookmarked !== true) return false;
  return !(raw.spotsOnly === true && spots > 0);
}

// --- The view ------------------------------------------------------------------

/** A view of a board: the page point in its middle, and its zoom. */
export interface SpotView {
  x: number;
  y: number;
  zoom: number;
}

/** Two zooms this close (as a ratio) are one view's. */
export const SPOT_ZOOM_SLACK = 1.15;

/** A spot this close to the middle of the view, as a share of the view's shorter side, is the view's. */
export const SPOT_NEAR = 0.25;

/**
 * The spot the view shows, if any: its zoom within {@link SPOT_ZOOM_SLACK}
 * of the view's and its point within {@link SPOT_NEAR} of the view's shorter
 * side from the middle. Bookmark then reads Remove bookmark. The nearest
 * wins. `visible` is the part of the board on screen, page px.
 */
export function spotInView(
  spots: readonly BoardSpotMark[] | undefined,
  view: SpotView,
  visible: { w: number; h: number },
): BoardSpotMark | undefined {
  if (!spots?.length || !(view.zoom > 0)) return undefined;
  const reach = SPOT_NEAR * Math.min(visible.w, visible.h);
  let best: BoardSpotMark | undefined;
  let bestDistance = Infinity;
  for (const spot of spots) {
    const ratio = spot.zoom / view.zoom;
    if (!(ratio <= SPOT_ZOOM_SLACK && ratio >= 1 / SPOT_ZOOM_SLACK)) continue;
    const distance = Math.hypot(spot.x - view.x, spot.y - view.y);
    if (distance <= reach && distance < bestDistance) {
      best = spot;
      bestDistance = distance;
    }
  }
  return best;
}

/** The view a spot's preview stands for, CSS px: an iPad's, landscape. */
export const SPOT_PREVIEW_PANE = { w: 1180, h: 820 };

/**
 * The part of a board a spot's preview shows, page px: what a view of
 * `pane` (CSS px) centred on the spot at its zoom holds, moved inside the
 * page where it reaches past an edge, and cut to the page where it is wider.
 */
export function spotBox(
  spot: SpotView,
  geometry: PageGeometry,
  pane: { w: number; h: number } = SPOT_PREVIEW_PANE,
): { x: number; y: number; width: number; height: number } {
  const scale = WRITING_SCALE * (spot.zoom > 0 && Number.isFinite(spot.zoom) ? spot.zoom : 1);
  const width = Math.min(geometry.width, pane.w / scale);
  const height = Math.min(geometry.height, pane.h / scale);
  const place = (centre: number, length: number, room: number): number =>
    Math.min(
      Math.max(0, (Number.isFinite(centre) ? centre : room / 2) - length / 2),
      room - length,
    );
  return {
    x: place(spot.x, width, geometry.width),
    y: place(spot.y, height, geometry.height),
    width,
    height,
  };
}

// --- The command ---------------------------------------------------------------

/**
 * Bookmark a spot on a board page, or (`value` null) take spot `id` off.
 * One undo step, which puts back exactly the list the page had. The page is
 * held by identity, as the other page commands hold it. A new spot goes
 * last; a spot that is not there is not taken off twice.
 */
export class SetBoardSpot implements Command {
  readonly label: string;
  private previous: { spots: BoardSpotMark[] | undefined } | null = null;

  constructor(
    private readonly page: Page,
    private readonly id: string,
    private readonly value: SpotView | null,
  ) {
    this.label = value ? t("surface.command.bookmarkSpot") : t("surface.command.removeBookmark");
  }

  get pageId(): string {
    return this.page.id;
  }

  apply(doc: InkDocument): void {
    this.previous = null;
    if (!doc.pages.includes(this.page)) return;
    const before = this.page.spots;
    const list = before ?? [];
    let next: BoardSpotMark[];
    const value = this.value;
    if (value === null) {
      next = list.filter((spot) => spot.id !== this.id);
    } else {
      if (![value.x, value.y, value.zoom].every(Number.isFinite) || !(value.zoom > 0)) return;
      const record: BoardSpotMark = { id: this.id, x: value.x, y: value.y, zoom: value.zoom };
      const at = list.findIndex((spot) => spot.id === this.id);
      next = at < 0 ? [...list, record] : list.map((spot, i) => (i === at ? record : spot));
    }
    this.previous = { spots: before };
    if (next.length > 0) this.page.spots = next;
    else delete this.page.spots;
  }

  invert(doc: InkDocument): void {
    if (this.previous === null || !doc.pages.includes(this.page)) return;
    const { spots } = this.previous;
    if (spots === undefined) delete this.page.spots;
    else this.page.spots = spots;
    this.previous = null;
  }
}
