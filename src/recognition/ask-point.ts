/**
 * What Ask AI's `point_out` puts on a page: for each spot a mark in ink, a
 * comment beside it, or both, all in one undoable step. A comment's marker is
 * put where it covers no word.
 *
 * PURE: no DOM, no Obsidian.
 */

import { presetGeometry } from "../ink/shape-geometry";
import { AddComment, MAX_COMMENT_LENGTH, nextCommentId } from "../model/comments";
import type { Command } from "../model/commands";
import type { InkDocument, Page, PageComment, Stroke } from "../model/document";
import { AddStrokeToPage } from "../model/page-commands";
import type { Area } from "./ask-sight";

/** How a spot can be marked. */
export const POINT_MARKS = ["none", "underline", "circle", "box", "highlight"] as const;
export type PointMark = (typeof POINT_MARKS)[number];

/** One checked spot of a `point_out` call. */
export type PointSpot = { mark: PointMark; comment: string } & (
  { id: string } | { x: number; y: number; width: number; height: number }
);

/** A spot found on the page. */
export interface PlacedSpot {
  area: Area;
  mark: PointMark;
  comment: string;
}

/** A comment's marker, page px: 30 px on screen on a page that fits it, up and right of its point. */
const MARKER = 38;

/**
 * The ink of a mark round `area`: a red circle that leaves it inside, a red
 * box a little outside it, a thin red line under it, or a yellow highlighter
 * stroke as tall as it. A snapped shape, so it draws as clean geometry and
 * the eraser and lasso take it as any other.
 */
export function markStroke(
  id: string,
  mark: Exclude<PointMark, "none">,
  [x0, y0, x1, y1]: Area,
  pageHeight: number,
): Stroke {
  const line = (y: number, color: string, size: number, tool: Stroke["tool"]): Stroke => ({
    id,
    color,
    size,
    tool,
    pts: [x0, y, 0.5, x1, y, 0.5],
    shape: "line",
  });
  if (mark === "highlight") {
    return line((y0 + y1) / 2, "#ffd43b", Math.max(8, y1 - y0), "highlighter");
  }
  if (mark === "underline") return line(Math.min(y1 + 4, pageHeight), "#e03131", 2.5, "pen");
  // A circle round a long line would run far off its ends.
  const circle = mark === "circle" && x1 - x0 <= 5 * Math.max(1, y1 - y0);
  // One through the area's corners would cut them: √2 larger goes round what it marks.
  const grow = circle ? Math.SQRT2 : 1.08;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hw = ((x1 - x0) / 2) * grow + 4;
  const hh = ((y1 - y0) / 2) * grow + 4;
  const shape = circle ? "ellipse" : "rect";
  return {
    id,
    color: "#e03131",
    size: 3,
    tool: "pen",
    pts: presetGeometry(shape, { x: cx - hw, y: cy - hh }, { x: cx + hw, y: cy + hh }, 0.5),
    shape,
  };
}

/** Where a comment about `area` is pinned: beside it, its marker clear of `taken`. */
export function commentPlace(
  [x0, y0, x1, y1]: Area,
  taken: readonly Area[],
  width: number,
  height: number,
): { x: number; y: number } {
  const level = (y0 + y1) / 2 + MARKER / 2;
  // Past everything on the same line.
  const lineEnd = taken.reduce((x, t) => (t[1] < y1 && t[3] > y0 ? Math.max(x, t[2]) : x), x1);
  const free = (x: number, y: number): boolean =>
    x >= 0 &&
    y - MARKER >= 0 &&
    x + MARKER <= width &&
    y <= height &&
    !taken.some((t) => t[0] < x + MARKER && t[2] > x && t[1] < y && t[3] > y - MARKER);
  const last: [number, number] = [lineEnd + 8, level];
  const tries: Array<[number, number]> = [
    [x1 + 6, level],
    [x1 - MARKER * 0.3, y0 - 3],
    [x1 - MARKER, y0 - 3],
    [x1 - MARKER * 0.3, y1 + MARKER + 6],
    last,
    [x0 - MARKER - 6, level],
  ];
  const [x, y] = tries.find((at) => free(at[0], at[1])) ?? last;
  return {
    x: Math.min(Math.max(0, x), Math.max(0, width - MARKER)),
    y: Math.min(Math.max(Math.min(MARKER, height), y), height),
  };
}

/** The commands that mark and comment on `spots` of `page`; `strokeId` hands out new ids. */
export function pointOutCommands(
  doc: InkDocument,
  page: Page,
  spots: readonly PlacedSpot[],
  written: readonly Area[],
  strokeId: () => string,
  now: number,
): Command[] {
  const { width, height } = page.geometry;
  const taken = [...written];
  for (const { x, y } of page.comments ?? []) taken.push([x, y - MARKER, x + MARKER, y]);
  const parts: Command[] = [];
  let minted: string | null = null;
  for (const spot of spots) {
    if (spot.mark !== "none") {
      parts.push(
        new AddStrokeToPage(page.id, markStroke(strokeId(), spot.mark, spot.area, height)),
      );
    }
    if (!spot.comment) continue;
    const { x, y } = commentPlace(spot.area, taken, width, height);
    taken.push([x, y - MARKER, x + MARKER, y]);
    minted = commentIdAfter(doc, minted);
    const comment: PageComment = {
      id: minted,
      x,
      y,
      text: spot.comment.slice(0, MAX_COMMENT_LENGTH),
      author: "ai",
      created: now,
    };
    parts.push(new AddComment(page.id, comment));
  }
  return parts;
}

/** The next comment id when `last` was handed out and is not on the page yet. */
function commentIdAfter(doc: InkDocument, last: string | null): string {
  const fresh = nextCommentId(doc);
  // A notebook kept as page files mints a new id each time; else count on.
  const count = /^cm(\d+)$/.exec(fresh) && last ? /^cm(\d+)$/.exec(last) : null;
  return count ? `cm${Number(count[1]) + 1}` : fresh;
}
