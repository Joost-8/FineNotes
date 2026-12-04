/**
 * A page placed on paper: the room for notes around a PDF page (or a page of
 * ruled paper), chosen by where the page lies on a sheet. The page keeps its
 * own size in its frame ({@link Backdrop.frame}); the sheet grows round it.
 *
 * The layout (paper size and orientation, the page's width as a share of the
 * paper's, alignment in the room left over) is adapted from PR #410 by
 * koltensaccount (`slide-layout.ts`), written afresh for margins: the result
 * is a {@link PageMargin} on every side, not a placed image.
 *
 * PURE: no DOM.
 */

import type { Backdrop, Page, PageGeometry } from "./document";
import { pdfFrameOf } from "./document";
import {
  type MarginPaperChoice,
  type NotesRoom,
  type PageMargin,
  withNotesRoom,
} from "./page-margin";
import { PAGE_SIZES, sizeGeometry } from "./templates";

/** A {@link PAGE_SIZES} id: the paper sizes the New notebook dialog offers. */
export type NotebookSize = string;

/** The page's width as a share of the paper's, %. */
export const ARRANGE_WIDTH_MIN = 25;
export const ARRANGE_WIDTH_MAX = 100;

export interface PageArrangement {
  /** The paper's size. */
  size: NotebookSize;
  landscape: boolean;
  /** The PDF page's width as % of the paper's width, 25..100. */
  widthPercent: number;
  /** Where the page lies in the room left over: 0 left .. 1 right. */
  alignX: number;
  /** 0 top .. 1 bottom. */
  alignY: number;
}

/** A4 portrait, the page near the paper's width, centred, at the top: room below. */
export const DEFAULT_ARRANGEMENT: Readonly<PageArrangement> = {
  size: PAGE_SIZES[0].id,
  landscape: false,
  widthPercent: 94,
  alignX: 0.5,
  alignY: 0,
};

function num(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** `partial` made valid: unknown sizes become the default, numbers are clamped. */
export function clampArrangement(partial?: Partial<PageArrangement>): PageArrangement {
  const d = DEFAULT_ARRANGEMENT;
  const size =
    typeof partial?.size === "string" && PAGE_SIZES.some((s) => s.id === partial.size)
      ? partial.size
      : d.size;
  return {
    size,
    landscape: typeof partial?.landscape === "boolean" ? partial.landscape : d.landscape,
    widthPercent: Math.round(
      num(partial?.widthPercent, ARRANGE_WIDTH_MIN, ARRANGE_WIDTH_MAX, d.widthPercent),
    ),
    alignX: num(partial?.alignX, 0, 1, d.alignX),
    alignY: num(partial?.alignY, 0, 1, d.alignY),
  };
}

/** The sheet round a frame, page px, and the room it leaves on each axis. */
function roomOf(
  frame: { width: number; height: number },
  arrangement: PageArrangement,
): { width: number; height: number; roomX: number; roomY: number } {
  const a = clampArrangement(arrangement);
  const paper = sizeGeometry(a.size, a.landscape);
  const k = Math.min(
    ((a.widthPercent / 100) * paper.width) / frame.width,
    paper.height / frame.height,
  );
  const width = paper.width / k;
  const height = paper.height / k;
  return {
    width,
    height,
    roomX: Math.max(0, Math.round(width - frame.width)),
    roomY: Math.max(0, Math.round(height - frame.height)),
  };
}

/**
 * The margins that put a page `frame` on the paper: the frame keeps its size
 * and the page grows round it to the paper's shape. Never negative; a frame
 * wider (or taller) than the paper allows gets no room on that axis.
 */
export function arrangedMargin(
  frame: { width: number; height: number },
  arrangement: PageArrangement,
): PageMargin {
  if (!(frame.width > 0) || !(frame.height > 0)) {
    return { left: 0, right: 0, top: 0, bottom: 0 };
  }
  const a = clampArrangement(arrangement);
  const { roomX, roomY } = roomOf(frame, a);
  const left = Math.round(a.alignX * roomX);
  const top = Math.round(a.alignY * roomY);
  return { left, right: roomX - left, top, bottom: roomY - top };
}

/**
 * The arrangement `page` has now, for opening the editor on it: the paper
 * whose shape is nearest the page's, the frame's share of the width and where
 * the frame lies in its room. Always valid, even for a page that was not
 * arranged (the nearest paper, the frame filling it).
 */
export function arrangementOf(page: Page): PageArrangement {
  const frame = pdfFrameOf(page.backdrop, page.geometry);
  const { width, height } = page.geometry;
  const aspect = width / height;
  let best: { size: string; landscape: boolean } = {
    size: DEFAULT_ARRANGEMENT.size,
    landscape: width > height,
  };
  let bestOff = Infinity;
  if (aspect > 0 && Number.isFinite(aspect)) {
    for (const size of PAGE_SIZES) {
      for (const landscape of [false, true]) {
        const g = sizeGeometry(size.id, landscape);
        const off = Math.abs(Math.log(g.width / g.height / aspect));
        if (off < bestOff - 0.005) {
          bestOff = off;
          best = { size: size.id, landscape };
        }
      }
    }
  }
  const left = Math.max(0, frame.x);
  const top = Math.max(0, frame.y);
  const right = Math.max(0, width - frame.x - frame.width);
  const bottom = Math.max(0, height - frame.y - frame.height);
  return clampArrangement({
    ...best,
    widthPercent: width > 0 ? (frame.width / width) * 100 : ARRANGE_WIDTH_MAX,
    alignX: left + right > 0 ? left / (left + right) : 0.5,
    alignY: top + bottom > 0 ? top / (top + bottom) : 0,
  });
}

/**
 * A new page's size and backdrop with `arrangement` applied to its own
 * `geometry`: the PDF or paper kept in a frame at (left, top), `paper` in the
 * room. Unchanged where the arrangement leaves no room.
 */
export function withArrangement<T extends Backdrop>(
  geometry: PageGeometry,
  backdrop: T,
  arrangement: PageArrangement,
  paper: MarginPaperChoice,
): { geometry: PageGeometry; backdrop: T } {
  const margin = arrangedMargin(geometry, arrangement);
  if (margin.left + margin.right + margin.top + margin.bottom === 0) {
    return { geometry, backdrop };
  }
  const { marginPaper: _paper, marginSpacing: _spacing, ...rest } = backdrop;
  return {
    geometry: {
      ...geometry,
      width: margin.left + geometry.width + margin.right,
      height: margin.top + geometry.height + margin.bottom,
    },
    backdrop: {
      ...rest,
      frame: { x: margin.left, y: margin.top, width: geometry.width, height: geometry.height },
      ...(paper !== "plain" ? { marginPaper: paper } : {}),
    } as T,
  };
}

/**
 * The page's own lines, for snapping: the pitch of its rules (`pitchY`) and
 * columns (`pitchX`, grid and dots), and where the first falls inside the
 * frame (`phaseY`, `phaseX`), page px. Null on blank paper and PDFs.
 */
export interface PageLines {
  pitchY?: number;
  pitchX?: number;
  phaseY?: number;
  phaseX?: number;
}

/** A guide that pulled the page: the sheet's start, middle or end, or the page's lines. */
export type ArrangeGuide = "start" | "centre" | "end" | "lines";

export interface SnappedArrangement {
  arrangement: PageArrangement;
  snappedX: boolean;
  snappedY: boolean;
  /** Which guide fired on each axis, for the dialog to draw. */
  guides: { x?: ArrangeGuide; y?: ArrangeGuide };
}

/**
 * Pull the page onto a guide as it is dragged, as a turn snaps to its angles:
 * within `threshold` page px of one it takes the guide's value, outside it
 * the page moves freely. Each axis on its own. The guides are the sheet's
 * alignments (the page at the start, middle or end of the room: PR #410's)
 * and, where the page has lines, the margins at which the paper's lines start
 * on a whole pitch (`top + phaseY` a multiple of `pitchY`, likewise left).
 * An alignment within `threshold` beats a line, even a nearer one.
 */
export function snapArrangement(
  frame: { width: number; height: number },
  arrangement: PageArrangement,
  lines: PageLines | null,
  threshold: number,
): SnappedArrangement {
  const a = clampArrangement(arrangement);
  const { roomX, roomY } = roomOf(frame, a);
  const x = snapAxis(a.alignX, roomX, lines?.pitchX, lines?.phaseX, threshold);
  const y = snapAxis(a.alignY, roomY, lines?.pitchY, lines?.phaseY, threshold);
  return {
    arrangement: { ...a, alignX: x.align, alignY: y.align },
    snappedX: x.guide !== undefined,
    snappedY: y.guide !== undefined,
    guides: {
      ...(x.guide ? { x: x.guide } : {}),
      ...(y.guide ? { y: y.guide } : {}),
    },
  };
}

function snapAxis(
  align: number,
  room: number,
  pitch: number | undefined,
  phase: number | undefined,
  threshold: number,
): { align: number; guide?: ArrangeGuide } {
  if (!(room > 0) || !(threshold > 0)) return { align };
  const at = align * room;
  let best: { px: number; guide: ArrangeGuide; off: number } | null = null;
  const alignments: Array<[number, ArrangeGuide]> = [
    [0, "start"],
    [room / 2, "centre"],
    [room, "end"],
  ];
  for (const [px, guide] of alignments) {
    const off = Math.abs(px - at);
    if (off <= threshold && (!best || off < best.off)) best = { px, guide, off };
  }
  if (!best && typeof pitch === "number" && pitch > 0) {
    const offset = typeof phase === "number" && Number.isFinite(phase) ? phase : 0;
    const px = Math.round((at + offset) / pitch) * pitch - offset;
    const off = Math.abs(px - at);
    if (px >= 0 && px <= room && off <= threshold) best = { px, guide: "lines", off };
  }
  return best ? { align: best.px / room, guide: best.guide } : { align };
}

/** A page arrangement with the margin paper it was made on: what the arrange editor returns. */
export interface ArrangedRoom {
  arrangement: PageArrangement;
  paper: MarginPaperChoice;
}

/** The room a PDF's pages get on import: one of Import PDF's presets, or an arrangement. */
export type RoomChoice = NotesRoom | ArrangedRoom;

/** A new page with `room` applied to its own `geometry`: `withNotesRoom` or {@link withArrangement}. */
export function withRoom<T extends Backdrop>(
  geometry: PageGeometry,
  backdrop: T,
  room: RoomChoice,
): { geometry: PageGeometry; backdrop: T } {
  return typeof room === "string"
    ? withNotesRoom(geometry, backdrop, room)
    : withArrangement(geometry, backdrop, room.arrangement, room.paper);
}
