/**
 * A page placed on a sheet: "the sheet is the page; the PDF is live on it"
 * (Joost, 2026-12-04). The sheet is the page's own geometry; the page's PDF
 * or paper, with the ink on it, lies on the sheet in a frame
 * ({@link Backdrop.frame}). A PDF is never made into a picture: it stays drawn
 * by pdf.js at whatever size its frame has. A PDF page's frame may be made
 * smaller or larger, its aspect kept; a paper page's keeps its size.
 *
 * The arrangement is relative where pages differ: the sheet's size, the
 * frame's width as a share of it and where the frame lies in the room left
 * over. Every page of a deck in scope gets the same arrangement, each frame
 * keeping its own aspect ({@link arrangePage}).
 *
 * The geometry of dragging is `arrange-layout.ts` and `arrange-snap.ts`; the
 * command that makes it so is `arrange-command.ts`.
 *
 * PURE: no DOM.
 */

import type { Backdrop, Page, PageGeometry } from "./document";
import { pdfFrameOf } from "./document";
import {
  type MarginPaperChoice,
  type NotesRoom,
  type PageMargin,
  marginSpacingOf,
  withNotesRoom,
  withoutMargins,
} from "./page-margin";
import { KINDS, listOf, spanOf } from "./page-margin";
import { textScaleRange } from "./selection-commands";
import { PAGE_SIZES, sizeGeometry } from "./templates";

export interface Size {
  width: number;
  height: number;
}

export interface Box extends Size {
  x: number;
  y: number;
}

/** The frame's width as a share of the sheet's. */
export const ARRANGE_SHARE_MIN = 0.25;
export const ARRANGE_SHARE_MAX = 1;
/** The sheet is never larger than this each way, page px (a bit over A0). */
export const MAX_SHEET = 6000;
/** The sheet is never smaller than this each way, page px. */
export const MIN_SHEET = 120;
/** A fresh import: the frame's share of the sheet's width. */
export const DEFAULT_FRAME_SHARE = 0.94;

export interface PageArrangement {
  /** The sheet: the page's size, page px. */
  sheet: Size;
  /** The frame's width / the sheet's width, 0.25..1. */
  frameShare: number;
  /** Where the frame lies in the room left over: 0 left .. 1 right. */
  alignX: number;
  /** 0 top .. 1 bottom. */
  alignY: number;
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function num(value: unknown, min: number, max: number, fallback: number): number {
  return finite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** `size` made valid: a nonsense one is the notebook's standard page (A4 portrait). */
function sheetOf(size: Partial<Size> | undefined, fallback: Size): Size {
  return {
    width: num(size?.width, MIN_SHEET, MAX_SHEET, fallback.width),
    height: num(size?.height, MIN_SHEET, MAX_SHEET, fallback.height),
  };
}

/**
 * What a fresh import starts from: the notebook's page size (A4 portrait
 * where none is given), the frame at 94 % of its width, top-centre: room below.
 */
export function defaultArrangement(sheet?: Size): PageArrangement {
  const a4 = sizeGeometry(PAGE_SIZES[0].id, false);
  return {
    sheet: sheetOf(sheet, a4),
    frameShare: DEFAULT_FRAME_SHARE,
    alignX: 0.5,
    alignY: 0,
  };
}

/** `partial` made valid: numbers are clamped, a missing sheet is A4 portrait. */
export function clampArrangement(partial?: Partial<PageArrangement>): PageArrangement {
  const d = defaultArrangement();
  return {
    sheet: sheetOf(partial?.sheet, d.sheet),
    frameShare: num(partial?.frameShare, ARRANGE_SHARE_MIN, ARRANGE_SHARE_MAX, d.frameShare),
    alignX: num(partial?.alignX, 0, 1, d.alignX),
    alignY: num(partial?.alignY, 0, 1, d.alignY),
  };
}

/** The arrangement a layout of a frame on a sheet is. */
export function arrangementFrom(sheet: Size, frame: Box): PageArrangement {
  const roomX = sheet.width - frame.width;
  const roomY = sheet.height - frame.height;
  return clampArrangement({
    sheet,
    frameShare: sheet.width > 0 ? frame.width / sheet.width : 1,
    alignX: roomX > 0.5 ? frame.x / roomX : 0.5,
    alignY: roomY > 0.5 ? frame.y / roomY : 0,
  });
}

/** What the page's PDF or paper may be scaled by without a loader floor spoiling it. */
export interface ScaleRange {
  min: number;
  max: number;
}

/** Where a frame of `content` lies on a sheet, and how far it was scaled. */
export interface PlacedFrame {
  sheet: Size;
  frame: Box;
  /** The frame's size over `content`'s. */
  scale: number;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Where a frame of `content` (its size now) lies on the sheet `a` describes.
 * A resizable frame (a PDF page's) takes the share of the sheet's width,
 * fitted by height where that is too tall, and kept within `range`. It is
 * never larger than the sheet; the sheet instead grows where `floor` (what is
 * written beside the frame) needs more room than it has.
 */
export function placeFrame(
  content: Size,
  a: PageArrangement,
  options: {
    resizable: boolean;
    floor?: PageMargin;
    range?: ScaleRange | null;
    /** The smallest sheet: what lies across the frame needs its width or height ({@link arrangeMinSheet}). */
    minSheet?: Size;
  },
): PlacedFrame {
  const arrangement = clampArrangement(a);
  const floor = options.floor ?? { left: 0, right: 0, top: 0, bottom: 0 };
  let scale = 1;
  if (options.resizable && content.width > 0 && content.height > 0) {
    const asked = (arrangement.frameShare * arrangement.sheet.width) / content.width;
    const fits = Math.min(
      asked,
      arrangement.sheet.width / content.width,
      arrangement.sheet.height / content.height,
    );
    const range = options.range;
    scale = range ? Math.min(range.max, Math.max(range.min, fits)) : fits;
  }
  const width = round2(content.width * scale);
  const height = round2(content.height * scale);
  const sheetW = Math.round(
    Math.max(
      arrangement.sheet.width,
      width + floor.left + floor.right,
      options.minSheet?.width ?? 0,
    ),
  );
  const sheetH = Math.round(
    Math.max(
      arrangement.sheet.height,
      height + floor.top + floor.bottom,
      options.minSheet?.height ?? 0,
    ),
  );
  const roomX = sheetW - width;
  const roomY = sheetH - height;
  const x = Math.min(
    Math.max(Math.round(arrangement.alignX * roomX), floor.left),
    Math.max(floor.left, Math.floor(roomX - floor.right)),
  );
  const y = Math.min(
    Math.max(Math.round(arrangement.alignY * roomY), floor.top),
    Math.max(floor.top, Math.floor(roomY - floor.bottom)),
  );
  return {
    sheet: { width: sheetW, height: sheetH },
    frame: { x: Math.max(0, x), y: Math.max(0, y), width, height },
    scale,
  };
}

/** Whether the page's own content may be scaled: a PDF page's, not a paper page's. */
export function resizableFrame(page: Pick<Page, "backdrop">): boolean {
  return page.backdrop.kind === "pdf";
}

/** Which side of the frame an element lies on, along one axis. */
type Band = "before" | "within" | "after";

function bandOf(at: number, from: number, to: number): Band {
  return at < from ? "before" : at > to ? "after" : "within";
}

/** The centre of what an element covers, page px; null where it covers nothing. */
function centreOf(kind: Parameters<typeof spanOf>[0], element: unknown): [number, number] | null {
  const span = spanOf(kind, element);
  return span ? [(span.minX + span.maxX) / 2, (span.minY + span.maxY) / 2] : null;
}

/**
 * Where everything on `page` lies against its frame: on the slide (its centre
 * inside the frame: it scales and moves with the frame) or in the margin,
 * on which side of the frame in each axis (it keeps its place against the
 * sheet's edge it is nearest).
 */
export interface Bands {
  x: Band;
  y: Band;
}

export function bandsOf(frame: Box, at: [number, number]): Bands {
  return {
    x: bandOf(at[0], frame.x, frame.x + frame.width),
    y: bandOf(at[1], frame.y, frame.y + frame.height),
  };
}

/** Whether `bands` is the slide itself. */
export const onSlide = (bands: Bands): boolean => bands.x === "within" && bands.y === "within";

/**
 * The narrowest margins that keep what is written in them: what lies left of
 * the frame (by its centre) keeps its place against the sheet's left edge, so
 * the left margin is at least as wide as that reaches; what lies right of the
 * frame keeps its distance from the frame's right edge, so the right margin is
 * at least how far it reaches past it; likewise above and below. Page px,
 * rounded up, zero where nothing is.
 */
export function arrangeFloor(page: Page): PageMargin {
  const frame = pdfFrameOf(page.backdrop, page.geometry);
  const floor = { left: 0, right: 0, top: 0, bottom: 0 };
  const right = frame.x + frame.width;
  const foot = frame.y + frame.height;
  for (const kind of KINDS) {
    for (const element of listOf(page, kind)) {
      const span = spanOf(kind, element);
      const at = centreOf(kind, element);
      if (!span || !at) continue;
      const bands = bandsOf(frame, at);
      if (bands.x === "before") floor.left = Math.max(floor.left, Math.ceil(span.maxX));
      if (bands.x === "after") floor.right = Math.max(floor.right, Math.ceil(span.maxX - right));
      if (bands.y === "before") floor.top = Math.max(floor.top, Math.ceil(span.maxY));
      if (bands.y === "after") {
        const end = Math.min(span.maxY, page.geometry.height);
        floor.bottom = Math.max(floor.bottom, Math.ceil(end - foot));
      }
    }
  }
  return floor;
}

/**
 * The smallest sheet that keeps what lies across the frame whole: a note
 * below or above the slide (its centre within the frame's width) follows the
 * frame along x and is as wide as it is, one beside the slide as tall as it is.
 * Page px, rounded up; 0 where nothing lies so.
 */
export function arrangeMinSheet(page: Page): Size {
  const frame = pdfFrameOf(page.backdrop, page.geometry);
  const min = { width: 0, height: 0 };
  for (const kind of KINDS) {
    for (const element of listOf(page, kind)) {
      const span = spanOf(kind, element);
      const at = centreOf(kind, element);
      if (!span || !at) continue;
      const bands = bandsOf(frame, at);
      if (onSlide(bands)) continue;
      if (bands.x === "within") min.width = Math.max(min.width, Math.ceil(span.maxX - span.minX));
      if (bands.y === "within") min.height = Math.max(min.height, Math.ceil(span.maxY - span.minY));
    }
  }
  return min;
}

/**
 * How far an element in the margin (not on the slide) moves when the frame
 * goes from `old` to `next` on a sheet of `sheet`: with the frame along an
 * axis it lies within the frame's span, with the frame's far edge when it lies
 * beyond it, not at all before it. Kept whole on the sheet: it is never moved
 * past an edge ({@link arrangeMinSheet} keeps the sheet wide enough).
 */
export function marginShift(
  bands: Bands,
  span: { minX: number; maxX: number; minY: number; maxY: number },
  old: Box,
  next: Box,
  sheet: Size,
): { dx: number; dy: number } {
  const along = (
    band: Band,
    oldStart: number,
    oldEnd: number,
    nextStart: number,
    nextEnd: number,
  ): number =>
    band === "before" ? 0 : band === "within" ? nextStart - oldStart : nextEnd - oldEnd;
  const dx = along(bands.x, old.x, old.x + old.width, next.x, next.x + next.width);
  const dy = along(bands.y, old.y, old.y + old.height, next.y, next.y + next.height);
  const keep = (d: number, lo: number, hi: number, extent: number): number =>
    Math.max(-lo, Math.min(extent - hi, d));
  return {
    dx: keep(dx, span.minX, span.maxX, sheet.width),
    dy: keep(dy, span.minY, span.maxY, sheet.height),
  };
}

/** How far the page's text boxes allow its slide to be scaled; null for none, or a paper page. */
export function slideScaleRange(page: Page): ScaleRange | null {
  const frame = pdfFrameOf(page.backdrop, page.geometry);
  const boxes = page.textBoxes.filter((box) => {
    const at = centreOf("textBoxes", box);
    return at !== null && onSlide(bandsOf(frame, at));
  });
  if (boxes.length === 0) return null;
  return textScaleRange(boxes);
}

/**
 * The page's own PDF or paper without its margins, for the editor's preview:
 * the margin paper's pitch is kept (`marginSpacing`), so the room's lines in
 * the preview are the ones Done makes.
 */
export function arrangeBackdrop(page: Page): Backdrop {
  const bare = withoutMargins(page).backdrop;
  const pitch = marginSpacingOf(page);
  return pitch === undefined ? bare : { ...bare, marginSpacing: pitch };
}

/** The arrangement `page` has now, for opening the editor on it. */
export function arrangementOf(page: Page): PageArrangement {
  const frame = pdfFrameOf(page.backdrop, page.geometry);
  return arrangementFrom(page.geometry, frame);
}

/**
 * What the editor opens on for `page`: its arrangement where it has one; a
 * PDF page with no room yet opens as an import does, on an A4-shaped sheet
 * as wide as the page with the PDF at the top, so the sheet around it shows
 * at once and its edges can be taken (Joost, 2026-12-06: "the default view
 * should already have the page engulfing the pdf").
 */
export function openingArrangement(page: Page): PageArrangement {
  if (page.backdrop.kind !== "pdf" || page.backdrop.frame) return arrangementOf(page);
  const a4 = sizeGeometry(PAGE_SIZES[0].id, false);
  const width = page.geometry.width;
  return defaultArrangement({ width, height: (width * a4.height) / a4.width });
}

/** What {@link arrangePage} makes of a page. */
export interface ArrangedPage {
  geometry: PageGeometry;
  frame: Box;
  /** The slide's scale: its new frame width over the old; 1 for a paper page. */
  scale: number;
}

/**
 * The sheet and frame `arrangement` gives `page`: the same sheet size on every
 * page, the frame placed by the same share of its width and the same relative
 * position, each page keeping its own aspect; margins never narrower than what
 * is written in them ({@link arrangeFloor}).
 */
export function arrangePage(page: Page, arrangement: PageArrangement): ArrangedPage {
  const old = pdfFrameOf(page.backdrop, page.geometry);
  const placed = placeFrame({ width: old.width, height: old.height }, arrangement, {
    resizable: resizableFrame(page),
    floor: arrangeFloor(page),
    minSheet: arrangeMinSheet(page),
    range: resizableFrame(page) ? slideScaleRange(page) : null,
  });
  return {
    geometry: { ...page.geometry, ...placed.sheet },
    frame: placed.frame,
    scale: placed.scale,
  };
}

/**
 * A new page's size and backdrop with `arrangement` applied to its own
 * `geometry`: the PDF or paper in a frame on the sheet, `paper` in the room.
 * A PDF page's frame is scaled to the arrangement's share of the sheet.
 */
export function withArrangement<T extends Backdrop>(
  geometry: PageGeometry,
  backdrop: T,
  arrangement: PageArrangement,
  paper: MarginPaperChoice,
): { geometry: PageGeometry; backdrop: T } {
  const placed = placeFrame({ width: geometry.width, height: geometry.height }, arrangement, {
    resizable: backdrop.kind === "pdf",
  });
  const { marginPaper: _paper, marginSpacing: _spacing, ...rest } = backdrop;
  return {
    geometry: { ...geometry, ...placed.sheet },
    backdrop: {
      ...rest,
      frame: placed.frame,
      ...(backdrop.kind === "pdf" && placed.scale !== 1 ? { sheet: true as const } : {}),
      ...(paper !== "plain" ? { marginPaper: paper } : {}),
    } as T,
  };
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
  /** The paper a preset room is ruled with (an arranged room has its own); default lined. */
  paper?: MarginPaperChoice,
): { geometry: PageGeometry; backdrop: T } {
  return typeof room === "string"
    ? withNotesRoom(geometry, backdrop, room, paper)
    : withArrangement(geometry, backdrop, room.arrangement, room.paper);
}
