/**
 * Where a paste at the pointer lands (FineNotes#624): on the pointer, but
 * never hidden on a copy already there. `pastePlacement` steps past a copy in
 * the very same place; a hand holding a pen over the page is never that
 * still, so here "the same place" is a few screen px wide. PURE.
 */

import {
  type ClipboardEntry,
  type PastePlacementInput,
  type Pt,
  PASTE_MAX_STEPS,
  PASTE_OFFSET,
  pastePlacement,
  sameSpotTaken,
} from "./clipboard";
import type { Bounds, ImageElement, Page, PageGeometry } from "./document";

/** A page point under the pointer, and how close to it a copy counts as there already (page px). */
export interface PasteSpot {
  pageId: string;
  at: Pt;
  near: number;
}

/** Two copies nearer than this on screen look like one. */
const NEAR_SCREEN_PX = 8;

/** {@link NEAR_SCREEN_PX} in page px at `scale`. */
export function nearAt(scale: number): number {
  return scale > 0 ? NEAR_SCREEN_PX / scale : PASTE_OFFSET / 2;
}

/** A cascade step that clears `near`: `PASTE_OFFSET`, longer where the page is shown small. */
function stepFor(near: number): number {
  return Math.max(PASTE_OFFSET, 2 * near);
}

/**
 * `pastePlacement` centred on the pointer. In the page's bottom right corner
 * its steps down and right end on the corner; from there they go up and left.
 */
function pointerPlacement(
  input: Omit<PastePlacementInput, "visible" | "step">,
  near: number,
): { dx: number; dy: number } {
  const step = stepFor(near);
  const down = pastePlacement({ ...input, visible: null, step });
  if (!input.taken(down.dx, down.dy)) return down;
  return pastePlacement({ ...input, visible: null, step: -step });
}

/**
 * How far to move what the clipboard holds for a paste onto `page`: under the
 * pointer when `target` is a pointer's spot, centred on its point when it is
 * a menu's, else by `pastePlacement`'s own rules in the part on screen.
 */
export function placePaste(
  entry: Readonly<ClipboardEntry>,
  page: Page,
  target: Partial<PasteSpot> | null,
  visible: Bounds | null,
  withImages: boolean,
): { dx: number; dy: number } {
  const held = withImages ? entry.elements : { ...entry.elements, images: [] };
  const input = {
    bounds: entry.bounds,
    page: page.geometry,
    at: target?.at ?? null,
    taken: (dx: number, dy: number): boolean => sameSpotTaken(page, held, dx, dy, target?.near),
  };
  return target?.near
    ? pointerPlacement(input, target.near)
    : pastePlacement({ ...input, visible });
}

/** The middle of a box. */
export function middleOf(b: Bounds): Pt {
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

/**
 * The first free place for something with no bounds yet, such as text or a
 * picture from another app: `place` puts it at a point (and keeps it on the
 * page), `others` is where its like already are.
 */
export function clearOf(at: Pt, others: readonly Pt[], near: number, place: (at: Pt) => Pt): Pt {
  const first = place(at);
  for (const step of [stepFor(near), -stepFor(near)]) {
    for (let k = 0; k <= PASTE_MAX_STEPS; k++) {
      const p = place({ x: at.x + k * step, y: at.y + k * step });
      if (!others.some((o) => Math.abs(o.x - p.x) <= near && Math.abs(o.y - p.y) <= near)) return p;
    }
  }
  return first;
}

/**
 * A picture's box, stepped clear of a picture of the same size there already.
 * Without `near` (not a keyboard's paste) it stays where it is.
 */
export function clearOfPictures<B extends Pt & { w: number; h: number }>(
  box: B,
  images: readonly ImageElement[],
  page: Pick<PageGeometry, "width" | "height">,
  near?: number,
): B {
  if (!near) return box;
  const same = images.filter((e) => Math.abs(e.w - box.w) < 1 && Math.abs(e.h - box.h) < 1);
  const place = (p: Pt): Pt => ({
    x: Math.max(0, Math.min(p.x, page.width - box.w)),
    y: Math.max(0, Math.min(p.y, page.height - box.h)),
  });
  return { ...box, ...clearOf(box, same, near, place) };
}
