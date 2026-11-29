/**
 * The sticker picker's two shelves of the user's own: Favourites (stickers
 * held to keep them at hand) and Recent (the last ones placed, newest
 * first). Discussion #342.
 *
 * A sticker is named by a ref, a string that survives a save: `builtin:<id>`
 * for one of the built-in pack (placed in whatever colour is picked), or
 * `file:<vault path>` for a picture in the user's collections. A ref to a
 * sticker that is gone (a renamed file, a dropped built-in) is skipped by
 * the picker, not removed, so a file that comes back comes back here too.
 *
 * Pure: no DOM, no Obsidian.
 */

import { cleanName } from "./library-style";

/** How many stickers Recent keeps. */
export const RECENT_STICKERS_MAX = 12;

/** How many favourites are kept: far more than anyone holds. */
export const FAVOURITE_STICKERS_MAX = 200;

export type StickerRefTarget = { kind: "builtin"; id: string } | { kind: "file"; path: string };

export function builtinRef(id: string): string {
  return `builtin:${id}`;
}

export function fileRef(path: string): string {
  return `file:${path}`;
}

/** What a ref names, or `null` for anything that is not one. */
export function parseStickerRef(ref: string): StickerRefTarget | null {
  if (ref.startsWith("builtin:") && ref.length > "builtin:".length) {
    return { kind: "builtin", id: ref.slice("builtin:".length) };
  }
  if (ref.startsWith("file:") && ref.length > "file:".length) {
    return { kind: "file", path: ref.slice("file:".length) };
  }
  return null;
}

/**
 * A stored shelf, sanitised: plugin data may hold anything. Keeps the refs
 * in order, once each, at most `max` of them.
 */
export function stickerRefsOf(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || parseStickerRef(item) === null) continue;
    if (out.includes(item)) continue;
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

/** Recent after placing `ref`: it first, once, the oldest dropped past the limit. */
export function withRecentSticker(
  recent: readonly string[],
  ref: string,
  max = RECENT_STICKERS_MAX,
): string[] {
  return [ref, ...recent.filter((r) => r !== ref)].slice(0, max);
}

/**
 * The name a picture added to a collection is saved under: the picked file's
 * name without its extension (the extension comes from the bytes), cleaned
 * as Home cleans a typed name; "Sticker" when nothing is left.
 */
export function stickerBaseName(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  // No leading dot: Obsidian hides dotfiles, so the sticker would never show.
  const base = cleanName(dot > 0 ? fileName.slice(0, dot) : fileName).replace(/^[.\s]+/, "");
  return base === "" ? "Sticker" : base;
}

/** Favourites after holding `ref`: added first if it was not one, else taken out. */
export function toggledFavourite(favourites: readonly string[], ref: string): string[] {
  if (favourites.includes(ref)) return favourites.filter((r) => r !== ref);
  return [ref, ...favourites].slice(0, FAVOURITE_STICKERS_MAX);
}
