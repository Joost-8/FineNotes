/**
 * Splitting a text note's drawing in two, with a line to type on between
 * them. A stroke goes whole to the side its middle is on. PURE.
 */

import { strokeBounds, type Stroke } from "./document";
import {
  clampInkHeight,
  inkBottom,
  shiftStrokes,
  textBlock,
  type IdSource,
  type InkBlock,
  type NoteEdit,
  type TextNote,
} from "./text-note";

/** Room kept over the ink of the lower half and under that of the upper one, section units. */
const ROOM = 16;

interface Span {
  readonly top: number;
  readonly bottom: number;
}

function spans(strokes: readonly Stroke[]): Span[] {
  return strokes.flatMap((stroke) => {
    const box = strokeBounds(stroke);
    return box ? [{ top: box.minY, bottom: box.maxY }] : [];
  });
}

const middle = (span: Span): number => (span.top + span.bottom) / 2;

/**
 * Where a split is offered: in the widest empty band across the drawing;
 * with none, where the fewest strokes are crossed. Null when there are not
 * two strokes to part.
 */
export function splitPlace(strokes: readonly Stroke[]): number | null {
  const all = spans(strokes).sort((a, b) => a.top - b.top);
  if (all.length < 2) return null;
  let best: { at: number; gap: number } | null = null;
  let bottom = all[0].bottom;
  for (const span of all.slice(1)) {
    const gap = span.top - bottom;
    if (gap > 0 && gap > (best?.gap ?? 0)) best = { at: bottom + gap / 2, gap };
    bottom = Math.max(bottom, span.bottom);
  }
  if (best) return Math.round(best.at);
  const { top } = all[0];
  const mid = (top + bottom) / 2;
  let place: number | null = null;
  let least = Infinity;
  for (let y = top + 1; y < bottom; y += 4) {
    const above = all.filter((s) => middle(s) < y).length;
    if (above === 0 || above === all.length) continue;
    const crossed = all.filter((s) => s.top < y && s.bottom > y).length;
    const cost = crossed + Math.abs(y - mid) / (bottom - top);
    if (cost < least) {
      least = cost;
      place = Math.round(y);
    }
  }
  return place;
}

/** The drawing at `index` split at height `y`; null when all of its ink is on one side. */
export function splitInk(
  note: TextNote,
  index: number,
  y: number,
  newId: IdSource,
): NoteEdit | null {
  const block = note.blocks[index];
  if (block?.type !== "ink") return null;
  const upper: Stroke[] = [];
  const lower: Stroke[] = [];
  for (const stroke of block.strokes) {
    const box = strokeBounds(stroke);
    const above = box !== null && (box.minY + box.maxY) / 2 < y;
    (above ? upper : lower).push(stroke);
  }
  if (upper.length === 0 || lower.length === 0) return null;
  // A stroke across the line reaches over it: the lower half starts where its ink does.
  const highest = Math.min(...spans(lower).map((span) => span.top));
  const cut = Math.max(0, Math.min(y, highest - ROOM));
  // Its reading was of the whole: both halves are read again.
  const { reading: _read, ...rest } = block;
  const first: InkBlock = {
    ...rest,
    strokes: upper,
    height: clampInkHeight(Math.max(y, inkBottom(upper) + ROOM)),
  };
  const second: InkBlock = {
    ...rest,
    id: newId(),
    strokes: shiftStrokes(lower, -cut),
    height: clampInkHeight(Math.max(block.height - cut, inkBottom(lower) - cut + ROOM)),
  };
  const blocks = note.blocks.slice();
  blocks.splice(index, 1, first, textBlock(newId(), "body", []), second);
  return { note: { blocks }, caret: { block: index + 1, offset: 0 } };
}
