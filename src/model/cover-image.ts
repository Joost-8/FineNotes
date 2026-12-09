/**
 * A picture as a notebook's cover, made the way Home's New › Add image makes
 * a page (`buildImageNotebook`): the cover page takes the picture's shape,
 * and the picture is an ordinary image element filling it, uncropped, and
 * locked so a stray pen or finger cannot select or move it.
 *
 * The cover's design and colour stay in the backdrop beneath the picture, so
 * Home still reads the page as a cover. The picture is a placed image, so a
 * missing file is drawn as a missing image, as on any page. A cover made by an earlier version keeps its picture in the
 * backdrop (`coverImage`, `cover-picture.ts`); it still shows, and the first
 * change of cover replaces it.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Command } from "./commands";
import { coverPictureOf, withCoverPicture } from "./cover-picture";
import {
  type Backdrop,
  type ImageElement,
  type InkDocument,
  type Page,
  type PageGeometry,
  type SyntheticBackdrop,
  isCoverRuling,
} from "./document";
import { nextImageId } from "./images";
import { changeCover } from "./notebook-commands";
import { CompositeCommand } from "./page-commands";
import { unmarginedGeometry } from "./page-margin";
import { t } from "../i18n/translate";

/** A picture's size, in its own pixels. */
export interface PictureSize {
  width: number;
  height: number;
}

/** How far from the page's edge a picture may sit and still count as filling it, page units. */
const FILL_SLACK = 1;

/** Whether `image` is a locked picture filling a `geometry` page edge to edge. */
function fillsLocked(image: ImageElement, geometry: PageGeometry): boolean {
  return (
    image.locked === true &&
    !image.rotation &&
    Math.abs(image.x) <= FILL_SLACK &&
    Math.abs(image.y) <= FILL_SLACK &&
    Math.abs(image.w - geometry.width) <= FILL_SLACK &&
    Math.abs(image.h - geometry.height) <= FILL_SLACK
  );
}

/** The picture that is `page`'s cover: a locked picture filling a cover page. */
export function coverImageOf(page: Page): ImageElement | null {
  const backdrop = page.backdrop;
  if (backdrop.kind === "pdf" || !isCoverRuling(backdrop.kind)) return null;
  return page.images.find((image) => fillsLocked(image, page.geometry)) ?? null;
}

/**
 * The page's shape for a picture of `natural` size: the page's width kept,
 * so the notebook's pages still fit the pane alike, and the height the
 * picture's, so the whole picture shows, uncropped. No size, or one that is
 * not a positive number, leaves the shape as it is.
 */
export function coverPictureGeometry(
  current: PageGeometry,
  natural: PictureSize | null,
): PageGeometry {
  const { width, height } = natural ?? { width: 0, height: 0 };
  if (!(width > 0 && height > 0 && Number.isFinite(width / height))) return { ...current };
  return { ...current, height: Math.max(1, Math.round((current.width * height) / width)) };
}

/** The locked picture that fills a page of `geometry`. */
export function lockedFillImage(
  doc: InkDocument,
  path: string,
  geometry: PageGeometry,
): ImageElement {
  return {
    id: nextImageId(doc),
    path,
    x: 0,
    y: 0,
    w: geometry.width,
    h: geometry.height,
    locked: true,
  };
}

/**
 * `page` (a cover) with the picture at `path` as its cover, as an unrecorded
 * edit (a new notebook's cover). An earlier picture is let go. `false` when
 * the page is not a cover.
 */
export function placeCoverPicture(
  doc: InkDocument,
  page: Page,
  path: string,
  natural: PictureSize | null,
): boolean {
  const backdrop = page.backdrop;
  if (backdrop.kind === "pdf" || !isCoverRuling(backdrop.kind)) return false;
  const old = coverImageOf(page);
  if (old) page.images.splice(page.images.indexOf(old), 1);
  page.backdrop = withCoverPicture(backdrop, null);
  page.geometry = coverPictureGeometry(page.geometry, natural);
  page.images.push(lockedFillImage(doc, path, page.geometry));
  return true;
}

/**
 * Put a picture on a cover page, or take it off, as one undoable step.
 * `path` null takes the picture off (also one an earlier version kept in the
 * backdrop) and gives the page `restore`'s shape. Undo gives back the shape,
 * the pictures and the backdrop the page had.
 */
export class SetCoverPicture implements Command {
  readonly label = t("surface.command.changeCover");
  private saved: { geometry: PageGeometry; images: ImageElement[]; backdrop: Backdrop } | null =
    null;
  private placed: ImageElement | null = null;

  constructor(
    private readonly page: Page,
    private readonly path: string | null,
    private readonly natural: PictureSize | null,
    private readonly restore: PageGeometry | null = null,
  ) {}

  get pageId(): string {
    return this.page.id;
  }

  apply(doc: InkDocument): void {
    const page = this.page;
    const backdrop = page.backdrop;
    if (backdrop.kind === "pdf" || !isCoverRuling(backdrop.kind)) return;
    this.saved = { geometry: page.geometry, images: [...page.images], backdrop };
    const old = coverImageOf(page);
    if (old) page.images.splice(page.images.indexOf(old), 1);
    page.backdrop = withCoverPicture(backdrop, null);
    if (this.path === null) {
      if (this.restore && old) page.geometry = { ...this.restore };
      return;
    }
    page.geometry = coverPictureGeometry(page.geometry, this.natural);
    this.placed ??= lockedFillImage(doc, this.path, page.geometry);
    this.placed.w = page.geometry.width;
    this.placed.h = page.geometry.height;
    page.images.push(this.placed);
  }

  invert(_doc?: InkDocument): void {
    const saved = this.saved;
    if (!saved) return;
    this.page.geometry = saved.geometry;
    this.page.images.splice(0, this.page.images.length, ...saved.images);
    this.page.backdrop = saved.backdrop;
    this.saved = null;
  }
}

/**
 * The shape the notebook's pages have: the paper (without its margin) of the
 * first page of `doc` other than `cover` that is neither a cover nor a board;
 * `null` when there is none. A page's margin widens the page, not the
 * notebook (lesson 2026-12-04), and a board lends no size (2026-12-08).
 */
export function notebookShape(doc: InkDocument, cover: Page): PageGeometry | null {
  const page = doc.pages.find(
    (p) =>
      p !== cover &&
      p.board !== true &&
      (p.backdrop.kind === "pdf" || !isCoverRuling(p.backdrop.kind)),
  );
  return page ? { ...unmarginedGeometry(page) } : null;
}

/** Whether `page` (a cover) shows a picture, as an image or, from an earlier version, in its backdrop. */
export function coverHasPicture(page: Page): boolean {
  return coverImageOf(page) !== null || coverPictureOf(page.backdrop) !== null;
}

/**
 * A design or colour chosen for the cover `page`, as one undoable step: a
 * picture on the cover goes first, and the page goes back to `restore`'s shape
 * (the notebook's other pages), if it has one. `null` when `page` is not a cover.
 */
export function changeCoverDesign(
  page: Page,
  backdrop: SyntheticBackdrop,
  restore: PageGeometry | null,
): Command | null {
  const change = changeCover(page, backdrop);
  if (!change || !coverHasPicture(page)) return change;
  return new CompositeCommand(change.label, [
    new SetCoverPicture(page, null, null, restore),
    change,
  ]);
}
