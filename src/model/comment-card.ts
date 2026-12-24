/**
 * Where the card of a tapped comment goes: beside its marker, clear of the
 * ink the comment is about, inside the room the screen leaves (the keyboard
 * takes some), and along with the page while it scrolls and zooms.
 *
 * Boxes are in the view's px; only `inkAbout` is in page px.
 *
 * PURE: no DOM. `view/comment-layer.ts` draws it.
 */

import { type Bounds, type Stroke, strokeBounds } from "./document";

/** Between the card and what it stands beside. */
const GAP = 10;
/** Between the card and the room's edges. */
const MARGIN = 8;
/** How far over the marker's top a card beside it begins. */
const LIFT = 6;
/** How far left of the marker a card over or under it begins. */
const INSET = 24;

/** The side of its marker a card stands on, in the order they are tried. */
const SIDES = ["right", "below", "above", "left"] as const;
export type CardSide = (typeof SIDES)[number];

/** What a card is placed by. */
export interface CardAround {
  marker: Bounds;
  /** The ink the comment is about ({@link inkAbout}), when there is any. */
  ink: Bounds | null;
  room: Bounds;
}

export interface CardSpot {
  x: number;
  y: number;
  side: CardSide;
}

interface Size {
  w: number;
  h: number;
}

/** `lo` wins where there is no room: the card's top left always shows. */
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(v, hi));

function overlap(a: Bounds, b: Bounds): number {
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const h = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return w > 0 && h > 0 ? w * h : 0;
}

const moved = (b: Bounds, dx: number, dy: number): Bounds => ({
  minX: b.minX + dx,
  minY: b.minY + dy,
  maxX: b.maxX + dx,
  maxY: b.maxY + dy,
});

/** The card on `side`, slid as far as it must to lie in the room. */
function atSide({ w, h }: Size, { marker: m, ink, room }: CardAround, side: CardSide): Point {
  const top = Math.min(m.minY, ink?.minY ?? m.minY);
  const bottom = Math.max(m.maxY, ink?.maxY ?? m.maxY);
  const left = Math.min(m.minX, ink?.minX ?? m.minX);
  const at = {
    right: { x: m.maxX + GAP, y: m.minY - LIFT },
    below: { x: m.minX - INSET, y: bottom + GAP },
    above: { x: m.minX - INSET, y: top - GAP - h },
    left: { x: left - GAP - w, y: m.minY - LIFT },
  }[side];
  return {
    x: clamp(at.x, room.minX + MARGIN, room.maxX - MARGIN - w),
    y: clamp(at.y, room.minY + MARGIN, room.maxY - MARGIN - h),
  };
}

interface Point {
  x: number;
  y: number;
}

/** How much of the marker and its ink the card covers; the marker weighs more. */
function covers({ x, y }: Point, { w, h }: Size, around: CardAround): number {
  const card = { minX: x, minY: y, maxX: x + w, maxY: y + h };
  return 4 * overlap(card, around.marker) + (around.ink ? overlap(card, around.ink) : 0);
}

/**
 * With the marker out of the room: how far out it is, and everything moved
 * back by that, so that a card goes off the screen with its page instead of
 * waiting at the edge.
 */
function broughtIn(around: CardAround): { back: CardAround; dx: number; dy: number } {
  const { marker, ink, room } = around;
  const cx = (marker.minX + marker.maxX) / 2;
  const cy = (marker.minY + marker.maxY) / 2;
  const dx = cx - clamp(cx, room.minX, room.maxX);
  const dy = cy - clamp(cy, room.minY, room.maxY);
  const back = { marker: moved(marker, -dx, -dy), ink: ink && moved(ink, -dx, -dy), room };
  return { back, dx, dy };
}

/**
 * The card on `side` while the page moves under it: it never changes sides,
 * stays in the room while its marker is there and leaves with it. `hold` (it
 * is being typed in): it stays in the room whatever happens.
 */
export function followCard(
  size: Size,
  around: CardAround,
  side: CardSide,
  hold: boolean,
): CardSpot {
  const { back, dx, dy } = broughtIn(around);
  const at = atSide(size, back, side);
  return hold ? { ...at, side } : { x: at.x + dx, y: at.y + dy, side };
}

/**
 * Where the card opens, or settles once the page rests: on the first side
 * that covers neither the marker nor its ink, `keep` (the side it is on)
 * before the others; when each covers some, where it covers least.
 */
export function placeCard(
  size: Size,
  around: CardAround,
  keep: CardSide | null,
  hold: boolean,
): CardSpot {
  const { back } = broughtIn(around);
  let best: { covered: number; side: CardSide } | null = null;
  for (const side of keep ? [keep, ...SIDES] : SIDES) {
    const covered = covers(atSide(size, back, side), size, back);
    if (!best || covered < best.covered) best = { covered, side };
    if (covered === 0) break;
  }
  return followCard(size, around, best?.side ?? "right", hold);
}

/** How far from a comment's point the ink it is about may be, page px. */
const REACH = 40;
/** The widest gap between two words of one line, page px. */
const WORD_GAP = 48;
/** Ink higher than this is a drawing or a frame round things, not a line. */
const TALL = 240;
/** A line under it that touches a descender does not join. */
const SLACK = 6;

/**
 * The ink a comment at (`x`, `y`), page px, is about: the stroke nearest the
 * point and the rest of its written line. Null with no ink near.
 */
export function inkAbout(strokes: readonly Stroke[], x: number, y: number): Bounds | null {
  const boxes: Bounds[] = [];
  for (const stroke of strokes) {
    if (stroke.tool === "tape") continue;
    const box = strokeBounds(stroke);
    if (box && box.maxY - box.minY <= TALL) boxes.push(box);
  }
  let nearest: Bounds | null = null;
  let least = REACH;
  for (const b of boxes) {
    const away = Math.hypot(
      Math.max(b.minX - x, x - b.maxX, 0),
      Math.max(b.minY - y, y - b.maxY, 0),
    );
    if (away > least || (nearest && away === least)) continue;
    nearest = b;
    least = away;
  }
  if (!nearest) return null;
  const line = { ...nearest };
  const { minY: top, maxY: bottom } = nearest;
  const row = boxes.filter((b) => {
    const middle = (b.minY + b.maxY) / 2;
    return middle >= top - SLACK && middle <= bottom + SLACK;
  });
  for (let grew = true; grew;) {
    grew = false;
    for (const b of row) {
      if (b.minX > line.maxX + WORD_GAP || b.maxX < line.minX - WORD_GAP) continue;
      if (
        b.minX >= line.minX &&
        b.maxX <= line.maxX &&
        b.minY >= line.minY &&
        b.maxY <= line.maxY
      ) {
        continue;
      }
      line.minX = Math.min(line.minX, b.minX);
      line.minY = Math.min(line.minY, b.minY);
      line.maxX = Math.max(line.maxX, b.maxX);
      line.maxY = Math.max(line.maxY, b.maxY);
      grew = true;
    }
  }
  return line;
}
