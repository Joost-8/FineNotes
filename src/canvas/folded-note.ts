/**
 * A folded sticky note in the lasso's hands (PURE, #533): it is picked up,
 * framed and carried as the small icon it shows, while the document keeps
 * the whole note, its ink and its text, which go where the icon goes.
 */

import type { ImageTransform } from "../model/commands";
import type { ImageElement, Stroke, TextBoxElement } from "../model/document";
import { foldedFrame, isFolded } from "../model/sticky-notes";
import { moveImage } from "./image-geometry";

/** Where `image` shows with its frame at `at`: a folded note is its icon, all else its frame. */
export function shownFrame(image: ImageElement, at: ImageTransform = image): ImageTransform {
  return isFolded(image) ? foldedFrame(at) : at;
}

/**
 * What of a selection shows, for the frame round it: a folded note as its
 * icon, without the ink and text folded away with it.
 */
export function shownOf(sel: {
  strokes: readonly Stroke[];
  images: readonly ImageElement[];
  textBoxes: readonly TextBoxElement[];
}): {
  strokes: readonly Stroke[];
  images: readonly ImageTransform[];
  textBoxes: readonly TextBoxElement[];
} {
  const folded = new Set(sel.images.filter(isFolded).map((image) => image.id));
  if (folded.size === 0) return sel;
  const shows = (element: { onSticky?: string }): boolean =>
    element.onSticky === undefined || !folded.has(element.onSticky);
  return {
    strokes: sel.strokes.filter(shows),
    images: sel.images.map((image) => shownFrame(image)),
    textBoxes: sel.textBoxes.filter(shows),
  };
}

/**
 * `start`, the frame of `image`, moved by (`dx`, `dy`) as far as `room` lets
 * what shows of it go (`moveImage`): a folded note's icon reaches the page's
 * edges, which its whole frame would stop it short of.
 */
export function moveShown(
  image: ImageElement,
  start: ImageTransform,
  dx: number,
  dy: number,
  room: Parameters<typeof moveImage>[3],
): ImageTransform {
  if (!isFolded(image)) return moveImage(start, dx, dy, room);
  const from = foldedFrame(start);
  const to = moveImage(from, dx, dy, room);
  return moveImage(start, to.x - from.x, to.y - from.y);
}

/**
 * Whether a press on a selected element's frame, now lifted, was a tap on a
 * folded note's icon: it never moved, and no second finger joined it. Such a
 * tap opens the note, as a tap on one that is not selected does.
 */
export function tapOpensNote(press: {
  image: ImageElement;
  lifted: boolean;
  crowded?: boolean;
}): boolean {
  return isFolded(press.image) && !press.lifted && press.crowded !== true;
}
