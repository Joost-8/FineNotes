/**
 * Cutting covered cover tapes out of a typed text box, which is drawn above
 * the page and its tapes. **Pure.**
 */

import { type TapePt, isTape, tapePolygon } from "./cover-tape";
import type { Stroke } from "./document";
import { tapeCoverBox, tapeOutline, tapeRunsOverItself, tapesTouch } from "./tape-union";

/** A rectangle, page px. */
export interface TapeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far the clip's outer edge reaches round a box, CSS px: past its handles and shadow. */
const CLIP_REACH = 100000;

/** How far round a box its tapes' joint outline is worked out, page px: past its frame. */
const ROUND_BOX = 40;

/** The clips last worked out, the newest first. */
const clips: {
  box: TapeRect;
  scale: number;
  tapes: Pick<Stroke, "pts" | "size">[];
  path: string;
}[] = [];

/** Clips kept: the text boxes under tape on the pages in view. */
const KEPT_CLIPS = 24;

/**
 * A CSS `clip-path` that cuts the covered tapes among `strokes` out of a
 * text box at `box` (page px), drawn at `scale` CSS px a page px from its
 * top-left corner: a typed box under a tape is hidden where the tape lies,
 * as ink is. `shown` says which tapes the view shows through. "" when no
 * covered tape reaches the box. One polygon, even-odd: the outer square,
 * then each hole, joined by edges walked both ways (they cancel). Tapes that
 * lie on each other are cut as one hole: two would show the box through
 * where they overlap.
 */
export function tapeClipPath<T extends Pick<Stroke, "tool" | "pts" | "size">>(
  strokes: readonly T[],
  box: TapeRect,
  scale: number,
  shown: (tape: T) => boolean = () => false,
): string {
  const over = strokes.filter((stroke) => {
    if (!isTape(stroke) || shown(stroke)) return false;
    const at = tapeCoverBox(stroke);
    return at.maxX > box.x && at.minX < box.x + box.w && at.maxY > box.y && at.minY < box.y + box.h;
  });
  if (over.length === 0) return "";
  // Asked at every sync of the page's text boxes, mostly for what it was asked before.
  const known = clips.find(
    (clip) =>
      clip.scale === scale &&
      clip.box.x === box.x &&
      clip.box.y === box.y &&
      clip.box.w === box.w &&
      clip.box.h === box.h &&
      clip.tapes.length === over.length &&
      clip.tapes.every((tape, i) => tape.pts === over[i].pts && tape.size === over[i].size),
  );
  if (known) return known.path;
  const path = clipPathOf(over, box, scale);
  clips.unshift({
    box: { ...box },
    scale,
    tapes: over.map(({ pts, size }) => ({ pts, size })),
    path,
  });
  clips.length = Math.min(clips.length, KEPT_CLIPS);
  return path;
}

/** The clip that cuts `over` out of `box`. */
function clipPathOf(
  over: readonly Pick<Stroke, "pts" | "size">[],
  box: TapeRect,
  scale: number,
): string {
  const R = CLIP_REACH;
  const px = (p: TapePt): string =>
    `${((p.x - box.x) * scale).toFixed(1)}px ${((p.y - box.y) * scale).toFixed(1)}px`;
  const outer = `${-R}px ${-R}px`;
  const points = [outer, `${R}px ${-R}px`, `${R}px ${R}px`, `${-R}px ${R}px`, outer];
  for (const hole of holesOf(over, box)) {
    for (const corner of hole) points.push(px(corner));
    points.push(px(hole[0]), outer);
  }
  return `polygon(evenodd, ${points.join(", ")})`;
}

/** The holes `tapes` make: each its own, or their joint outline where any lie on each other. */
function holesOf(tapes: readonly Pick<Stroke, "pts" | "size">[], box: TapeRect): TapePt[][] {
  const joint =
    tapes.some(tapeRunsOverItself) ||
    tapes.some((tape, i) => tapes.slice(i + 1).some((other) => tapesTouch(tape, other)));
  const loops = joint
    ? tapeOutline(tapes, {
        minX: box.x - ROUND_BOX,
        minY: box.y - ROUND_BOX,
        maxX: box.x + box.w + ROUND_BOX,
        maxY: box.y + box.h + ROUND_BOX,
      })
    : null;
  if (loops) return loops;
  return tapes.flatMap((tape) => {
    const hole = tapePolygon(tape.pts, tape.size);
    return hole ? [hole] : [];
  });
}
