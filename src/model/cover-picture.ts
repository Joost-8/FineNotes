/**
 * A picture as a notebook's cover (Goodnotes' custom covers): a cover
 * backdrop that names a picture in the vault, drawn over the cover's design
 * and filling the page as CSS `object-fit: cover` would, centred.
 *
 * Only the vault path is stored (`SyntheticBackdrop.coverImage`), never the
 * picture's bytes: a notebook file stays small enough for Obsidian Sync, and
 * so does the page file of each device. The design and colour stay in the
 * backdrop beneath the picture, so a cover whose picture is missing (not
 * synced yet, deleted, renamed) shows its colour cover with no error, and so
 * does an older FineNotes, whose loader keeps only the fields it knows.
 *
 * Pure: no DOM, no Obsidian.
 */

import { type Backdrop, type Page, type SyntheticBackdrop, isCoverRuling } from "./document";

/** The vault path of the picture `backdrop` shows as a cover, or `null`. */
export function coverPictureOf(backdrop: Backdrop): string | null {
  if (backdrop.kind === "pdf" || !isCoverRuling(backdrop.kind)) return null;
  const path = backdrop.coverImage;
  return typeof path === "string" && path.length > 0 ? path : null;
}

/**
 * `backdrop` showing the picture at `path`, or no picture with `null`. A
 * backdrop that is not a cover is returned as it is: only a cover takes one.
 */
export function withCoverPicture(
  backdrop: SyntheticBackdrop,
  path: string | null,
): SyntheticBackdrop {
  if (!isCoverRuling(backdrop.kind)) return backdrop;
  const { coverImage: _old, ...rest } = backdrop;
  return path ? { ...rest, coverImage: path } : rest;
}

/** The loader's reading of a stored backdrop's picture: a non-empty path, on a cover only. */
export function readCoverPicture(raw: Record<string, unknown>): { coverImage?: string } {
  const kind = raw.kind;
  const path = raw.coverImage;
  if (typeof kind !== "string" || !isCoverRuling(kind)) return {};
  return typeof path === "string" && path.length > 0 ? { coverImage: path } : {};
}

/** Whether `page` shows the picture at `path`: placed on it, or as its cover. */
export function pageShowsPicture(page: Page, path: string): boolean {
  return coverPictureOf(page.backdrop) === path || page.images.some((i) => i.path === path);
}

/** A part of a picture, in its own pixels. */
export interface SourceRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * The part of a `srcW` × `srcH` picture that fills a `boxW` × `boxH` box
 * with nothing left empty and nothing squeezed (`object-fit: cover`): the
 * picture's middle, trimmed on the two sides that do not fit. `null` when a
 * size is not a positive number.
 */
export function coverFitSource(
  srcW: number,
  srcH: number,
  boxW: number,
  boxH: number,
): SourceRect | null {
  if (!(srcW > 0) || !(srcH > 0) || !(boxW > 0) || !(boxH > 0)) return null;
  if (!Number.isFinite(srcW * srcH * boxW * boxH)) return null;
  // Scale so the picture covers the box; whatever overhangs is trimmed evenly.
  const scale = Math.max(boxW / srcW, boxH / srcH);
  const sw = Math.min(srcW, boxW / scale);
  const sh = Math.min(srcH, boxH / scale);
  return { sx: (srcW - sw) / 2, sy: (srcH - sh) / 2, sw, sh };
}

/**
 * The long side, in device px, a picture must be decoded at to fill a
 * `boxW` × `boxH` page box at `deviceScale` without blurring: the box's own
 * long side when the picture's shape is not known yet (before its first
 * decode), else the picture's long side at the scale that covers the box.
 */
export function coverDecodeLongSide(
  boxW: number,
  boxH: number,
  deviceScale: number,
  picture?: { width: number; height: number },
): number {
  const scale = deviceScale > 0 && Number.isFinite(deviceScale) ? deviceScale : 1;
  const box = Math.max(boxW, boxH, 0);
  if (!picture || !(picture.width > 0) || !(picture.height > 0)) return box * scale;
  const fit = Math.max(boxW / picture.width, boxH / picture.height);
  if (!(fit > 0) || !Number.isFinite(fit)) return box * scale;
  return Math.max(picture.width, picture.height) * fit * scale;
}
