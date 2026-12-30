/**
 * A page's typed text as an exported PDF carries it besides its picture
 * (FineNotes#609): where every character of the text boxes, sticky notes and
 * tables stands, and where their web links are. The composer writes it as
 * invisible text (`./pdf-text-font`) and link annotations, so the page looks
 * exactly as painted while its words can be selected, copied and searched.
 *
 * The lines come from the very layouts the painter uses (`text-layout.ts`,
 * `markdown-layout.ts`, `table-layout.ts`), measured with the same canvas
 * fonts, so the text lies on the words it belongs to.
 *
 * Only what can be seen is written: text under a cover tape, a sticky note,
 * a filled box or a filled table, cut off by its own box, or in a folded
 * note is left out, or a search in the PDF would tell what the tape hides.
 * Pictures and ink do not count as covers: either may be see-through.
 *
 * PURE: no DOM, no Obsidian; the caller hands in the measuring context.
 */

import { layoutMarkdownBox } from "../canvas/markdown-layout";
import { markdownFont, markdownMeasure } from "../canvas/markdown-paint";
import { cellStyle, fillRuns, layoutTable } from "../canvas/table-layout";
import {
  type TextBoxLayout,
  baselineOffset,
  canvasFont,
  layoutTextBox,
} from "../canvas/text-layout";
import { isTape, tapeContains } from "../model/cover-tape";
import type { ImageElement, Page, TableElement, TextBoxElement } from "../model/document";
import { paintLayers } from "../model/layers";
import { externalUrl, isExternalTarget } from "../model/links";
import { splitFill } from "../model/shape-style";
import {
  type Affine,
  IDENTITY,
  applyAffine,
  compose,
  foldedFrame,
  isFolded,
  noteOfText,
  noteTextToPage,
} from "../model/sticky-notes";
import { textSegments } from "../model/text-links";
import { type TextStyle, lineHeightOf, shownCase } from "../model/text-style";

/** What measures the text: a canvas context, or a fake in the tests. */
export type TextContext = Pick<CanvasRenderingContext2D, "font" | "measureText">;

/** One character as it is shown, and its width, page px. */
export interface LayerChar {
  text: string;
  width: number;
}

/** Characters side by side on one line, left to right as they are seen. */
export interface LayerRun {
  chars: LayerChar[];
  /** The font size, page px. */
  size: number;
  /** From the line (its start on the baseline at 0, 0; y down) to the page. */
  toPage: Affine;
}

/** A web link's place: its corners on the page (top-left, top-right, bottom-right, bottom-left). */
export interface LayerLink {
  url: string;
  corners: Pt[];
}

export interface TextLayer {
  runs: LayerRun[];
  links: LayerLink[];
}

interface Pt {
  x: number;
  y: number;
}

/** A character still in the making: with the link it is part of. */
interface Glyph extends LayerChar {
  target?: string;
}

/** A line of glyphs in its element's own space, as seen from left to right, nothing left out yet. */
interface Line {
  glyphs: Glyph[];
  x: number;
  baseline: number;
  size: number;
  /** The line box, for a link's height. */
  top: number;
  height: number;
}

/** Text drawn together, in reading order. */
interface Block {
  lines: Line[];
  toPage: Affine;
  /** What the painter clips the text to, page px. */
  clips: Pt[][];
}

/** The page's pieces in paint order: text, or something opaque over what came before. */
type Piece = { block: Block } | { cover: Pt[] | ((p: Pt) => boolean) };

/** The web address a link opens in a PDF reader, or null when it is not one it should. */
export function linkUrl(target: string): string | null {
  if (!isExternalTarget(target)) return null;
  try {
    // `href` is percent-encoded ASCII, which is what a PDF's /URI holds.
    const url = new URL(externalUrl(target));
    return /^(?:https?|mailto|tel):$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Whether `p` is inside `polygon`, one that crosses itself included (nonzero winding). */
function inside(polygon: readonly Pt[], p: Pt): boolean {
  let winding = 0;
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
    if (a.y <= p.y && b.y > p.y && side > 0) winding++;
    else if (a.y > p.y && b.y <= p.y && side < 0) winding--;
  });
  return winding !== 0;
}

/** A rectangle's corners through `m`. */
function cornersOf(m: Affine, x: number, y: number, w: number, h: number): Pt[] {
  return [
    applyAffine(m, x, y),
    applyAffine(m, x + w, y),
    applyAffine(m, x + w, y + h),
    applyAffine(m, x, y + h),
  ];
}

// --- Right-to-left text -------------------------------------------------------

const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const DIGIT = /\p{Nd}/u;
const MARK = /\p{M}/u;
const LETTER = /\p{L}/u;

/**
 * `glyphs` in the order they are seen, left to right, for a line that starts
 * on the left, as the canvas draws it: each right-to-left stretch turned
 * round, its numbers kept as they read. PDF text is written in this order,
 * and readers turn it back when it is copied.
 */
export function visualOrder<T extends { text: string }>(glyphs: readonly T[]): T[] {
  if (!glyphs.some((g) => RTL.test(g.text))) return [...glyphs];
  // Accents stay behind the letter they sit on.
  const clusters: T[][] = [];
  for (const g of glyphs) {
    if (MARK.test(g.text) && clusters.length > 0) clusters[clusters.length - 1].push(g);
    else clusters.push([g]);
  }
  const is = (i: number, what: RegExp): boolean => what.test(clusters[i][0].text);
  const out: T[][] = [];
  let i = 0;
  while (i < clusters.length) {
    if (!is(i, RTL) || is(i, DIGIT)) {
      out.push(clusters[i++]);
      continue;
    }
    // To the last right-to-left letter or number before the next left-to-right letter.
    let end = i + 1;
    for (let j = i + 1; j < clusters.length; j++) {
      if (is(j, RTL) || is(j, DIGIT)) end = j + 1;
      else if (is(j, LETTER)) break;
    }
    for (let j = end - 1; j >= i; j--) {
      let from = j;
      while (is(j, DIGIT) && from > i) {
        if (is(from - 1, DIGIT)) from--;
        else if (from - 1 > i && is(from - 1, /[.,:/]/) && is(from - 2, DIGIT)) from -= 2;
        else break;
      }
      out.push(...clusters.slice(from, j + 1));
      j = from;
    }
    i = end;
  }
  return out.flat();
}

// --- Laying out ---------------------------------------------------------------

/** Measures text, and its single characters each once per font. */
class CharWidths {
  private readonly fonts = new Map<string, Map<string, number>>();

  constructor(readonly ctx: TextContext) {}

  /** How wide `text` is painted in `font`. */
  width(text: string, font: string): number {
    this.ctx.font = font;
    return this.ctx.measureText(text).width;
  }

  /**
   * `text`'s characters in `font`, their widths brought to the width of the
   * whole: measured alone they miss its kerning and joining.
   */
  glyphs(text: string, font: string): Glyph[] {
    const width = this.width(text, font);
    const known = this.fonts.get(font) ?? new Map<string, number>();
    this.fonts.set(font, known);
    let sum = 0;
    const out = Array.from(text, (char): Glyph => {
      const w = known.get(char) ?? this.ctx.measureText(char).width;
      known.set(char, w);
      sum += w;
      // A tab or another control character is drawn as a space.
      return { text: /\p{Cc}/u.test(char) ? " " : char, width: w };
    });
    const k = sum > 0 ? width / sum : 1;
    for (const glyph of out) glyph.width *= k;
    return out;
  }

  /** The font's ascent and descent, as the painter takes them. */
  metrics(style: TextStyle): { ascent: number; descent: number } {
    this.ctx.font = canvasFont(style, style.fontSize);
    const m = this.ctx.measureText("Hg");
    const or = (value: number | undefined, fallback: number): number =>
      typeof value === "number" && Number.isFinite(value) ? value : fallback;
    return {
      ascent: or(m.fontBoundingBoxAscent, style.fontSize * 0.8),
      descent: or(m.fontBoundingBoxDescent, style.fontSize * 0.2),
    };
  }
}

/** The lines of a plain layout, `targets` naming the link each UTF-16 unit of `text` is in. */
function plainLines(
  widths: CharWidths,
  style: TextStyle,
  text: string,
  layout: TextBoxLayout,
  targets: ReadonlyArray<string | undefined>,
): Line[] {
  const { ascent, descent } = widths.metrics(style);
  const baseline = baselineOffset(layout.lineBox, ascent, descent);
  const font = canvasFont(style, style.fontSize);
  const lines: Line[] = [];
  // The runs are the text in order, only spaces and line ends between them.
  let at = 0;
  layout.lines.forEach((line, i) => {
    if (line.runs.length === 0) return;
    const glyphs: Glyph[] = [];
    line.runs.forEach((run, r) => {
      at = Math.max(at, text.indexOf(run.text, at));
      let offset = at;
      for (const char of Array.from(run.text)) offset += char.length;
      const word = widths.glyphs(run.text, font);
      for (const glyph of word) {
        glyph.target = targets[at];
        at += glyph.text.length;
      }
      // Each run is painted by itself: justified words keep their places, whatever their script.
      glyphs.push(...visualOrder(word));
      at = offset;
      const next = line.runs[r + 1];
      if (!next) return;
      // Justified words: the gap is a space as wide as it was stretched.
      const width = next.x - run.x - widths.width(run.text, font);
      glyphs.push({ text: " ", width, target: targets[at] });
    });
    const top = layout.y + i * layout.lineBox;
    lines.push({
      glyphs,
      x: layout.x + line.runs[0].x,
      baseline: top + baseline,
      size: style.fontSize,
      top,
      height: layout.lineBox,
    });
  });
  return lines;
}

/** A Markdown box's words, and its numbered items' numbers, line by line. */
function markdownLines(widths: CharWidths, box: TextBoxElement): { lines: Line[]; height: number } {
  const layout = layoutMarkdownBox(box, markdownMeasure(widths.ctx, box));
  const { ascent, descent } = widths.metrics(box);
  const lines: Line[] = [];
  const add = (glyphs: Glyph[], x: number, y: number, height: number, size: number): void => {
    const k = size / box.fontSize;
    const top = layout.y + y;
    const baseline = top + baselineOffset(height, ascent * k, descent * k);
    lines.push({ glyphs, x: layout.x + x, baseline, size, top, height });
  };
  for (const line of layout.lines) {
    for (const mark of layout.marks) {
      if (mark.kind !== "number" || mark.y !== line.top) continue;
      const font = { size: mark.size, bold: false, italic: false, mono: false };
      const glyphs = widths.glyphs(`${mark.text} `, markdownFont(box, font));
      add(glyphs, mark.x, mark.y, mark.size * lineHeightOf(box), mark.size);
    }
    for (const run of line.runs) {
      const { target } = run;
      const glyphs = widths.glyphs(run.text, markdownFont(box, run.font));
      if (target !== undefined) for (const glyph of glyphs) glyph.target = target;
      add(visualOrder(glyphs), run.x, line.top, line.height, line.size);
    }
  }
  return { lines, height: layout.height };
}

/** A plain box's words, its links as their shown text. */
function shownLines(widths: CharWidths, box: TextBoxElement): { lines: Line[]; height: number } {
  let text = "";
  const targets: Array<string | undefined> = [];
  for (const segment of textSegments(box.text)) {
    const shown = shownCase(segment.text, box);
    text += shown;
    for (let i = 0; i < shown.length; i++) targets.push(segment.target);
  }
  const font = canvasFont(box, box.fontSize);
  const layout = layoutTextBox({ ...box, text }, (part) => widths.width(part, font));
  return { lines: plainLines(widths, box, text, layout, targets), height: layout.height };
}

/** A box turned about its top-left corner, as the painter turns it. */
function turnedAbout(x: number, y: number, r: number | undefined): Affine {
  if (typeof r !== "number" || !Number.isFinite(r) || r === 0) return IDENTITY;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [cos, sin, -sin, cos, x - cos * x + sin * y, y - sin * x - cos * y];
}

/** One text box: its fill, when nothing shows through it, then its words. */
function boxPieces(
  widths: CharWidths,
  box: TextBoxElement,
  outer: Affine,
  clip: Pt[] | null,
): Piece[] {
  const { lines, height } =
    box.markdown === true ? markdownLines(widths, box) : shownLines(widths, box);
  const toPage = compose(outer, turnedAbout(box.x, box.y, box.rotation));
  const frame = cornersOf(toPage, box.x, box.y, box.w, height);
  const out: Piece[] = [];
  if (isOpaque(box.fill)) out.push({ cover: frame });
  out.push({ block: { lines, toPage, clips: clip ? [frame, clip] : [frame] } });
  return out;
}

/** Whether nothing shows through a fill. */
function isOpaque(fill: string | undefined): boolean {
  return fill !== undefined && splitFill(fill).alpha === 1;
}

/** A table's fill, then its cells, row by row, each clipped to itself. */
function tablePieces(widths: CharWidths, table: TableElement): Piece[] {
  const layout = layoutTable(table, (bold) => {
    const font = canvasFont({ ...cellStyle(table, 1), bold }, table.fontSize);
    return (text) => widths.width(text, font);
  });
  const { colX, colW, rowY, rowH } = layout;
  const fills = rowY.flatMap((y, r): Piece[] =>
    fillRuns(table, r)
      .filter((run) => run.fills.some(isOpaque))
      .map(({ from, to }) => {
        const w = colX[to] + colW[to] - colX[from];
        return { cover: cornersOf(IDENTITY, colX[from], y, w, rowH[r]) };
      }),
  );
  const cells = layout.cells.flatMap((row, r) =>
    row.map((cell, c): Piece => {
      const frame = cornersOf(IDENTITY, colX[c], rowY[r], colW[c], rowH[r]);
      const lines = plainLines(widths, cellStyle(table, r, c), table.cells[r]?.[c] ?? "", cell, []);
      return { block: { lines, toPage: IDENTITY, clips: [frame] } };
    }),
  );
  return [...fills, ...cells];
}

/** A sticky note: its paper over what is under it, then the text typed on it. */
function notePieces(widths: CharWidths, page: Page, note: ImageElement): Piece[] {
  const folded = isFolded(note);
  const frame = folded ? foldedFrame(note) : note;
  const toPage = noteTextToPage(frame);
  const paper = cornersOf(toPage, frame.x, frame.y, frame.w, frame.h);
  const out: Piece[] = [];
  if ((note.opacity ?? 1) === 1) out.push({ cover: paper });
  if (folded) return out;
  for (const box of page.textBoxes) {
    if (box.onSticky === note.id) out.push(...boxPieces(widths, box, toPage, paper));
  }
  return out;
}

/** The page's text and what covers it, in the order `renderPageThumbnail` paints them. */
function piecesOf(page: Page, ctx: TextContext): Piece[] {
  const widths = new CharWidths(ctx);
  const notes = (sheet: Page, front: boolean): Piece[] =>
    sheet.images
      .filter((image) => image.sticky && (image.front === true) === front)
      .flatMap((note) => notePieces(widths, page, note));
  const out: Piece[] = [];
  for (const sheet of paintLayers(page, new Set())) {
    out.push(...notes(sheet, false));
    for (const table of sheet.tables ?? []) out.push(...tablePieces(widths, table));
  }
  out.push(...notes(page, true));
  for (const box of page.textBoxes) {
    if (!noteOfText(page, box)) out.push(...boxPieces(widths, box, IDENTITY, null));
  }
  for (const stroke of page.strokes) {
    // Asked of the tape itself: the outline of one that runs over itself (a
    // rubbed area, a filled circle) folds, and leaves holes in its middle.
    if (isTape(stroke)) out.push({ cover: (p) => tapeContains(stroke, p.x, p.y) });
  }
  return out;
}

// --- What is seen of it -------------------------------------------------------

/** The middle of a small letter above the baseline, in ems: what must show for a character to count. */
const LETTER_MIDDLE = 0.25;

interface Placed {
  glyph: Glyph;
  x: number;
}

/** Neighbours with the same key, together; those without one left out. */
function groups(placed: readonly Placed[], key: (p: Placed) => string | undefined): Placed[][] {
  const out: Placed[][] = [];
  let last: string | undefined;
  for (const p of placed) {
    const k = key(p);
    if (k !== undefined && k === last) out[out.length - 1].push(p);
    else if (k !== undefined) out.push([p]);
    last = k;
  }
  return out;
}

/** The typed text of `page` that can be seen, and its web links. */
export function pageTextLayer(page: Page, ctx: TextContext): TextLayer {
  const pieces = piecesOf(page, ctx);
  const sheet = cornersOf(IDENTITY, 0, 0, page.geometry.width, page.geometry.height);
  const blocks: TextLayer[] = [];
  pieces.forEach((piece, index) => {
    if (!("block" in piece)) return;
    const { lines, toPage } = piece.block;
    const covers = pieces.slice(index + 1).flatMap((p) => ("cover" in p ? [p.cover] : []));
    const clips = [...piece.block.clips, sheet];
    const runs: LayerRun[] = [];
    const links: Array<LayerLink & { target: string }> = [];
    // A link partly under a cover is left out: its address would tell what is hidden.
    const hidden = new Set<string>();
    for (const line of lines) {
      let x = line.x;
      const placed = line.glyphs.map((glyph): Placed => {
        const at = x;
        x += glyph.width;
        return { glyph, x: at };
      });
      const seen = new Set(
        placed.filter(({ glyph, x: left }) => {
          const middle = line.baseline - line.size * LETTER_MIDDLE;
          const p = applyAffine(toPage, left + glyph.width / 2, middle);
          const covered = covers.some((c) => (typeof c === "function" ? c(p) : inside(c, p)));
          if (covered && glyph.target !== undefined) hidden.add(glyph.target);
          return !covered && clips.every((c) => inside(c, p));
        }),
      );
      for (const part of groups(placed, (p) => (seen.has(p) ? "seen" : undefined))) {
        if (part.every((p) => p.glyph.text.trim() === "")) continue;
        runs.push({
          chars: part.map(({ glyph }) => ({ text: glyph.text, width: glyph.width })),
          size: line.size,
          toPage: compose(toPage, [1, 0, 0, 1, part[0].x, line.baseline]),
        });
      }
      for (const part of groups(placed, (p) => (seen.has(p) ? p.glyph.target : undefined))) {
        const target = part[0].glyph.target ?? "";
        const url = linkUrl(target);
        if (!url) continue;
        const from = part[0].x;
        const width = part.reduce((sum, p) => sum + p.glyph.width, 0);
        const corners = cornersOf(toPage, from, line.top, width, line.height);
        links.push({ target, url, corners });
      }
    }
    if (runs.length === 0) return;
    const open = links.filter((link) => !hidden.has(link.target));
    blocks.push({ runs, links: open.map(({ url, corners }) => ({ url, corners })) });
  });
  // Readers select and copy in the order the text is written: from the top down.
  const start = (block: TextLayer): Affine => block.runs[0].toPage;
  blocks.sort((a, b) => start(a)[5] - start(b)[5] || start(a)[4] - start(b)[4]);
  return { runs: blocks.flatMap((b) => b.runs), links: blocks.flatMap((b) => b.links) };
}
