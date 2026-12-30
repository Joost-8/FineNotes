/**
 * Rotate page (FineNotes#387): a page turned a quarter turn clockwise, with
 * everything on it. A slide that came in sideways is turned upright here,
 * not in another app and imported again.
 *
 * The page's width and height swap. Its paper or PDF page is not changed:
 * the backdrop records how far it is turned (`Backdrop.turn`), and the
 * painter, the PDF text and the export turn it as they draw it, so the
 * PDF's rasters and text are the ones the page always had. Ink, pictures and
 * text boxes turn with the page as a lasso turn would turn them
 * (`ReorientElements`); tables, graphs and equations keep upright, moved
 * with their middles, as under a lasso turn. Comments, contents markers,
 * named regions and the sides arrows meet their shapes at turn too.
 *
 * Pure: no DOM, no Obsidian.
 */

import { t } from "../i18n/translate";
import type { Command } from "./commands";
import type {
  Backdrop,
  Bounds,
  ConnectorSide,
  InkDocument,
  Page,
  PageGeometry,
  TableElement,
  TextBoxElement,
} from "./document";
import { pageById } from "./document";
import { CompositeCommand } from "./page-commands";
import { hasOnlyStrips } from "./page-margin";
import { ReorientElements, TranslateElements } from "./selection-commands";

/** Quarter turns clockwise: 0 is as the source lies. */
export type QuarterTurns = 0 | 1 | 2 | 3;

/** An affine map `[a, b, c, d, e, f]`: (x, y) → (a·x + c·y + e, b·x + d·y + f), as canvas `transform`. */
export type TurnMatrix = readonly [number, number, number, number, number, number];

/** How far `backdrop` is turned; anything but 1, 2 or 3 is 0. */
export function turnOf(backdrop: Backdrop): QuarterTurns {
  const turn = backdrop.turn;
  return turn === 1 || turn === 2 || turn === 3 ? turn : 0;
}

/** `turn` quarter turns after `from`, wrapped to 0-3. */
export function addTurns(from: number, turn: number): QuarterTurns {
  return ((((from + turn) % 4) + 4) % 4) as QuarterTurns;
}

/** The size of an area of `width` x `height` once turned `turn` times: odd turns swap the sides. */
export function turnedSize<T extends { width: number; height: number }>(size: T, turn: number): T {
  return turn % 2 === 1 ? { ...size, width: size.height, height: size.width } : size;
}

/**
 * The map from a source of `width` x `height` (the PDF page or the paper as
 * it lies) to the same area turned `turn` quarter turns clockwise, its top
 * left at (0, 0).
 */
export function turnMatrix(turn: number, width: number, height: number): TurnMatrix {
  switch (addTurns(turn, 0)) {
    case 1:
      return [0, 1, -1, 0, height, 0];
    case 2:
      return [-1, 0, 0, -1, width, height];
    case 3:
      return [0, -1, 1, 0, 0, width];
    default:
      return [1, 0, 0, 1, 0, 0];
  }
}

/** `m` after `n`: the map that applies `n` first, then `m`. */
export function composeMatrix(m: TurnMatrix, n: TurnMatrix): TurnMatrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** Where `m` takes the point (x, y). */
export function mapPoint(m: TurnMatrix, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

/** The bounds of where `m` takes `bounds`. */
export function mapBounds(m: TurnMatrix, bounds: Bounds): Bounds {
  const a = mapPoint(m, bounds.minX, bounds.minY);
  const b = mapPoint(m, bounds.maxX, bounds.maxY);
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
}

/**
 * A region of an area turned `turn` times, in the source's own px: `width`
 * and `height` are the source's (unturned) size.
 */
export function unturnBounds(bounds: Bounds, turn: number, width: number, height: number): Bounds {
  const q = addTurns(turn, 0);
  if (q === 0) return bounds;
  const turned = turnedSize({ width, height }, q);
  return mapBounds(turnMatrix(4 - q, turned.width, turned.height), bounds);
}

/** A region of a source of `width` x `height`, in the px of that source turned `turn` times. */
export function turnBounds(bounds: Bounds, turn: number, width: number, height: number): Bounds {
  const q = addTurns(turn, 0);
  return q === 0 ? bounds : mapBounds(turnMatrix(q, width, height), bounds);
}

/**
 * The page as its backdrop's source lies: the geometry swapped back and the
 * backdrop without its turn, plus that turn. A page that is not turned comes
 * back as it is, with turn 0.
 */
export function unturnedBackdrop<B extends Backdrop>(
  backdrop: B,
  geometry: PageGeometry,
): { backdrop: B; geometry: PageGeometry; turn: QuarterTurns } {
  const turn = turnOf(backdrop);
  if (turn === 0) return { backdrop, geometry, turn };
  const { turn: _turn, ...plain } = backdrop;
  return { backdrop: plain as B, geometry: turnedSize(geometry, turn), turn };
}

/** Why page `page` of `doc` cannot be rotated, or `null` when it can. */
export function pageTurnRefusal(doc: InkDocument, page: Page): string | null {
  if (doc.endless || page.board) return t("view.turn.refuseBoard");
  if (doc.practice) return t("view.turn.refusePractice");
  // Joined pages run on into each other along one width.
  if (doc.joined) return t("view.turn.refuseJoined");
  // A margin is laid out beside the page's own paper, along its long side.
  // The strips a change of size leaves turn with the page (FineNotes#606).
  if (page.backdrop.frame && !hasOnlyStrips(page)) return t("view.turn.refuseMargin");
  return null;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const NEXT_SIDE: Record<ConnectorSide, ConnectorSide> = {
  top: "right",
  right: "bottom",
  bottom: "left",
  left: "top",
};

/**
 * Turn page `pageId` a quarter turn clockwise, with everything on it, as one
 * undo step. A page {@link pageTurnRefusal} refuses is left alone. `heights`
 * gives the measured height of text boxes and tables that have none fixed,
 * so a table keeps its middle (a text box turns rigidly without it).
 */
export class TurnPage implements Command {
  readonly label = t("surface.command.rotatePage");
  private done: {
    page: Page;
    geometry: PageGeometry;
    turn: Backdrop["turn"];
    frame: Backdrop["frame"];
    elements: Command;
    points: Array<{ item: { x: number; y: number }; x: number; y: number }>;
    regions: Array<{ region: Box; was: Box }>;
    sides: Array<{ end: { side: ConnectorSide }; side: ConnectorSide }>;
  } | null = null;

  constructor(
    readonly pageId: string,
    private readonly heights?: ReadonlyMap<TextBoxElement | TableElement, number>,
  ) {}

  apply(doc: InkDocument): void {
    this.done = null;
    const page = pageById(doc, this.pageId);
    if (!page || pageTurnRefusal(doc, page)) return;
    const { width, height } = page.geometry;
    if (!(width > 0 && height > 0)) return;
    // (x, y) → (height − y, x): a quarter turn about the top left, then
    // moved right by the old height, where the turned page's left edge is.
    const all = {
      strokes: [...page.strokes],
      images: [...page.images],
      textBoxes: [...page.textBoxes],
      tables: [...(page.tables ?? [])],
      graphs: [...(page.graphs ?? [])],
      equations: [...(page.equations ?? [])],
    };
    const elements = new CompositeCommand(this.label, [
      new ReorientElements(
        this.pageId,
        all,
        { kind: "rotate", angle: Math.PI / 2 },
        0,
        0,
        this.heights,
      ),
      new TranslateElements(this.pageId, all, height, 0),
    ]);
    elements.apply(doc);
    const turnPoint = (item: { x: number; y: number }) => {
      const saved = { item, x: item.x, y: item.y };
      item.x = height - saved.y;
      item.y = saved.x;
      return saved;
    };
    const points = [...(page.comments ?? []), ...(page.sections ?? [])].map(turnPoint);
    const regions = (page.regions ?? []).map((region) => {
      const { x, y, w, h } = region;
      const was = { x, y, w, h };
      region.x = height - y - h;
      region.y = x;
      region.w = h;
      region.h = w;
      return { region, was };
    });
    const sides = (page.connectors ?? []).flatMap((connector) =>
      [connector.from, connector.to].map((end) => {
        const saved = { end, side: end.side };
        end.side = NEXT_SIDE[end.side];
        return saved;
      }),
    );
    const turn = page.backdrop.turn;
    const next = addTurns(turnOf(page.backdrop), 1);
    if (next === 0) delete page.backdrop.turn;
    else page.backdrop.turn = next;
    const { frame } = page.backdrop;
    if (frame) {
      page.backdrop.frame = {
        x: Math.round((height - frame.y - frame.height) * 100) / 100,
        y: frame.x,
        width: frame.height,
        height: frame.width,
      };
    }
    const geometry = page.geometry;
    page.geometry = { ...geometry, width: height, height: width };
    this.done = { page, geometry, turn, frame, elements, points, regions, sides };
  }

  invert(doc: InkDocument): void {
    const done = this.done;
    if (!done || !doc.pages.includes(done.page)) return;
    const { page } = done;
    page.geometry = done.geometry;
    if (done.turn === undefined) delete page.backdrop.turn;
    else page.backdrop.turn = done.turn;
    if (done.frame) page.backdrop.frame = done.frame;
    for (const { end, side } of done.sides) end.side = side;
    for (const { region, was } of done.regions) Object.assign(region, was);
    for (const { item, x, y } of done.points) {
      item.x = x;
      item.y = y;
    }
    done.elements.invert(doc);
    this.done = null;
  }
}
