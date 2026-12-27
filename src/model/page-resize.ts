/**
 * Changing the size of an imported page (FineNotes#606): the page's PDF, scan
 * or picture is kept, and everything on the page is scaled as one to fit the
 * new size: proportions kept, centred, never cropped or stretched. Ink,
 * pictures, text and comments stay on the spot of the import they were on.
 *
 * Where the new size has another shape, the import lies in a frame
 * ({@link Backdrop.frame}) with an even strip of plain paper on two sides,
 * and the page is marked `sheet`: its own size is the one chosen. Those
 * strips are not part of what is scaled the next time ({@link resizeBox}),
 * or a page changed from A4 to landscape and back would come out smaller
 * each time. Ruled margins that are even on both sides cannot be told from
 * such strips: those are kept, and such a page does come out smaller.
 *
 * PURE: no DOM.
 */

import type { Command } from "./commands";
import type {
  Backdrop,
  InkDocument,
  Page,
  PageGeometry,
  ShapeConnector,
  TextBoxElement,
} from "./document";
import { isCoverRuling, pdfFrameOf } from "./document";
import {
  MARGIN_HAIR as HAIR,
  type PageMargin,
  marginFloor,
  marginOf,
  marginSpacingOf,
} from "./page-margin";
import { MAX_CONNECTOR_WIDTH } from "./connectors";
import { isFolded } from "./sticky-notes";
import { ScaleElements, TranslateElements } from "./selection-commands";
import { tableScaleRange } from "./table";
import {
  MAX_BORDER_WIDTH,
  MAX_CORNER_RADIUS,
  MAX_TEXT_PADDING,
  MIN_TEXT_BOX_HEIGHT,
  MIN_TEXT_BOX_WIDTH,
} from "./text-style";
import { t } from "../i18n/translate";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Page point (x, y) goes to (x * k + dx, y * k + dy). */
export interface PageFit {
  k: number;
  dx: number;
  dy: number;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

const sameSize = (a: PageGeometry, b: PageGeometry): boolean =>
  Math.abs(a.width - b.width) < HAIR && Math.abs(a.height - b.height) < HAIR;

/** Whether `page` shows an import (a PDF page, a scan, a picture) that a new size keeps. */
export function isImportedPage(page: Pick<Page, "backdrop" | "board">): boolean {
  return page.backdrop.kind === "pdf" && page.board !== true;
}

/**
 * How far everything on `page` reaches into its margins, page px: what
 * {@link marginFloor} counts, and the points pinned there (comments, section
 * marks, regions).
 */
function reachOf(page: Page, frame: Box): PageMargin {
  const reach = { ...marginFloor(page) };
  const take = (x0: number, y0: number, x1: number, y1: number): void => {
    reach.left = Math.max(reach.left, frame.x - x0);
    reach.top = Math.max(reach.top, frame.y - y0);
    reach.right = Math.max(reach.right, x1 - frame.x - frame.width);
    reach.bottom = Math.max(reach.bottom, y1 - frame.y - frame.height);
  };
  for (const { x, y } of page.comments ?? []) take(x, y, x, y);
  for (const { x, y } of page.sections ?? []) take(x, y, x, y);
  for (const { x, y, w, h } of page.regions ?? []) take(x, y, x + w, y + h);
  return reach;
}

/**
 * The part of `page` a new size is fitted around: the whole page, its margins
 * included, without the even strips an earlier change of size left beside
 * the import (as far as nothing is written in them).
 */
export function resizeBox(page: Page): Box {
  const { width, height } = page.geometry;
  const whole = { x: 0, y: 0, width, height };
  if (!page.backdrop.frame || page.backdrop.sheet !== true) return whole;
  const margin = marginOf(page);
  // A ruled margin is the user's own. Uneven, it is told from the even strips; even, it is not.
  const even =
    Math.abs(margin.left - margin.right) < HAIR && Math.abs(margin.top - margin.bottom) < HAIR;
  if (page.backdrop.marginPaper && even) return whole;
  const reach = reachOf(page, pdfFrameOf(page.backdrop, page.geometry));
  const x = Math.max(0, Math.min(margin.left - reach.left, margin.right - reach.right));
  const y = Math.max(0, Math.min(margin.top - reach.top, margin.bottom - reach.bottom));
  // A change of size leaves strips along one axis only; room on all four sides is the user's own.
  if (x > 0 && y > 0) return whole;
  return { x, y, width: width - 2 * x, height: height - 2 * y };
}

/** Where everything on `page` goes on a page of `size`: scaled to fit, centred. */
export function pageFit(page: Page, size: PageGeometry): PageFit {
  const box = resizeBox(page);
  if (!(box.width > 0 && box.height > 0)) return { k: 1, dx: 0, dy: 0 };
  const k = Math.min(size.width / box.width, size.height / box.height);
  return {
    k,
    dx: (size.width - box.width * k) / 2 - box.x * k,
    dy: (size.height - box.height * k) / 2 - box.y * k,
  };
}

/** `page`'s backdrop on a page of `size`, moved by `fit`; without a frame where it fills the page. */
function fittedBackdrop(
  page: Page,
  size: PageGeometry,
  fit: PageFit,
  /** The pitch the margin's paper is drawn at now, page px. */
  pitch: number | null,
): Backdrop {
  const old = pdfFrameOf(page.backdrop, page.geometry);
  const frame = {
    x: round2(old.x * fit.k + fit.dx),
    y: round2(old.y * fit.k + fit.dy),
    width: round2(old.width * fit.k),
    height: round2(old.height * fit.k),
  };
  const { frame: _frame, sheet: _sheet, marginSpacing: _spacing, ...plain } = page.backdrop;
  const fills =
    Math.abs(frame.x) < HAIR && Math.abs(frame.y) < HAIR && sameSize({ ...frame }, size);
  if (fills) {
    const { marginPaper: _paper, ...bare } = plain;
    return bare;
  }
  return {
    ...plain,
    frame,
    sheet: true,
    // The margin's lines scale with what is written on them.
    ...(plain.marginPaper && pitch !== null ? { marginSpacing: round2(pitch * fit.k) } : {}),
  };
}

/** The command that scales or moves `elements` as `k` and (dx, dy) say: one, so nothing is changed twice. */
function moveBy(
  pageId: string,
  elements: ConstructorParameters<typeof ScaleElements>[1],
  k: number,
  dx: number,
  dy: number,
): Command {
  // The one point a scale with a shift leaves in place is what the scale is about.
  if (Math.abs(1 - k) < 1e-9) return new TranslateElements(pageId, elements, dx, dy);
  return new ScaleElements(pageId, elements, dx / (1 - k), dy / (1 - k), k);
}

interface Done {
  geometry: PageGeometry;
  backdrop: Backdrop;
  steps: Command[];
  paddings: Array<{ box: TextBoxElement; padding: number }>;
  points: Array<{ item: { x: number; y: number }; x: number; y: number }>;
  regions: Array<{ region: Region; was: Region }>;
  connectors: Array<{ connector: ShapeConnector; bends?: number[]; width?: number }>;
}

interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * After `box` was scaled by `k`: keep it as the loader would, and readable.
 * Text stops at its smallest size; its box is then wider than in proportion,
 * so it wraps at the same words, as far as `right` (the edge of the page, or
 * of the note it is on).
 */
function settleText(box: TextBoxElement, was: TextBoxElement, k: number, right: number): void {
  if (box.onShape === undefined && !box.rotation && was.fontSize > 0) {
    const by = box.fontSize / was.fontSize;
    // One decimal of a font size is not a limit reached.
    if (by > k * 1.02) box.w = Math.max(box.w, Math.min(was.w * by, right - box.x));
  }
  if (!box.fit) box.w = Math.max(box.w, Math.min(was.w, MIN_TEXT_BOX_WIDTH));
  if (box.h !== undefined) box.h = Math.max(box.h, MIN_TEXT_BOX_HEIGHT);
  if (box.border && box.border.width > MAX_BORDER_WIDTH) {
    box.border = { ...box.border, width: MAX_BORDER_WIDTH };
  }
  if (box.radius !== undefined) box.radius = Math.min(MAX_CORNER_RADIUS, box.radius);
  // The room inside the box too, or its text would wrap at other words.
  if (box.padding) box.padding = Math.min(MAX_TEXT_PADDING, box.padding * k);
}

/** The size asked for, when it changes `page`; null where it is that size already. */
export function resizeStep(page: Page, size: PageGeometry): PageGeometry | null {
  if (!isImportedPage(page) || !(size.width > 0 && size.height > 0)) return null;
  const { width, height } = page.geometry;
  return width === size.width && height === size.height ? null : size;
}

/**
 * Give an imported page the size `size`, keeping the import: one undo step
 * for the page, its import and everything on it.
 *
 * `pitch`: what the margin's paper is ruled at now (`canvas/margin-paper`'s
 * `marginSpacing`), null without a ruled margin.
 */
export class ResizeImportedPage implements Command {
  readonly label = t("surface.command.changeTemplate");
  /** A resized page re-fits the view: stay on the page being read. */
  readonly keepsReading = true;
  private done: Done | null = null;

  constructor(
    private readonly page: Page,
    private readonly size: PageGeometry,
    private readonly pitch: number | null = null,
  ) {}

  get pageId(): string {
    return this.page.id;
  }

  apply(doc: InkDocument): void {
    this.done = null;
    const { page } = this;
    // By identity, like the other page commands: ids can repeat within a file.
    if (!doc.pages.includes(page)) return;
    const size = resizeStep(page, this.size);
    if (!size) return;
    const fit = pageFit(page, size);
    const { k, dx, dy } = fit;
    const done: Done = {
      geometry: page.geometry,
      backdrop: page.backdrop,
      steps: [],
      paddings: [],
      points: [],
      regions: [],
      connectors: [],
    };
    this.done = done;
    const backdrop = fittedBackdrop(page, size, fit, marginSpacingOf(page) ?? this.pitch);

    // A copy of a neighbour's element over a join is made again from its owner.
    const own = <T extends { join?: string }>(list: readonly T[] | undefined): T[] =>
      (list ?? []).filter((element) => !element.join);
    const boxes = own(page.textBoxes).map((box) => ({ box, was: { ...box } }));
    // A table's text has a smallest size too: a table at it is wider than in
    // proportion, so its cells wrap at the same words, as far as the page goes.
    const tables = own(page.tables).map((table) => {
      const { min, max } = tableScaleRange([table]);
      const wide = table.cols.reduce((sum, w) => sum + w, 0);
      const room = (size.width - (table.x * k + dx)) / wide;
      return { table, by: k < min ? Math.max(k, Math.min(min, room)) : Math.min(max, k) };
    });
    const run = (command: Command): void => {
      command.apply(doc);
      done.steps.push(command);
    };
    // All in one, so what is on a note goes with it, folded or open.
    run(
      moveBy(
        page.id,
        {
          strokes: own(page.strokes),
          images: own(page.images),
          textBoxes: boxes.map(({ box }) => box),
          tables: tables.filter(({ by }) => by === k).map(({ table }) => table),
          graphs: own(page.graphs),
          equations: own(page.equations),
        },
        k,
        dx,
        dy,
      ),
    );
    for (const { table, by } of tables) {
      if (by === k) continue;
      const { x, y } = table;
      const none = { strokes: [], images: [], textBoxes: [] };
      run(moveBy(page.id, { ...none, tables: [table] }, by, x * (k - by) + dx, y * (k - by) + dy));
    }
    for (const { box, was } of boxes) {
      const note = page.images.find((image) => image.sticky && image.id === box.onSticky);
      // A folded note keeps its size, and so does what is on it.
      if (note && isFolded(note)) continue;
      if (box.padding) done.paddings.push({ box, padding: box.padding });
      settleText(box, was, k, note && !note.rotation ? note.x + note.w : size.width);
    }
    for (const item of [...(page.comments ?? []), ...(page.sections ?? [])]) {
      done.points.push({ item, x: item.x, y: item.y });
      item.x = item.x * k + dx;
      item.y = item.y * k + dy;
    }
    for (const region of page.regions ?? []) {
      const { x, y, w, h } = region;
      done.regions.push({ region, was: { x, y, w, h } });
      Object.assign(region, { x: x * k + dx, y: y * k + dy, w: w * k, h: h * k });
    }
    for (const connector of page.connectors ?? []) {
      const { bends, width } = connector;
      if (!bends && width === undefined) continue;
      done.connectors.push({ connector, bends, width });
      if (bends) connector.bends = bends.map((v, i) => v * k + (i % 2 === 0 ? dx : dy));
      if (width !== undefined) connector.width = Math.min(MAX_CONNECTOR_WIDTH, width * k);
    }
    page.backdrop = backdrop;
    page.geometry = { ...page.geometry, width: size.width, height: size.height };
  }

  invert(doc: InkDocument): void {
    const { done, page } = this;
    if (!done || !doc.pages.includes(page)) return;
    page.geometry = done.geometry;
    page.backdrop = done.backdrop;
    for (const { connector, bends, width } of done.connectors) {
      if (bends) connector.bends = bends;
      if (width !== undefined) connector.width = width;
    }
    for (const { region, was } of done.regions) Object.assign(region, was);
    for (const { item, x, y } of done.points) {
      item.x = x;
      item.y = y;
    }
    for (const { box, padding } of done.paddings) box.padding = padding;
    for (let i = done.steps.length - 1; i >= 0; i--) done.steps[i].invert(doc);
    this.done = null;
  }
}

/** Whether `page` counts for the notebook's page size: not a board, nor a cover. */
function isSizedPage(page: Page): boolean {
  return (
    page.board !== true && (page.backdrop.kind === "pdf" || !isCoverRuling(page.backdrop.kind))
  );
}

/**
 * The size most of the notebook's other pages have ("Same as other pages"):
 * more than half of them, so a second odd page does not hide it. Null where
 * there is none, or `page` has it already.
 */
export function otherPagesSize(pages: readonly Page[], page: Page): PageGeometry | null {
  const others = pages.filter((other) => other !== page && isSizedPage(other));
  const size = others.find(
    ({ geometry }) =>
      others.filter((other) => sameSize(other.geometry, geometry)).length * 2 > others.length,
  )?.geometry;
  if (!size || sameSize(size, page.geometry)) return null;
  return { width: size.width, height: size.height };
}
