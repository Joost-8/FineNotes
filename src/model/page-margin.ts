/**
 * A page's margin: room to write beside or below its PDF or paper. The page
 * grows to the left, the right, both, or downward by paper of its own (plain,
 * lined, grid or dotted: {@link MarginPaper}), and its own PDF or paper keeps
 * its size and place in a frame ({@link Backdrop.frame}), so it is not
 * stretched or re-fitted to the bigger page. Room below is what a slide deck
 * takes notes in (discussion #383). A margin on the left moves
 * everything on the page right by as much, so ink stays on the words it was
 * written over.
 *
 * Widths, the room below's too, are a share of the frame's width (what the
 * page was before), so one share means the same on every page of a slide
 * deck.
 *
 * A margin never cuts ink off: it is never narrower than what is written in
 * it ({@link marginFloor}).
 *
 * PURE: no DOM.
 */

import type { Command } from "./commands";
import type {
  Backdrop,
  InkDocument,
  MarginPaper,
  Page,
  PageGeometry,
  PdfFrame,
  Ruling,
  SyntheticBackdrop,
} from "./document";
import { POINT_STRIDE, pdfFrameOf } from "./document";
import { TranslateElements } from "./selection-commands";
import { t } from "../i18n/translate";

/** A page's margin on each side of its frame, page px. */
export interface PageMargin {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Which of the popover's choices a margin is. "custom": any other shape
 * (room above the frame, or room below together with room beside it, as the
 * page arrangement makes); the popover selects no side for it.
 */
export type MarginSide = "none" | "left" | "right" | "both" | "below" | "custom";

/** Which pages a choice in the Margin popover reaches. */
export type MarginScope = "page" | "pdf" | "all";

/** The paper a margin is drawn on: Plain (no lines) or one of {@link MarginPaper}. */
export type MarginPaperChoice = "plain" | MarginPaper;

export const MARGIN_PAPERS: readonly MarginPaperChoice[] = ["plain", "lined", "grid", "dotted"];

/** The ruling each margin paper is drawn with. */
const MARGIN_RULING: Record<MarginPaper, Ruling> = {
  lined: "ruled-wide",
  grid: "squared",
  dotted: "dotted",
};

/**
 * The margin paper that goes with a notebook paper chosen in the New notebook
 * dialog: lined papers give lined, squared give grid, dotted gives dotted,
 * anything else (blank, planners, music) plain.
 */
export function paperForRuling(ruling: Ruling): MarginPaperChoice {
  if (ruling === "squared" || ruling === "grid") return "grid";
  if (ruling === "dotted") return "dotted";
  if (ruling === "lined" || ruling === "ruled-narrow" || ruling === "ruled-wide") return "lined";
  return "plain";
}

/** The margin slider's range and start, in % of the frame's width. */
export const MARGIN_MIN_PERCENT = 10;
export const MARGIN_MAX_PERCENT = 100;
export const MARGIN_DEFAULT_PERCENT = 33;

export const NO_MARGIN: PageMargin = { left: 0, right: 0, top: 0, bottom: 0 };

/** The width of the page's own PDF or paper: the page before any margin. */
export function frameWidth(page: Page): number {
  return pdfFrameOf(page.backdrop, page.geometry).width;
}

/** How much margin `page` has now on each side, page px. */
export function marginOf(page: Page): PageMargin {
  const frame = page.backdrop.frame;
  if (!frame) return NO_MARGIN;
  return {
    left: Math.max(0, frame.x),
    right: Math.max(0, page.geometry.width - frame.x - frame.width),
    top: Math.max(0, frame.y),
    bottom: Math.max(0, page.geometry.height - frame.y - frame.height),
  };
}

/** Which sides have a margin: one of the popover's five shapes, else "custom". */
export function marginSideOf(margin: PageMargin): MarginSide {
  const { left, right, top, bottom } = margin;
  if (top > 0) return "custom";
  if (bottom > 0) return left === 0 && right === 0 ? "below" : "custom";
  if (left > 0 && right > 0) return "both";
  if (left > 0) return "left";
  if (right > 0) return "right";
  return "none";
}

/** A margin as a share of `page`'s frame width, %, rounded: the widest side when they differ. */
export function marginPercentOf(page: Page): number {
  const { left, right, top, bottom } = marginOf(page);
  const width = frameWidth(page);
  if (!(width > 0)) return 0;
  return Math.round((Math.max(left, right, top, bottom) / width) * 100);
}

/** The margin `side` at `percent` of `page`'s frame, page px. */
export function marginFor(page: Page, side: MarginSide, percent: number): PageMargin {
  const px = Math.round((frameWidth(page) * percent) / 100);
  return {
    left: side === "left" || side === "both" ? px : 0,
    right: side === "right" || side === "both" ? px : 0,
    top: 0,
    bottom: side === "below" ? px : 0,
  };
}

/**
 * The room below, as a share of a frame `width` x `height`, that makes the
 * page A4-shaped (portrait): 85 % under a 16:9 slide, 66 % under a 4:3 one.
 * Null when that share is outside the slider's range (a frame already about
 * as tall as A4, or taller).
 */
export function a4BelowPercent(width: number, height: number): number | null {
  if (!(width > 0) || !(height > 0)) return null;
  const percent = Math.round((Math.SQRT2 - height / width) * 100);
  return percent >= MARGIN_MIN_PERCENT && percent <= MARGIN_MAX_PERCENT ? percent : null;
}

/** Room to write notes in, chosen when a PDF's pages are imported (discussion #383). */
export type NotesRoom = "none" | "beside" | "below";

export const NOTES_ROOMS: readonly NotesRoom[] = ["none", "beside", "below"];

/**
 * The margin `room` gives a page `width` x `height`, page px. Below: as
 * tall as makes the page A4-shaped, or the default share where it is
 * already that tall. Beside: on the right, as wide as the page itself for
 * an upright page (a worksheet on a landscape sheet), else the default.
 */
export function notesRoomMargin(width: number, height: number, room: NotesRoom): PageMargin {
  if (room === "none" || !(width > 0) || !(height > 0)) return NO_MARGIN;
  const share =
    room === "below"
      ? (a4BelowPercent(width, height) ?? MARGIN_DEFAULT_PERCENT)
      : height > width
        ? MARGIN_MAX_PERCENT
        : MARGIN_DEFAULT_PERCENT;
  const px = Math.round((width * share) / 100);
  return room === "below"
    ? { left: 0, right: 0, top: 0, bottom: px }
    : { left: 0, right: px, top: 0, bottom: 0 };
}

/**
 * A new page's size and backdrop with `room` for notes: its PDF or paper
 * kept in a frame at the top left, lined paper in the room. Unchanged for
 * "none".
 */
export function withNotesRoom<T extends Backdrop>(
  geometry: PageGeometry,
  backdrop: T,
  room: NotesRoom,
  paper: MarginPaperChoice = "lined",
): { geometry: PageGeometry; backdrop: T } {
  const margin = notesRoomMargin(geometry.width, geometry.height, room);
  if (margin.right === 0 && margin.bottom === 0) return { geometry, backdrop };
  return {
    geometry: {
      ...geometry,
      width: geometry.width + margin.right,
      height: geometry.height + margin.bottom,
    },
    backdrop: {
      ...backdrop,
      frame: { x: 0, y: 0, width: geometry.width, height: geometry.height },
      ...(paper !== "plain" ? { marginPaper: paper } : {}),
    },
  };
}

/**
 * The sides that must keep a margin for what is written in them, and the
 * narrowest share, %: `percent` for a side margin, `belowPercent` for the
 * room below and `topPercent` for the room above, each from its own ink only.
 */
export interface MarginFloor {
  left: boolean;
  right: boolean;
  /** Ink above the frame. */
  top: boolean;
  bottom: boolean;
  percent: number;
  belowPercent: number;
  /** The narrowest room above the frame, % of its width. */
  topPercent: number;
}

/** What the ink on `pages` allows the Margin popover: {@link MarginFloor}, `floorOf` each page's. */
export function floorOfPages(
  pages: readonly Page[],
  floorOf: (page: Page) => PageMargin = marginFloor,
): MarginFloor {
  const floor: MarginFloor = {
    left: false,
    right: false,
    top: false,
    bottom: false,
    percent: 0,
    belowPercent: 0,
    topPercent: 0,
  };
  for (const page of pages) {
    const f = floorOf(page);
    const width = frameWidth(page);
    floor.left ||= f.left > 0;
    floor.right ||= f.right > 0;
    floor.top ||= f.top > 0;
    floor.bottom ||= f.bottom > 0;
    if (width > 0) {
      const share = (px: number): number => Math.ceil((px / width) * 100);
      floor.percent = Math.max(floor.percent, share(Math.max(f.left, f.right)));
      floor.belowPercent = Math.max(floor.belowPercent, share(f.bottom));
      floor.topPercent = Math.max(floor.topPercent, share(f.top));
    }
  }
  return floor;
}

/**
 * The narrowest margin that keeps everything on `page` on it: how far its
 * ink, pictures, text boxes, tables and graphs reach past the frame on each
 * side, above it and below it, page px, rounded up. Zero where nothing reaches.
 * Below, only what is on the page counts: ink running past its foot over a
 * join (`canvas/mirrors.ts`) belongs to the next page, not to room below.
 */
export function marginFloor(page: Page): PageMargin {
  const frame = pdfFrameOf(page.backdrop, page.geometry);
  const edges = contentEdges(page);
  if (!edges) return NO_MARGIN;
  const foot = Math.min(edges.maxY, page.geometry.height);
  return {
    left: Math.max(0, Math.ceil(frame.x - edges.minX)),
    right: Math.max(0, Math.ceil(edges.maxX - (frame.x + frame.width))),
    top: Math.max(0, Math.ceil(frame.y - edges.minY)),
    bottom: Math.max(0, Math.ceil(foot - (frame.y + frame.height))),
  };
}

/** What a page holds, each kind of element by its list. */
export type Kind = "strokes" | "images" | "textBoxes" | "tables" | "graphs" | "equations";
export const KINDS: readonly Kind[] = [
  "strokes",
  "images",
  "textBoxes",
  "tables",
  "graphs",
  "equations",
];

/** What an element covers, page px. */
export interface Span {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * A text box's height when it grows with its text, page px: generous, as
 * `canvas/mirrors.ts` estimates it, wrapping each paragraph at its width.
 */
function textBoxHeight(box: Page["textBoxes"][number]): number {
  if (typeof box.h === "number" && box.h > 0) return box.h;
  const line = box.fontSize * (box.lineHeight ?? 1.4) * 1.2;
  let lines = 0;
  for (const paragraph of (box.text ?? "").split("\n")) {
    const wide = paragraph.length * box.fontSize * 0.62;
    lines += Math.max(1, Math.ceil(wide / Math.max(1, box.w)));
  }
  return Math.max(line, lines * line) + 2 * (box.padding ?? 0) + 16;
}

/** The box an element covers, page px; null for nothing. */
export function spanOf(kind: Kind, element: unknown): Span | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const take = (x0: number, x1: number, y0: number, y1: number): void => {
    if (![x0, x1, y0, y1].every(Number.isFinite)) return;
    minX = Math.min(minX, x0);
    maxX = Math.max(maxX, x1);
    minY = Math.min(minY, y0);
    maxY = Math.max(maxY, y1);
  };
  if (kind === "strokes") {
    const stroke = element as Page["strokes"][number];
    const reach = stroke.size / 2;
    const pts = stroke.pts;
    const usable = pts.length - (pts.length % POINT_STRIDE);
    for (let i = 0; i < usable; i += POINT_STRIDE) {
      take(pts[i] - reach, pts[i] + reach, pts[i + 1] - reach, pts[i + 1] + reach);
    }
  } else if (kind === "images") {
    const image = element as Page["images"][number];
    // `rotation` is in radians (`ImageElement.rotation`).
    const turn = image.rotation ?? 0;
    const cos = Math.abs(Math.cos(turn));
    const sin = Math.abs(Math.sin(turn));
    const halfW = (image.w * cos + image.h * sin) / 2;
    const halfH = (image.w * sin + image.h * cos) / 2;
    const cx = image.x + image.w / 2;
    const cy = image.y + image.h / 2;
    take(cx - halfW, cx + halfW, cy - halfH, cy + halfH);
  } else if (kind === "textBoxes") {
    const box = element as Page["textBoxes"][number];
    take(box.x, box.x + box.w, box.y, box.y + textBoxHeight(box));
  } else if (kind === "tables") {
    const table = element as NonNullable<Page["tables"]>[number];
    const sum = (list: readonly number[]): number => list.reduce((total, n) => total + n, 0);
    take(table.x, table.x + sum(table.cols), table.y, table.y + sum(table.rows));
  } else {
    // A graph or an equation: a frame.
    const graph = element as NonNullable<Page["graphs"]>[number];
    take(graph.x, graph.x + graph.w, graph.y, graph.y + graph.h);
  }
  return Number.isFinite(minX) ? { minX, maxX, minY, maxY } : null;
}

export function listOf(page: Page, kind: Kind): readonly unknown[] {
  return (page[kind] as readonly unknown[] | undefined) ?? [];
}

/** The box everything on the page covers, or null for an empty page. */
function contentEdges(page: Page): Span | null {
  let edges: Span | null = null;
  for (const kind of KINDS) {
    for (const element of listOf(page, kind)) {
      const span = spanOf(kind, element);
      if (!span) continue;
      edges = edges
        ? {
            minX: Math.min(edges.minX, span.minX),
            maxX: Math.max(edges.maxX, span.maxX),
            minY: Math.min(edges.minY, span.minY),
            maxY: Math.max(edges.maxY, span.maxY),
          }
        : span;
    }
  }
  return edges;
}

/**
 * Whether `span` lies wholly in what narrowing `page`'s margin to `next`
 * cuts away: left of the new left edge, right of the new right edge, above
 * the new top edge, or below the new foot.
 */
function cutAway(page: Page, next: PageMargin, span: Span): boolean {
  const old = marginOf(page);
  const leftCut = old.left - next.left;
  const rightCut = old.right - next.right;
  const topCut = old.top - next.top;
  const bottomCut = old.bottom - next.bottom;
  return (
    (leftCut > 0 && span.maxX <= leftCut) ||
    (topCut > 0 && span.maxY <= topCut) ||
    (rightCut > 0 && span.minX >= page.geometry.width - rightCut) ||
    (bottomCut > 0 && span.minY >= page.geometry.height - bottomCut)
  );
}

/**
 * How many things (strokes, pictures, text boxes, tables, graphs) lie wholly
 * in the part of `page`'s margin that narrowing it to `next` takes away:
 * what closing it would delete. Something that reaches onto the rest of the
 * page is not counted, and stays.
 */
export function contentCutBy(page: Page, next: PageMargin): number {
  let count = 0;
  for (const kind of KINDS) {
    for (const element of listOf(page, kind)) {
      const span = spanOf(kind, element);
      if (span && cutAway(page, next, span)) count++;
    }
  }
  return count;
}

/** The margin asked for, never narrower than {@link marginFloor}. */
export function keepContent(page: Page, margin: PageMargin): PageMargin {
  const floor = marginFloor(page);
  return {
    left: Math.max(margin.left, floor.left),
    right: Math.max(margin.right, floor.right),
    top: Math.max(margin.top, floor.top),
    bottom: Math.max(margin.bottom, floor.bottom),
  };
}

/** The ruling a margin paper is drawn with; null for plain. */
export function marginRuling(paper: MarginPaperChoice): Ruling | null {
  return paper === "plain" ? null : MARGIN_RULING[paper];
}

/** The page's margin paper. */
export function marginPaperOf(page: Page): MarginPaperChoice {
  return page.backdrop.marginPaper ?? "plain";
}

/**
 * The paper to draw in the margins, or null for plain paper (nothing to
 * draw: the page is filled with its paper colour already). A paper page's
 * colour goes with it, so its margin is the same sheet.
 */
export function marginBackdrop(page: Page): SyntheticBackdrop | null {
  const paper = page.backdrop.marginPaper;
  if (!paper || !page.backdrop.frame) return null;
  const colour = page.backdrop.kind !== "pdf" ? page.backdrop.paperColor : undefined;
  const spacing = marginSpacingOf(page);
  return {
    kind: MARGIN_RULING[paper],
    ...(colour ? { paperColor: colour } : {}),
    ...(spacing !== undefined ? { spacing } : {}),
  };
}

/**
 * The margin's own pitch, page px, when one was set in the Margin popover;
 * undefined when the margin follows the page (`canvas/margin-paper.ts`).
 */
export function marginSpacingOf(page: Page): number | undefined {
  const spacing = page.backdrop.marginSpacing;
  return page.backdrop.marginPaper && typeof spacing === "number" && spacing > 0
    ? spacing
    : undefined;
}

/** A pitch as stored: two decimals of a page px, positive; undefined for none or nonsense. */
function pitchOf(spacing: number | null | undefined): number | undefined {
  if (typeof spacing !== "number" || !Number.isFinite(spacing) || spacing <= 0) return undefined;
  return Math.round(spacing * 100) / 100;
}

/**
 * The margins of `page` as rectangles, page px, left first, the room below
 * last: none without a margin. Side strips run the page's full height; the
 * room above and the room below run between them, so no paper is drawn twice.
 */
export function marginStrips(page: Page): PdfFrame[] {
  const { left, right, top, bottom } = marginOf(page);
  const height = page.geometry.height;
  const strips: PdfFrame[] = [];
  if (left > 0) strips.push({ x: 0, y: 0, width: left, height });
  if (right > 0) strips.push({ x: page.geometry.width - right, y: 0, width: right, height });
  const width = page.geometry.width - left - right;
  if (top > 0 && width > 0) strips.push({ x: left, y: 0, width, height: top });
  if (bottom > 0) {
    if (width > 0) strips.push({ x: left, y: height - bottom, width, height: bottom });
  }
  return strips;
}

/** Whether anything on `page` reaches into its margin. */
export function marginHasContent(page: Page): boolean {
  const floor = marginFloor(page);
  return floor.left > 0 || floor.right > 0 || floor.top > 0 || floor.bottom > 0;
}

/** Whether `page` has a margin at all. */
export function hasMargin(page: Page): boolean {
  const { left, right, top, bottom } = marginOf(page);
  return left > 0 || right > 0 || top > 0 || bottom > 0;
}

/**
 * `page` as it was before its margins, for an export: a copy, its margins
 * closed and what lay wholly in them left out ({@link SetPageMargin} with
 * `dropContent`). The page itself is not touched.
 */
export function withoutMargins(page: Page): Page {
  if (!hasMargin(page)) return page;
  const copy = structuredClone(page);
  const doc = { pages: [copy] } as unknown as InkDocument;
  new SetPageMargin([{ page: copy, margin: NO_MARGIN }], true).apply(doc);
  return copy;
}

/** Less than this apart, page px, two margins are the same, and one is none: rounding. */
export const MARGIN_HAIR = 1;

/**
 * Whether all `page` has beside its import is what a change of size leaves
 * (FineNotes#606): even, plain strips along one axis of a page whose size
 * the user chose. No margin to write in, so new paper fills the whole page
 * and the page can be rotated.
 */
export function hasOnlyStrips(page: Page): boolean {
  const { frame, sheet, marginPaper } = page.backdrop;
  if (!frame || sheet !== true || marginPaper) return false;
  const { left, right, top, bottom } = marginOf(page);
  return (
    Math.abs(left - right) < MARGIN_HAIR &&
    Math.abs(top - bottom) < MARGIN_HAIR &&
    Math.min(left, top) < MARGIN_HAIR
  );
}

/** The page as it was before any margin: what a new page after it takes. */
export function unmarginedGeometry(page: Page, frameOnly = false): PageGeometry {
  const frame = page.backdrop.frame;
  if (!frame) return page.geometry;
  // A frame the arrange editor scaled: the sheet is what the user chose (the
  // page as exported without margins, `frameOnly`, is the frame itself).
  if (!frameOnly && (page.backdrop as { sheet?: true }).sheet) return page.geometry;
  return { ...page.geometry, width: frame.width, height: frame.height };
}

/** A backdrop without its margin (frame and margin paper): for a new page made from it. */
export function withoutFrame<T extends Backdrop>(backdrop: T): T {
  if (
    !backdrop.frame &&
    !backdrop.marginPaper &&
    backdrop.marginSpacing === undefined &&
    !("sheet" in backdrop)
  ) {
    return backdrop;
  }
  const {
    frame: _frame,
    marginPaper: _paper,
    marginSpacing: _spacing,
    sheet: _sheet,
    ...rest
  } = backdrop;
  return rest as T;
}

/**
 * Give each page the margin asked for, as one step: one undo takes every
 * page back. The margin is kept at least as wide as what is written in it.
 */
export class SetPageMargin implements Command {
  readonly label = t("surface.command.margin");
  /** A wider page re-fits the view: stay on the page being read. */
  readonly keepsReading = true;
  private done: Array<{
    page: Page;
    geometry: PageGeometry;
    backdrop: Backdrop;
    comments: Array<[number, number]>;
    sections: Array<[number, number]>;
    regions: Array<[number, number]>;
    moved: TranslateElements | null;
    lists: Partial<Record<Kind, unknown[]>> | null;
  }> = [];

  /**
   * `paper`: the margin's paper; absent keeps the one the page has.
   * `spacing`: the margin paper's own pitch, page px (kept to two decimals);
   * `null` lets it follow the page again; absent keeps what the page has.
   * Plain paper, or no margin, keeps no pitch.
   */
  constructor(
    private readonly targets: ReadonlyArray<{
      page: Page;
      margin: PageMargin;
      paper?: MarginPaperChoice;
      spacing?: number | null;
    }>,
    /**
     * Narrow the margins even past what is written in them, deleting what
     * lies wholly in the part taken away (`contentCutBy`); something that
     * reaches onto the rest of the page stays, cut off at its edge. Without
     * it the margin is kept as wide as its content.
     */
    private readonly dropContent = false,
  ) {}

  /** The page's id when the step changes one page, so undo shows it. */
  get pageId(): string | undefined {
    return this.targets.length === 1 ? this.targets[0].page.id : undefined;
  }

  apply(doc: InkDocument): void {
    this.done = [];
    for (const { page, margin, paper, spacing } of this.targets) {
      // By identity, like the other page commands: ids can repeat within a file.
      if (!doc.pages.includes(page)) continue;
      const next = this.dropContent ? margin : keepContent(page, margin);
      const old = marginOf(page);
      const none = next.left === 0 && next.right === 0 && next.top === 0 && next.bottom === 0;
      // No margin, no margin paper: it is chosen again with the next margin.
      const nextPaper = none ? "plain" : (paper ?? marginPaperOf(page));
      const nextSpacing =
        nextPaper === "plain"
          ? undefined
          : pitchOf(spacing === undefined ? marginSpacingOf(page) : spacing);
      if (
        next.left === old.left &&
        next.right === old.right &&
        next.top === old.top &&
        next.bottom === old.bottom &&
        nextPaper === marginPaperOf(page) &&
        nextSpacing === marginSpacingOf(page)
      )
        continue;
      const record = {
        page,
        geometry: page.geometry,
        backdrop: page.backdrop,
        comments: (page.comments ?? []).map((comment): [number, number] => [comment.x, comment.y]),
        sections: (page.sections ?? []).map((section): [number, number] => [section.x, section.y]),
        regions: (page.regions ?? []).map((region): [number, number] => [region.x, region.y]),
        moved: null as TranslateElements | null,
        lists: null as Partial<Record<Kind, unknown[]>> | null,
      };
      if (this.dropContent && contentCutBy(page, next) > 0) {
        // Each list as it was, so undo puts every element back in its place.
        const lists: Partial<Record<Kind, unknown[]>> = {};
        for (const kind of KINDS) {
          const list = page[kind] as unknown[] | undefined;
          if (!list) continue;
          lists[kind] = list;
          const kept = list.filter((element) => {
            const span = spanOf(kind, element);
            return !span || !cutAway(page, next, span);
          });
          (page as unknown as Record<Kind, unknown[]>)[kind] = kept;
        }
        record.lists = lists;
      }
      const frame = pdfFrameOf(page.backdrop, page.geometry);
      const width = frame.width;
      // With no margin left, the frame fills the page again.
      if (none) {
        page.backdrop = withoutFrame(page.backdrop);
      } else {
        // The margins are the popover's now, not the arranged sheet: the page is no sheet any more.
        const {
          marginPaper: _paper,
          marginSpacing: _spacing,
          sheet: _sheet,
          ...rest
        } = page.backdrop;
        page.backdrop = {
          ...rest,
          frame: { ...frame, x: next.left, y: next.top },
          ...(nextPaper !== "plain" ? { marginPaper: nextPaper } : {}),
          ...(nextSpacing !== undefined ? { marginSpacing: nextSpacing } : {}),
        };
      }
      page.geometry = {
        ...page.geometry,
        width: next.left + width + next.right,
        height: next.top + frame.height + next.bottom,
      };
      const dx = next.left - old.left;
      const dy = next.top - old.top;
      if (dx !== 0 || dy !== 0) {
        record.moved = new TranslateElements(
          page.id,
          {
            strokes: [...page.strokes],
            images: [...page.images],
            textBoxes: [...page.textBoxes],
            tables: [...(page.tables ?? [])],
            graphs: [...(page.graphs ?? [])],
            equations: [...(page.equations ?? [])],
          },
          dx,
          dy,
        );
        record.moved.apply(doc);
        for (const comment of page.comments ?? []) {
          comment.x += dx;
          comment.y += dy;
        }
        for (const section of page.sections ?? []) {
          section.x += dx;
          section.y += dy;
        }
        for (const region of page.regions ?? []) {
          region.x += dx;
          region.y += dy;
        }
      }
      this.done.push(record);
    }
  }

  invert(doc: InkDocument): void {
    for (let i = this.done.length - 1; i >= 0; i--) {
      const record = this.done[i];
      const { page } = record;
      if (!doc.pages.includes(page)) continue;
      record.moved?.invert(doc);
      if (record.lists) {
        for (const kind of KINDS) {
          const list = record.lists[kind];
          if (list) (page as unknown as Record<Kind, unknown[]>)[kind] = list;
        }
      }
      (page.comments ?? []).forEach((comment, at) => {
        [comment.x, comment.y] = record.comments[at] ?? [comment.x, comment.y];
      });
      (page.sections ?? []).forEach((section, at) => {
        [section.x, section.y] = record.sections[at] ?? [section.x, section.y];
      });
      (page.regions ?? []).forEach((region, at) => {
        [region.x, region.y] = record.regions[at] ?? [region.x, region.y];
      });
      page.geometry = record.geometry;
      page.backdrop = record.backdrop;
    }
    this.done = [];
  }

  /** Whether the last apply changed anything: nothing to keep as a step if not. */
  get changedAny(): boolean {
    return this.done.length > 0;
  }
}
