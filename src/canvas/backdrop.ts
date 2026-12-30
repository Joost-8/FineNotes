/**
 * Backdrop painting: the paper under the ink (contracts/api.md §4).
 *
 * Synthetic backdrops (`blank` / `lined` / `grid`) are drawn procedurally here
 * and are cheap enough to repaint on every scroll frame. PDF backdrops are
 * rasterised elsewhere (`src/view/pdf-backdrop.ts`) because they need the vault
 * and Obsidian's bundled pdf.js; this module stays free of both so it can be
 * unit-tested and reused from the inline-embed painter.
 *
 * Two rules from contracts/design-brief.md that this module exists to enforce:
 *
 * - **Pages are paper-white by default.** Paper colour is a property of the
 *   notebook, not of the Obsidian theme. Dark pages ({@link DARK_PAPER}) are
 *   a view setting the user picks (light, dark, or following Obsidian's
 *   theme), never something the app theme imposes unasked.
 * - **Ink colour is absolute.** A stored colour is never changed. On dark
 *   pages every colour a page names (its paper, rules, printed text, and the
 *   renderer's ink and text) is *shown* through `./night`'s mapping, at
 *   paint time only; see {@link pageLook}.
 *
 * All drawing happens in **page space**: the caller has already translated the
 * context so `(0, 0)` is the page's top-left corner, and `geometry` is the full
 * extent to fill.
 */

import {
  type CoverPalette,
  type CoverRect,
  contrastRatio,
  coverLayout,
  coverPalette,
  relativeLuminance,
  withAlpha,
} from "../model/cover";
import type {
  Backdrop,
  CoverRuling,
  PageGeometry,
  PaperTexture,
  PrintedText,
  Ruling,
  SyntheticBackdrop,
} from "../model/document";
import {
  type CoverPaint,
  accentStripe,
  bookSpine,
  contourLines,
  duotoneSplit,
  glassLabel,
  orb,
  softGradient,
} from "./cover-patterns";
import { type LineBlock, evenBlock } from "./writing-lines";
import { marginLinePlan, ruledArea } from "../model/paper-extras";
import { TEXTURES, type TextureRegion, isDarkTextureGround, textureMarks } from "./paper-texture";
import { type InkShade, NIGHT_PAPER, nightColor, nightFill, nightRule, paperFlips } from "./night";
import { DOTS_PER_FILL, type RulingRegion, dotStride, rulingSteps } from "./ruling-grid";
import { t } from "../i18n/translate";
import { wrapText } from "./text-layout";

/** Colours a page is painted with. Chrome colours come from Obsidian's CSS vars;
 *  these are the *paper*, which is deliberately theme-independent. */
export interface PaperTheme {
  /** Page fill. */
  paper: string;
  /** Rule / grid line colour when the backdrop does not specify one. */
  rule: string;
  /** 1px page border, so a white page is visible against a white workspace. */
  edge: string;
  /** Drop shadow beneath the page. */
  shadow: string;
  /** Text/marker colour for the "missing source" placeholder. */
  marker: string;
  /**
   * The field the page floats on. The design brief asks for "a dark neutral
   * field with generous margins either side - the page is an object on a desk,
   * not a region that fills the pane", so this is deliberately NOT an Obsidian
   * theme variable: like the paper itself, it belongs to the page presentation
   * rather than to the chrome.
   */
  desk: string;
  /**
   * Dark pages: the colours a page names are shown through `./night`'s
   * mapping ({@link pageLook}). Absent on light paper.
   */
  night?: boolean;
  /** Dark pages only: PDF pages are drawn as they are, not inverted (dark slides). */
  keepPdf?: boolean;
  /**
   * Transparent paper (a "Handwrite here" block, `paperColor: "transparent"`)
   * is left unfilled, so the note shows through: only where the block is
   * shown in its note. Everywhere else (the notebook view, Home, covers,
   * thumbnails, export) such a page is drawn on this theme's own paper.
   */
  seeThrough?: boolean;
}

/** The default: real paper-white, whatever the Obsidian theme is doing. */
export const LIGHT_PAPER: PaperTheme = {
  paper: "#ffffff",
  rule: "#ccd5e0",
  edge: "rgba(16, 24, 40, 0.16)",
  shadow: "rgba(16, 24, 40, 0.35)",
  marker: "#8a94a6",
  desk: "#3b3e45",
};

/**
 * Dark pages, the view setting. Its paper, rule and marker are the light
 * ones as `./night` shows them (the rule as `nightRule`), so a page that
 * names no colours looks the same as one that names the light defaults. The desk is darker than the
 * paper, and the edge a faint light line, so a page still lies on it.
 */
export const DARK_PAPER: PaperTheme = {
  paper: NIGHT_PAPER,
  rule: nightRule(LIGHT_PAPER.rule),
  edge: "rgba(255, 255, 255, 0.1)",
  shadow: "rgba(0, 0, 0, 0.6)",
  marker: nightColor(LIGHT_PAPER.marker),
  desk: "#0e0f11",
  night: true,
};

/**
 * A desk at least this far (WCAG contrast ratio) from every page on it shows
 * each page's edge. Dark Paper on the light theme's desk is 1.39, and a grey
 * paper from the paper designer can match the desk exactly (FineNotes: "the
 * grey template paper has the same colour as the background").
 */
export const DESK_MIN_CONTRAST = 1.5;

/** The desks a page too close to the usual one moves to, darkest first. */
export const DESK_SHADES: readonly string[] = ["#0e0f11", "#3b3e45", "#6b6f79", "#a3a7b0"];

/**
 * The desk under pages painted `papers`: the theme's own while every page
 * stands apart from it, otherwise the shade nearest it (in luminance) that
 * sets every page apart, or failing that the one that sets them furthest
 * apart. The smallest change that shows the edges, so a dark page gets a
 * mid-grey desk rather than a pale one.
 *
 * Apart means {@link DESK_MIN_CONTRAST}, or the theme's own papers' contrast
 * with its desk where that is lower: dark pages lie 1.11 from their desk by
 * design, and show their edge with a faint light line instead; on the Light
 * desk ({@link withDesk}) white paper lies 1.24 from it, and so does a PDF
 * page a dark theme keeps as it is.
 */
export function deskFor(theme: PaperTheme, papers: readonly string[]): string {
  const own = contrastRatio(theme.paper, theme.desk);
  const kept = theme.keepPdf ? contrastRatio(LIGHT_PAPER.paper, theme.desk) : Infinity;
  const floor = Math.min(DESK_MIN_CONTRAST, own, kept);
  const worst = (desk: string): number =>
    papers.reduce((least, paper) => Math.min(least, contrastRatio(desk, paper)), Infinity);
  if (worst(theme.desk) >= floor) return theme.desk;
  const home = relativeLuminance(theme.desk);
  const away = (desk: string): number => Math.abs(relativeLuminance(desk) - home);
  const clear = DESK_SHADES.filter((desk) => worst(desk) >= floor);
  if (clear.length > 0) return clear.reduce((a, b) => (away(b) < away(a) ? b : a));
  return DESK_SHADES.reduce((a, b) => (worst(b) > worst(a) ? b : a));
}

/** Dark pages that leave PDF pages as they are. */
const DARK_PAPER_KEEP_PDF: PaperTheme = { ...DARK_PAPER, keepPdf: true };

/** The paper theme for dark pages or light; `keepPdf` only matters for dark. */
export function paperTheme(dark: boolean, keepPdf = false): PaperTheme {
  if (!dark) return LIGHT_PAPER;
  return keepPdf ? DARK_PAPER_KEEP_PDF : DARK_PAPER;
}

/** The "Light" desk: a pale grey a white page still stands out on, by its edge and shadow. */
export const LIGHT_DESK = "#e6e7ea";

/** The themes {@link withDesk} made, so the same choice is the same object. */
const DESKED = new WeakMap<PaperTheme, Map<string, PaperTheme>>();

/**
 * `theme` on another desk (the Desk setting), or `theme` itself for `null`
 * or its own desk. The same object for the same pair, so a view can tell
 * nothing changed. The desk still gives way where a page is too close to it
 * ({@link deskFor}), measured against the chosen desk.
 */
export function withDesk(theme: PaperTheme, desk: string | null): PaperTheme {
  if (desk === null || desk === theme.desk) return theme;
  let made = DESKED.get(theme);
  if (!made) {
    made = new Map();
    DESKED.set(theme, made);
  }
  let out = made.get(desk);
  if (!out) {
    out = { ...theme, desk };
    made.set(desk, out);
  }
  return out;
}

/** How one page is shown under a paper theme. */
export interface PageLook {
  /** The colour the page's paper is painted. */
  paper: string;
  /** The colours the page names are shown through `nightColor`. */
  night: boolean;
  /** The theme its own defaults (rules, labels) come from. */
  theme: PaperTheme;
}

/**
 * How a page with `backdrop` is shown under `theme`. By day, as stored. With
 * dark pages, a page whose paper is light is inverted (`./night`): its paper,
 * rules, printed text, ink and text are shown through `nightColor`. A page
 * whose paper is already dark (a navy cover) is left as it is, ink and all,
 * and so is a PDF page when the theme keeps PDFs ({@link PaperTheme.keepPdf}).
 */
export function pageLook(backdrop: Backdrop, theme: PaperTheme): PageLook {
  const stored = backdrop.kind !== "pdf" ? backdrop.paperColor : undefined;
  if (stored === "transparent" && theme.seeThrough) {
    return { paper: "transparent", night: theme.night === true, theme };
  }
  // Transparent paper outside its note: the theme's own paper.
  const own = stored === "transparent" ? undefined : stored;
  if (!theme.night) return { paper: own ?? theme.paper, night: false, theme };
  if (backdrop.kind === "pdf") {
    return theme.keepPdf
      ? { paper: LIGHT_PAPER.paper, night: false, theme: LIGHT_PAPER }
      : { paper: theme.paper, night: true, theme };
  }
  if (own === undefined) return { paper: theme.paper, night: true, theme };
  return paperFlips(own)
    ? { paper: nightFill(own), night: true, theme }
    : { paper: own, night: false, theme: LIGHT_PAPER };
}

/**
 * How a page of this look shows its ink: mapped on a night page; as stored
 * on light paper; as stored but with highlighters screened on paper that is
 * dark already, where multiplying them in would leave them near black.
 */
export function inkShade(look: PageLook): InkShade {
  if (look.night) return "night";
  return paperFlips(look.paper) ? "day" : "dark";
}

/** A colour a page names, as a page of that look shows it; `fill`: one that is written on. */
export function shownColor(color: string, night: boolean, fill = false): string {
  if (!night) return color;
  return fill ? nightFill(color) : nightColor(color);
}

/**
 * The paper rulings of contracts/api.md §1, taken from GoodNotes' own template
 * picker. Re-exported from the model so callers of this module keep working;
 * the model is the single definition.
 */
export type { Ruling } from "../model/document";

/**
 * A synthetic backdrop.
 *
 * The frontend agent declared a local copy of this plus an `asPaper()` cast,
 * because the model still carried the narrower v1 union while both sides were
 * built in parallel. The model caught up at integration (2026-09-20), so the
 * duplicate and the cast are gone and this is simply the model's type.
 */
export type SyntheticPaper = SyntheticBackdrop;

/** Paper colour presets named by the contract. */
export const PAPER_PRESETS = {
  white: "#ffffff",
  cream: "#fbf8ed",
  yellow: "#fdf6d8",
} as const;

/** Fallback pitch for an unknown ruling from a newer document. */
export const DEFAULT_SPACING = 40;

/** Smallest pitch we will honour, so a corrupt document cannot hang the paint loop. */
const MIN_SPACING = 4;

/** Rule width in page px. */
const RULE_WIDTH = 1;

/** Dot radius for `dotted`, in page px. */
const DOT_RADIUS = 1.5;

/**
 * The view-side backdrop resolver (contracts/api.md §4). Implementations draw
 * into `ctx`, filling exactly `geometry` in page space.
 */
export interface BackdropRenderer {
  draw(ctx: CanvasRenderingContext2D, backdrop: Backdrop, geometry: PageGeometry): Promise<void>;
}

/** Clamp a document-supplied spacing to something paintable. */
export function resolveSpacing(spacing: number | undefined, ruling?: Ruling): number {
  if (typeof spacing !== "number" || !Number.isFinite(spacing)) {
    return RULINGS[ruling as Ruling]?.spacing ?? DEFAULT_SPACING;
  }
  return Math.max(MIN_SPACING, spacing);
}

/**
 * Paint the page's base colour. Always the first thing drawn on a page.
 *
 * `paperColor` from the document wins when present — GoodNotes treats paper
 * colour as an axis of its own, and contract v2 §1 copies that. Otherwise the
 * notebook's own theme decides: paper-white by default, dark only as an
 * explicit per-notebook override. Never the Obsidian theme.
 */
export function fillPaper(
  ctx: CanvasRenderingContext2D,
  geometry: PageGeometry,
  theme: PaperTheme,
  paperColor?: string,
): void {
  let fill = paperColor ?? theme.paper;
  if (fill === "transparent" && !theme.seeThrough) fill = theme.paper;
  if (fill === "transparent") return;
  ctx.save();
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, geometry.width, geometry.height);
  ctx.restore();
}

/** Crisp 1px line: half-pixel offsets stop a rule straddling two device rows. */
function crisp(v: number): number {
  return Math.round(v) + 0.5;
}

/** What a ruling painter is handed. Page space; the paper is already filled. */
export interface RulingContext {
  geometry: PageGeometry;
  /** Pitch in page px, already defaulted per ruling and clamped. */
  spacing: number;
  /** Rule colour, already defaulted from the document or the paper theme. */
  color: string;
  /** Line-weight multiplier: 1 on the page, more in a small preview. */
  weight: number;
  theme: PaperTheme;
  /**
   * The colour the paper was filled with: the backdrop's own, else the
   * theme's. A cover derives every colour it paints from this.
   */
  paper: string;
  /**
   * Joined pages: how far this page lies from the first page of its run
   * (`gridPhase`). A repeating pattern starts that far in, so it runs on
   * over the join. Absent: the pattern starts one pitch in from the edge.
   */
  phase?: { x: number; y: number };
  /**
   * The part being painted (a tile), in the ruling's own space: a repeating
   * pattern draws only what reaches into it. Absent: the whole page.
   */
  region?: RulingRegion;
  /** The line weight asked for, before it was held under a quarter of the pitch. */
  requestedWeight?: number;
}

/**
 * Where a repeating pattern's first line falls on a page, page px: one pitch
 * in on a page of its own (and on the first of joined pages), otherwise
 * where the run's pattern crosses this page. A 0 draws a line along the
 * joined edge, which the page before left out (its lines stop short of its
 * own edge).
 */
export function patternStart(spacing: number, offset: number | undefined): number {
  if (offset === undefined || !Number.isFinite(offset) || offset === 0) return spacing;
  const start = ((-offset % spacing) + spacing) % spacing;
  // Within a hair of a whole pitch: the line belongs to the page before.
  return start > spacing - 1e-6 ? 0 : start;
}

/**
 * One ruling's drawing routine.
 *
 * The context arrives with stroke/fill style and line width set and a path
 * already begun; a painter adds segments and the caller strokes once. A painter
 * that needs its own paint operation (dots) paints itself and returns
 * "painted" to tell the caller not to stroke.
 */
export type RulingPainter = (ctx: CanvasRenderingContext2D, c: RulingContext) => "painted" | void;

/** How far past its position a line or dot of `c` can reach, page px (`crisp` moves a line half a px). */
function rulingPad(c: RulingContext): number {
  return DOT_RADIUS * c.weight + 1;
}

/** Where the pattern's rows lie, those that reach into the painted region. */
function rowsOf(c: RulingContext, pitch = c.spacing): number[] {
  const start = patternStart(c.spacing, c.phase?.y);
  return rulingSteps(start, pitch, c.geometry.height, c.region?.minY, c.region?.maxY, rulingPad(c));
}

/** Where the pattern's columns lie, those that reach into the painted region. */
function columnsOf(c: RulingContext, pitch = c.spacing): number[] {
  const start = patternStart(c.spacing, c.phase?.x);
  return rulingSteps(start, pitch, c.geometry.width, c.region?.minX, c.region?.maxX, rulingPad(c));
}

function horizontalRules(
  ctx: CanvasRenderingContext2D,
  c: RulingContext,
  x0 = 0,
  x1 = c.geometry.width,
): void {
  for (const y of rowsOf(c)) {
    const py = crisp(y);
    ctx.moveTo(x0, py);
    ctx.lineTo(x1, py);
  }
}

function verticalRules(ctx: CanvasRenderingContext2D, c: RulingContext): void {
  for (const x of columnsOf(c)) {
    const px = crisp(x);
    ctx.moveTo(px, 0);
    ctx.lineTo(px, c.geometry.height);
  }
}

function columnRule(ctx: CanvasRenderingContext2D, c: RulingContext, x: number): void {
  const px = crisp(x);
  ctx.moveTo(px, 0);
  ctx.lineTo(px, c.geometry.height);
}

function squaredPainter(ctx: CanvasRenderingContext2D, c: RulingContext): void {
  horizontalRules(ctx, c);
  verticalRules(ctx, c);
}

/**
 * **The ruling table** — contracts/api.md §1, "Ruling specifications".
 *
 * A table rather than a switch, on purpose: Planner templates are coming, and
 * adding one must mean adding one entry here and touching nothing else.
 * Anything a newer document names that is missing from this table falls back to
 * plain horizontal rules rather than to an empty page.
 */
export const RULINGS: Record<Ruling, { spacing: number; draw: RulingPainter }> = {
  blank: { spacing: 40, draw: () => undefined },

  dotted: {
    spacing: 40,
    draw: (ctx, c) => {
      const { width, height } = c.geometry;
      const pitch = c.spacing * dotStride(c.spacing, width, height, c.requestedWeight ?? c.weight);
      const r = DOT_RADIUS * c.weight;
      const xs = columnsOf(c, pitch);
      let dots = 0;
      for (const y of rowsOf(c, pitch)) {
        for (const x of xs) {
          // Never one path without a limit: a huge one is dropped whole (FineNotes#618).
          if (dots === DOTS_PER_FILL) {
            ctx.fill();
            ctx.beginPath();
            dots = 0;
          }
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
          dots++;
        }
      }
      ctx.fill();
      return "painted";
    },
  },

  "ruled-narrow": { spacing: 28, draw: horizontalRules },
  "ruled-wide": { spacing: 40, draw: horizontalRules },
  /** @deprecated alias of ruled-wide, kept so v1 fixtures stay valid */
  lined: { spacing: 40, draw: horizontalRules },

  squared: { spacing: 28, draw: squaredPainter },
  /** @deprecated alias of squared, kept so v1 fixtures stay valid */
  grid: { spacing: 28, draw: squaredPainter },

  cornell: {
    spacing: 40,
    draw: (ctx, c) => {
      horizontalRules(ctx, c);
      // Cue column at 25% of the width; summary band 20% up from the bottom.
      const cueX = crisp(c.geometry.width * 0.25);
      const summaryY = crisp(c.geometry.height * 0.8);
      ctx.moveTo(cueX, 0);
      ctx.lineTo(cueX, summaryY);
      ctx.moveTo(0, summaryY);
      ctx.lineTo(c.geometry.width, summaryY);
    },
  },

  legal: {
    spacing: 40,
    draw: (ctx, c) => {
      horizontalRules(ctx, c);
      // The double margin rule near the left edge, as on a legal pad.
      const m = c.geometry.width * 0.08;
      columnRule(ctx, c, m);
      columnRule(ctx, c, m + 6);
    },
  },

  "single-column": {
    spacing: 40,
    draw: (ctx, c) => {
      const inset = c.geometry.width * 0.18;
      horizontalRules(ctx, c, inset, c.geometry.width - inset);
      columnRule(ctx, c, inset);
      columnRule(ctx, c, c.geometry.width - inset);
    },
  },

  "three-column": {
    spacing: 40,
    draw: (ctx, c) => {
      const colW = c.geometry.width / 3;
      for (let i = 0; i < 3; i++) horizontalRules(ctx, c, i * colW, (i + 1) * colW);
      columnRule(ctx, c, colW);
      columnRule(ctx, c, colW * 2);
    },
  },

  // --- Planner and music templates, after GoodNotes' built-in set. ---------
  // All sizes are fractions of the page, so they work at every paper size.

  "single-column-mix": {
    spacing: 40,
    draw: (ctx, c) => {
      // A blank title band, closed by one full-width rule, over a single
      // ruled column.
      const { width, height } = c.geometry;
      const inset = width * 0.18;
      const band = height * 0.16;
      hLine(ctx, 0, width, band);
      for (let y = band + c.spacing; y < height; y += c.spacing)
        hLine(ctx, inset, width - inset, y);
      vLine(ctx, inset, band, height);
      vLine(ctx, width - inset, band, height);
    },
  },

  todos: {
    spacing: 48,
    draw: (ctx, c) => {
      const { width, height } = c.geometry;
      const margin = width * 0.07;
      const box = Math.max(6, c.spacing * 0.42);
      // Header row for a title, then one checkbox per ruled row.
      const header = c.spacing * 2;
      hLine(ctx, margin, width - margin, header);
      for (let y = header + c.spacing; y < height - c.spacing / 2; y += c.spacing) {
        hLine(ctx, margin, width - margin, y);
        ctx.rect(crisp(margin + 4), crisp(y - c.spacing / 2 - box / 2), box, box);
      }
    },
  },

  "weekly-planner": {
    spacing: 36,
    draw: (ctx, c) => {
      const { width, height } = c.geometry;
      const margin = width * 0.06;
      const top = height * 0.09;
      const bottom = height - margin;
      const labelW = width * 0.14;
      const day = (bottom - top) / 7;
      for (let i = 0; i <= 7; i++) hLine(ctx, margin, width - margin, top + i * day);
      vLine(ctx, margin + labelW, top, bottom);
      for (let i = 0; i < 7; i++) {
        const y0 = top + i * day;
        for (let y = y0 + c.spacing; y < y0 + day - 4; y += c.spacing) {
          hLine(ctx, margin + labelW, width - margin, y);
        }
      }
      ctx.stroke();
      const labels = weekdays().map((d, i) => ({ text: d, x: margin + 10, y: top + i * day + 12 }));
      paintLabels(ctx, c, labels, Math.min(22, day * 0.2), "left");
      return "painted";
    },
  },

  "monthly-planner": {
    spacing: 40,
    draw: (ctx, c) => {
      const { width, height } = c.geometry;
      const margin = width * 0.05;
      const top = height * 0.11;
      const head = height * 0.035;
      const bottom = height - margin;
      const colW = (width - margin * 2) / 7;
      const rowH = (bottom - top - head) / 6;
      hLine(ctx, margin, width - margin, top);
      for (let r = 0; r <= 6; r++) hLine(ctx, margin, width - margin, top + head + r * rowH);
      for (let col = 0; col <= 7; col++) vLine(ctx, margin + col * colW, top, bottom);
      ctx.stroke();
      const labels = weekdays().map((d, i) => ({
        text: d,
        x: margin + i * colW + colW / 2,
        y: top + head * 0.25,
      }));
      paintLabels(ctx, c, labels, Math.min(20, head * 0.55), "center");
      return "painted";
    },
  },

  accounting: {
    spacing: 32,
    draw: (ctx, c) => {
      const { width, height } = c.geometry;
      const margin = width * 0.05;
      const top = c.spacing * 3;
      // Date | description | debit | credit | balance.
      for (let y = top; y < height - c.spacing / 2; y += c.spacing) {
        hLine(ctx, margin, width - margin, y);
      }
      const span = width - margin * 2;
      for (const f of [0, 0.14, 0.58, 0.72, 0.86, 1]) vLine(ctx, margin + span * f, top, height);
    },
  },

  music: {
    spacing: 12,
    draw: (ctx, c) => {
      staves(ctx, c, 5, c.spacing * 7);
    },
  },

  "guitar-tab": {
    spacing: 14,
    draw: (ctx, c) => {
      const tops = staves(ctx, c, 6, c.spacing * 5);
      ctx.stroke();
      const size = Math.max(8, c.spacing * 1.2);
      const labels = tops.flatMap((y) =>
        ["T", "A", "B"].map((text, i) => ({
          text,
          x: c.geometry.width * 0.06 + size,
          y: y + c.spacing * (1 + i * 1.3),
        })),
      );
      paintLabels(ctx, c, labels, size, "center");
      return "painted";
    },
  },

  "title-date": {
    spacing: 40,
    draw: (ctx, c) => {
      // A header band: "Title" and a long writing rule, "Date" and a short
      // one on the right; a heavier rule closes it; ruled-wide body below.
      const { width, height } = c.geometry;
      const margin = width * 0.06;
      const size = Math.max(10, Math.min(22, c.spacing * 0.55));
      const writeY = c.spacing * 2;
      const header = c.spacing * 3;
      const dateX = width * 0.66;
      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.fillRect(0, 0, width, header);
      ctx.restore();
      // Rules start past their labels: ~3.2 and ~2.9 ems of 600-weight UI font.
      hLine(ctx, margin + size * 3.2, dateX - size, writeY);
      hLine(ctx, dateX + size * 2.9, width - margin, writeY);
      for (let y = header + c.spacing; y < height; y += c.spacing) hLine(ctx, 0, width, y);
      ctx.stroke();
      ctx.beginPath();
      hLine(ctx, 0, width, header);
      ctx.lineWidth = RULE_WIDTH * c.weight * 2;
      ctx.stroke();
      const y = writeY - size - 5;
      paintLabels(
        ctx,
        c,
        [
          { text: t("surface.paper.title"), x: margin, y },
          { text: t("surface.paper.date"), x: dateX, y },
        ],
        size,
        "left",
      );
      return "painted";
    },
  },

  // --- More writing papers, grids, planners and music (2026-10-06). -------
  // Generic layouts found in every paper shop, drawn from scratch. Sizes are
  // fractions of the page, or multiples of the pitch, as above.

  "two-column": {
    spacing: 40,
    draw: (ctx, c) => {
      const half = c.geometry.width / 2;
      horizontalRules(ctx, c, 0, half);
      horizontalRules(ctx, c, half, c.geometry.width);
      columnRule(ctx, c, half);
    },
  },

  "margin-left": {
    spacing: 40,
    draw: (ctx, c) => {
      // A wide blank column for sketches and keywords, ruled notes beside it.
      const x = c.geometry.width * 0.3;
      horizontalRules(ctx, c, x, c.geometry.width);
      columnRule(ctx, c, x);
    },
  },

  "margin-right": {
    spacing: 40,
    draw: (ctx, c) => {
      const x = c.geometry.width * 0.7;
      horizontalRules(ctx, c, 0, x);
      columnRule(ctx, c, x);
    },
  },

  handwriting: {
    spacing: 22,
    draw: (ctx, c) => {
      // Practice lines: a solid top line, a dashed waist, a solid baseline,
      // each group a pitch apart (the pitch is the x-height), then a gap.
      const { width, height } = c.geometry;
      const margin = width * 0.05;
      const tops: number[] = [];
      for (let y = c.spacing * 2; y + c.spacing * 2 < height - c.spacing; y += c.spacing * 4.4) {
        tops.push(y);
        hLine(ctx, margin, width - margin, y);
        hLine(ctx, margin, width - margin, y + c.spacing * 2);
      }
      ctx.stroke();
      ctx.beginPath();
      for (const y of tops) hLine(ctx, margin, width - margin, y + c.spacing);
      const dash = Math.max(4, c.spacing * 0.3);
      ctx.setLineDash([dash, dash * 0.8]);
      ctx.stroke();
      ctx.setLineDash([]);
      return "painted";
    },
  },

  storyboard: {
    spacing: 32,
    draw: (ctx, c) => {
      // Two columns of 16:9 frames, each with two caption rules under it.
      const { width, height } = c.geometry;
      const margin = width * 0.06;
      const gap = width * 0.05;
      const frameW = (width - margin * 2 - gap) / 2;
      const frameH = (frameW * 9) / 16;
      const rowH = frameH + c.spacing * 3;
      const rows = Math.floor((height - margin * 2) / rowH);
      const top = (height - rows * rowH) / 2;
      for (let r = 0; r < rows; r++) {
        const y = top + r * rowH;
        for (const x of [margin, margin + frameW + gap]) {
          ctx.rect(crisp(x), crisp(y), Math.round(frameW), Math.round(frameH));
          hLine(ctx, x, x + frameW, y + frameH + c.spacing);
          hLine(ctx, x, x + frameW, y + frameH + c.spacing * 2);
        }
      }
    },
  },

  "meeting-notes": {
    spacing: 40,
    draw: (ctx, c) => {
      // A header (Meeting, Date, Attendees), ruled notes, and action items
      // with checkboxes in the bottom third.
      const { width, height } = c.geometry;
      const margin = width * 0.06;
      const size = Math.max(10, Math.min(20, c.spacing * 0.5));
      const dateX = width * 0.66;
      const first = c.spacing * 1.6;
      const second = first + c.spacing * 1.2;
      const header = second + c.spacing * 0.8;
      const actions = Math.max(header + c.spacing * 3, height * 0.7);
      hLine(ctx, margin + size * 4.8, dateX - size, first);
      hLine(ctx, dateX + size * 2.9, width - margin, first);
      hLine(ctx, margin + size * 6, width - margin, second);
      for (let y = header + c.spacing * 1.5; y < actions - c.spacing / 2; y += c.spacing) {
        hLine(ctx, margin, width - margin, y);
      }
      const box = Math.max(6, c.spacing * 0.42);
      for (let y = actions + c.spacing * 1.5; y < height - margin; y += c.spacing) {
        checkboxRow(ctx, margin, width - margin, y, c.spacing, box);
      }
      ctx.stroke();
      ctx.beginPath();
      hLine(ctx, 0, width, header);
      hLine(ctx, 0, width, actions);
      ctx.lineWidth = RULE_WIDTH * c.weight * 2;
      ctx.stroke();
      const lift = size + 5;
      paintLabels(
        ctx,
        c,
        [
          { text: t("surface.paper.meeting"), x: margin, y: first - lift },
          { text: t("surface.paper.date"), x: dateX, y: first - lift },
          { text: t("surface.paper.attendees"), x: margin, y: second - lift },
          { text: t("surface.paper.notes"), x: margin, y: header + size * 0.6 },
          { text: t("surface.paper.actionItems"), x: margin, y: actions + size * 0.6 },
        ],
        size,
        "left",
      );
      return "painted";
    },
  },

  graph: {
    spacing: 24,
    draw: (ctx, c) => {
      // Engineering paper: a fine grid, every fifth line heavier.
      const { width, height } = c.geometry;
      for (const major of [false, true]) {
        ctx.beginPath();
        let i = 1;
        for (let x = c.spacing; x < width; x += c.spacing, i++) {
          if ((i % 5 === 0) === major) vLine(ctx, x, 0, height);
        }
        i = 1;
        for (let y = c.spacing; y < height; y += c.spacing, i++) {
          if ((i % 5 === 0) === major) hLine(ctx, 0, width, y);
        }
        ctx.lineWidth = RULE_WIDTH * c.weight * (major ? 2 : 1);
        ctx.stroke();
      }
      return "painted";
    },
  },

  isometric: {
    spacing: 32,
    draw: (ctx, c) => {
      // A triangular lattice: vertical lines and lines at ±30°, meeting at
      // the same points (`isometricPoints`).
      const { width, height } = c.geometry;
      const dx = (c.spacing * Math.sqrt(3)) / 2;
      const rise = width / Math.sqrt(3);
      for (let x = dx; x < width; x += dx) vLine(ctx, x, 0, height);
      // Both families start on a multiple of the pitch, so they cross the
      // vertical lines exactly at the lattice points.
      for (let b = -Math.ceil(rise / c.spacing) * c.spacing; b < height; b += c.spacing) {
        clippedLine(ctx, c.geometry, 0, b, width, b + rise);
      }
      for (let b = c.spacing; b < height + rise; b += c.spacing) {
        clippedLine(ctx, c.geometry, 0, b, width, b - rise);
      }
    },
  },

  "isometric-dots": {
    spacing: 32,
    draw: (ctx, c) => {
      const r = DOT_RADIUS * c.weight;
      for (const [x, y] of isometricPoints(c.geometry, c.spacing)) {
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.fill();
      return "painted";
    },
  },

  hexagon: {
    spacing: 24,
    draw: (ctx, c) => {
      // Flat-topped hexagons of side `spacing`, odd columns dropped half a
      // row. Each hexagon draws only its three lower edges; the upper three
      // belong to the neighbours above, so starting a row above the page
      // closes every cell and draws each edge once.
      const { width, height } = c.geometry;
      const a = c.spacing;
      const h = Math.sqrt(3) * a;
      for (let col = 0; col * 1.5 * a < width + a; col++) {
        const cx = col * 1.5 * a;
        for (let cy = (col % 2 === 0 ? 0 : h / 2) - h; cy < height + h; cy += h) {
          for (let k = 0; k < 3; k++) {
            const a0 = (k * Math.PI) / 3;
            const a1 = ((k + 1) * Math.PI) / 3;
            clippedLine(
              ctx,
              c.geometry,
              cx + a * Math.cos(a0),
              cy + a * Math.sin(a0),
              cx + a * Math.cos(a1),
              cy + a * Math.sin(a1),
            );
          }
        }
      }
    },
  },

  "daily-planner": {
    spacing: 40,
    draw: (ctx, c) => {
      // Date at the top; an hourly schedule on the left; priorities, a
      // to-do list and notes on the right.
      const { width, height } = c.geometry;
      const margin = width * 0.06;
      const size = Math.max(9, Math.min(18, c.spacing * 0.45));
      const header = c.spacing * 2.4;
      const top = header + c.spacing * 0.6;
      const bottom = height - margin;
      const split = width * 0.56;
      const right = width * 0.6;
      hLine(ctx, margin + size * 2.9, split, c.spacing * 1.6);
      // The schedule: 6:00 to 21:00, one row an hour.
      const hours = 16;
      const rowH = (bottom - top) / hours;
      const labelW = size * 3.4;
      for (let i = 0; i <= hours; i++) hLine(ctx, margin, split, top + i * rowH);
      vLine(ctx, margin + labelW, top, bottom);
      // The right column, each part only as long as the page allows.
      const box = Math.max(6, c.spacing * 0.42);
      const labels: Array<{ text: string; x: number; y: number }> = [];
      let y = top;
      const part = (text: string, rows: number, boxes: boolean): void => {
        if (y + c.spacing > bottom) return;
        labels.push({ text, x: right, y: y + 2 });
        y += c.spacing * 0.6;
        for (let i = 0; i < rows && y + c.spacing <= bottom; i++) {
          y += c.spacing;
          if (boxes) checkboxRow(ctx, right, width - margin, y, c.spacing, box);
          else hLine(ctx, right, width - margin, y);
        }
        y += c.spacing * 0.6;
      };
      part(t("surface.paper.priorities"), 3, true);
      part(t("surface.paper.toDo"), 8, true);
      part(t("surface.paper.notes"), Number.POSITIVE_INFINITY, false);
      ctx.stroke();
      ctx.beginPath();
      hLine(ctx, 0, width, header);
      ctx.lineWidth = RULE_WIDTH * c.weight * 2;
      ctx.stroke();
      paintLabels(
        ctx,
        c,
        [{ text: t("surface.paper.date"), x: margin, y: c.spacing * 1.6 - size - 5 }, ...labels],
        size,
        "left",
      );
      const hourSize = Math.min(size, rowH * 0.45);
      const hourLabels = Array.from({ length: hours }, (_, i) => ({
        text: `${6 + i}:00`,
        x: margin + 4,
        y: top + i * rowH + 4,
      }));
      paintLabels(ctx, c, hourLabels, hourSize, "left");
      return "painted";
    },
  },

  "habit-tracker": {
    spacing: 36,
    draw: (ctx, c) => {
      // A row per habit, a column per day of the month.
      const { width, height } = c.geometry;
      const margin = width * 0.05;
      const size = Math.max(9, Math.min(18, c.spacing * 0.45));
      const top = c.spacing * 2.6;
      const head = c.spacing;
      const bottom = height - margin;
      const nameW = (width - margin * 2) * 0.28;
      const dayW = (width - margin * 2 - nameW) / 31;
      hLine(ctx, margin + size * 3.6, width * 0.6, c.spacing * 1.6);
      let last = top + head;
      hLine(ctx, margin, width - margin, top);
      for (let y = top + head; y <= bottom; y += c.spacing) {
        hLine(ctx, margin, width - margin, y);
        last = y;
      }
      vLine(ctx, margin, top, last);
      for (let d = 0; d <= 31; d++) vLine(ctx, margin + nameW + d * dayW, top, last);
      ctx.stroke();
      paintLabels(
        ctx,
        c,
        [
          { text: t("surface.paper.month"), x: margin, y: c.spacing * 1.6 - size - 5 },
          { text: t("surface.paper.habits"), x: margin + 6, y: top + (head - size) / 2 },
        ],
        size,
        "left",
      );
      const daySize = Math.max(6, Math.min(size, dayW * 0.5));
      const days = Array.from({ length: 31 }, (_, d) => ({
        text: String(d + 1),
        x: margin + nameW + d * dayW + dayW / 2,
        y: top + (head - daySize) / 2,
      }));
      paintLabels(ctx, c, days, daySize, "center");
      return "painted";
    },
  },

  "weekly-grid": {
    spacing: 32,
    draw: (ctx, c) => {
      // Eight boxes, two across: the seven days and a box for notes, each
      // lightly ruled under its label.
      const { width, height } = c.geometry;
      const margin = width * 0.05;
      const size = Math.max(9, Math.min(18, c.spacing * 0.5));
      const top = c.spacing * 2.4;
      const bottom = height - margin;
      const colW = (width - margin * 2) / 2;
      const rowH = (bottom - top) / 4;
      hLine(ctx, margin + size * 4.6, width * 0.6, c.spacing * 1.6);
      for (let r = 0; r <= 4; r++) hLine(ctx, margin, width - margin, top + r * rowH);
      for (let col = 0; col <= 2; col++) vLine(ctx, margin + col * colW, top, bottom);
      for (let r = 0; r < 4; r++) {
        for (let col = 0; col < 2; col++) {
          const x0 = margin + col * colW;
          const y0 = top + r * rowH;
          for (let y = y0 + c.spacing * 1.6; y < y0 + rowH - c.spacing * 0.4; y += c.spacing) {
            hLine(ctx, x0 + colW * 0.04, x0 + colW * 0.96, y);
          }
        }
      }
      ctx.stroke();
      const names = [...weekdays(), t("surface.paper.notesCaps")];
      const labels = names.map((text, i) => ({
        text,
        x: margin + (i % 2) * colW + 10,
        y: top + Math.floor(i / 2) * rowH + 10,
      }));
      labels.push({ text: t("surface.paper.weekOf"), x: margin, y: c.spacing * 1.6 - size - 5 });
      paintLabels(ctx, c, labels, size, "left");
      return "painted";
    },
  },

  "music-tab": {
    spacing: 12,
    draw: (ctx, c) => {
      // Systems of a five-line staff over a six-line tab, joined at the left.
      const { width, height } = c.geometry;
      const margin = width * 0.06;
      const staff = c.spacing * 4;
      const tab = c.spacing * 5;
      const inner = c.spacing * 2.5;
      const system = staff + inner + tab;
      const tabTops: number[] = [];
      for (let y = margin * 1.5; y + system < height - margin; y += system + c.spacing * 6) {
        for (let i = 0; i < 5; i++) hLine(ctx, margin, width - margin, y + i * c.spacing);
        const t = y + staff + inner;
        for (let i = 0; i < 6; i++) hLine(ctx, margin, width - margin, t + i * c.spacing);
        vLine(ctx, margin, y, t + tab);
        vLine(ctx, width - margin, y, y + staff);
        vLine(ctx, width - margin, t, t + tab);
        tabTops.push(t);
      }
      ctx.stroke();
      const size = Math.max(8, c.spacing * 1.2);
      const labels = tabTops.flatMap((y) =>
        ["T", "A", "B"].map((text, i) => ({
          text,
          x: margin + size,
          y: y + c.spacing * (1 + i * 1.3),
        })),
      );
      paintLabels(ctx, c, labels, size, "center");
      return "painted";
    },
  },

  // --- Covers (contracts/api.md §6). Pages, but not paper: no ruling, and
  // every colour derived from the backdrop's paperColor (`coverPalette`).
  "cover-plain": { spacing: 40, draw: coverPainter("cover-plain") },
  "cover-label": { spacing: 40, draw: coverPainter("cover-label") },
  "cover-band": { spacing: 40, draw: coverPainter("cover-band") },
  "cover-linen": { spacing: 40, draw: coverPainter("cover-linen") },
  "cover-gradient": { spacing: 40, draw: currentCoverPainter("cover-gradient", softGradient) },
  "cover-orb": { spacing: 40, draw: currentCoverPainter("cover-orb", orb) },
  "cover-split": { spacing: 40, draw: currentCoverPainter("cover-split", duotoneSplit) },
  "cover-contour": { spacing: 40, draw: currentCoverPainter("cover-contour", contourLines) },
  "cover-glass": { spacing: 40, draw: currentCoverPainter("cover-glass", glassLabel) },
  // Big type is plain cloth here: its letter is a text box (`coverMonogramBox`).
  "cover-monogram": { spacing: 40, draw: currentCoverPainter("cover-monogram", () => undefined) },
  "cover-accent": { spacing: 40, draw: currentCoverPainter("cover-accent", accentStripe) },
};

/**
 * A classic cover design (no longer offered; kept so older notebooks open as
 * they were). The cloth is already filled with `paperColor`. Drawn in page
 * space and deterministic, because tiles repaint a page piecemeal and a
 * random texture would show seams between them.
 */
function coverPainter(kind: CoverRuling): RulingPainter {
  return (ctx, c) => {
    const palette = coverPalette(c.paper);
    const layout = coverLayout(kind, c.geometry);
    if (kind === "cover-linen") weave(ctx, c, palette);
    vignette(ctx, c, palette);
    if (kind === "cover-plain") insetEdge(ctx, c, palette);
    if (layout.band > 0) spine(ctx, c, palette, layout.band);
    if (layout.plate) labelPlate(ctx, c, palette, layout.plate);
    return "painted";
  };
}

/**
 * One of the designs the picker offers (`cover-patterns.ts`): the design over
 * the cloth, then the narrow book spine. No vignette: these are flat by intent.
 */
function currentCoverPainter(
  kind: CoverRuling,
  design: (ctx: CanvasRenderingContext2D, c: CoverPaint) => void,
): RulingPainter {
  return (ctx, c) => {
    const paint: CoverPaint = {
      geometry: c.geometry,
      palette: coverPalette(c.paper),
      layout: coverLayout(kind, c.geometry),
      weight: c.weight,
    };
    design(ctx, paint);
    bookSpine(ctx, paint);
    return "painted";
  };
}

/** Edges a shade darker than the middle, as cloth over board reads. */
function vignette(ctx: CanvasRenderingContext2D, c: RulingContext, p: CoverPalette): void {
  const { width, height } = c.geometry;
  const outer = Math.hypot(width, height) / 2;
  const gradient = ctx.createRadialGradient(
    width / 2,
    height / 2,
    outer * 0.45,
    width / 2,
    height / 2,
    outer,
  );
  gradient.addColorStop(0, withAlpha(p.shade, 0));
  gradient.addColorStop(1, withAlpha(p.shade, 0.32));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

/** The plain design's pressed border, a hairline set in from the edge. */
function insetEdge(ctx: CanvasRenderingContext2D, c: RulingContext, p: CoverPalette): void {
  const { width, height } = c.geometry;
  const inset = Math.round(Math.min(width, height) * 0.035);
  ctx.beginPath();
  ctx.rect(inset + 0.5, inset + 0.5, width - inset * 2 - 1, height - inset * 2 - 1);
  ctx.strokeStyle = p.edge;
  ctx.lineWidth = 1.5 * c.weight;
  ctx.stroke();
}

/** A darker spine band down the left edge, with a stitched line along it. */
function spine(
  ctx: CanvasRenderingContext2D,
  c: RulingContext,
  p: CoverPalette,
  band: number,
): void {
  const { height } = c.geometry;
  ctx.fillStyle = p.band;
  ctx.fillRect(0, 0, band, height);
  ctx.beginPath();
  vLine(ctx, band, 0, height);
  ctx.strokeStyle = p.bandEdge;
  ctx.lineWidth = 2 * c.weight;
  ctx.stroke();
  const dash = Math.max(8, 5 * c.weight);
  ctx.beginPath();
  vLine(ctx, band * 0.72, band * 0.4, height - band * 0.4);
  ctx.setLineDash([dash * 1.5, dash]);
  ctx.strokeStyle = p.stitch;
  ctx.lineWidth = 1.5 * c.weight;
  ctx.stroke();
  ctx.setLineDash([]);
}

/** The label plate: lighter, rounded, bordered, with a fine inner rule. */
function labelPlate(
  ctx: CanvasRenderingContext2D,
  c: RulingContext,
  p: CoverPalette,
  plate: CoverRect & { r: number },
): void {
  roundedRect(ctx, plate, plate.r);
  ctx.fillStyle = p.label;
  ctx.fill();
  ctx.strokeStyle = p.labelEdge;
  ctx.lineWidth = 2 * c.weight;
  ctx.stroke();
  const inset = Math.min(plate.w, plate.h) * 0.07;
  roundedRect(
    ctx,
    { x: plate.x + inset, y: plate.y + inset, w: plate.w - inset * 2, h: plate.h - inset * 2 },
    Math.max(0, plate.r - inset / 2),
  );
  ctx.lineWidth = c.weight;
  ctx.stroke();
}

/** Begin a new path holding one rounded rectangle. `arcTo`, not `roundRect`: iPadOS 15 lacks it. */
function roundedRect(ctx: CanvasRenderingContext2D, r: CoverRect, radius: number): void {
  const k = Math.max(0, Math.min(radius, r.w / 2, r.h / 2));
  ctx.beginPath();
  ctx.moveTo(r.x + k, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, k);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, k);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, k);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, k);
  ctx.closePath();
}

/**
 * Linen: fine warp and weft threads a shade lighter and darker than the
 * cloth. Which threads show is a hash of their index, so the weave is
 * irregular and yet identical on every repaint. In a small preview the
 * threads spread out with the line weight rather than merging into a tint.
 */
function weave(ctx: CanvasRenderingContext2D, c: RulingContext, p: CoverPalette): void {
  const { width, height } = c.geometry;
  const pitch = Math.max(4, 3 * c.weight);
  ctx.lineWidth = c.weight;
  const shades: Array<[string, number]> = [
    [p.threadLight, 0],
    [p.threadDark, 1],
  ];
  for (const [color, pick] of shades) {
    ctx.beginPath();
    let i = 0;
    for (let x = pitch / 2; x < width; x += pitch, i++) {
      if (threadShade(i, 0x51) === pick) vLine(ctx, x, 0, height);
    }
    i = 0;
    for (let y = pitch / 2; y < height; y += pitch, i++) {
      if (threadShade(i, 0xa7) === pick) hLine(ctx, 0, width, y);
    }
    ctx.strokeStyle = color;
    ctx.stroke();
  }
}

/** 0 (light), 1 (dark) or 2 (not drawn) for thread `i`: a fixed hash, never `Math.random`. */
function threadShade(i: number, seed: number): number {
  let h = Math.imul(i ^ seed, 0x9e3779b1) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  return (h >>> 13) % 3;
}

/**
 * **The lines to write on**, for the templates that have them
 * (`writing-lines.ts`). Each entry repeats its painter's own arithmetic, and
 * `writing-lines.test.ts` checks every line against a rule the painter
 * actually draws, so a change to one without the other fails a test.
 * A template missing here has no lines: the ruled tools are off on it.
 */
const WRITING_LINES: Partial<Record<Ruling, (g: PageGeometry, s: number) => LineBlock[]>> = {
  "ruled-narrow": (g, s) => [evenBlock(0, g.width, s, s, g.height)],
  "ruled-wide": (g, s) => [evenBlock(0, g.width, s, s, g.height)],
  lined: (g, s) => [evenBlock(0, g.width, s, s, g.height)],
  legal: (g, s) => [evenBlock(g.width * 0.08 + 6, g.width, s, s, g.height)],
  cornell: (g, s) => {
    // Cue column and notes above the summary rule; the summary band below it.
    const all = evenBlock(0, g.width, s, s, g.height);
    const summaryY = g.height * 0.8;
    const above = all.baselines.filter((y) => y <= summaryY);
    const below = all.baselines.filter((y) => y > summaryY);
    const cueX = g.width * 0.25;
    return [
      { x0: 0, x1: cueX, pitch: s, baselines: above },
      { x0: cueX, x1: g.width, pitch: s, baselines: [...above] },
      { x0: 0, x1: g.width, pitch: s, baselines: below },
    ];
  },
  "single-column": (g, s) => [evenBlock(g.width * 0.18, g.width * 0.82, s, s, g.height)],
  "three-column": (g, s) => {
    const colW = g.width / 3;
    return [0, 1, 2].map((i) => evenBlock(i * colW, (i + 1) * colW, s, s, g.height));
  },
  "two-column": (g, s) => {
    const half = g.width / 2;
    return [evenBlock(0, half, s, s, g.height), evenBlock(half, g.width, s, s, g.height)];
  },
  "margin-left": (g, s) => [evenBlock(g.width * 0.3, g.width, s, s, g.height)],
  "margin-right": (g, s) => [evenBlock(0, g.width * 0.7, s, s, g.height)],
  "single-column-mix": (g, s) => {
    const band = g.height * 0.16;
    return [evenBlock(g.width * 0.18, g.width * 0.82, band + s, s, g.height)];
  },
  todos: (g, s) => {
    const margin = g.width * 0.07;
    const header = s * 2;
    return [evenBlock(margin, g.width - margin, header + s, s, g.height - s / 2)];
  },
  "title-date": (g, s) => {
    const margin = g.width * 0.06;
    const size = Math.max(10, Math.min(22, s * 0.55));
    const writeY = s * 2;
    const dateX = g.width * 0.66;
    return [
      { x0: margin + size * 3.2, x1: dateX - size, pitch: s, baselines: [writeY] },
      { x0: dateX + size * 2.9, x1: g.width - margin, pitch: s, baselines: [writeY] },
      evenBlock(0, g.width, s * 3 + s, s, g.height),
    ];
  },
  handwriting: (g, s) => {
    // One line per practice group, on its baseline; a group is 4.4 pitches.
    const margin = g.width * 0.05;
    const baselines: number[] = [];
    for (let y = s * 2; y + s * 2 < g.height - s; y += s * 4.4) baselines.push(y + s * 2);
    return [{ x0: margin, x1: g.width - margin, pitch: s * 4.4, baselines }];
  },
  "meeting-notes": (g, s) => {
    const margin = g.width * 0.06;
    const size = Math.max(10, Math.min(20, s * 0.5));
    const dateX = g.width * 0.66;
    const first = s * 1.6;
    const second = first + s * 1.2;
    const header = second + s * 0.8;
    const actions = Math.max(header + s * 3, g.height * 0.7);
    return [
      { x0: margin + size * 4.8, x1: dateX - size, pitch: s, baselines: [first] },
      { x0: dateX + size * 2.9, x1: g.width - margin, pitch: s, baselines: [first] },
      { x0: margin + size * 6, x1: g.width - margin, pitch: s, baselines: [second] },
      evenBlock(margin, g.width - margin, header + s * 1.5, s, actions - s / 2),
      evenBlock(margin, g.width - margin, actions + s * 1.5, s, g.height - margin),
    ];
  },
};

/**
 * The lines a page with this backdrop is written on, or none: PDF pages,
 * blank paper, grids, planners, music and covers have no lines, and nor
 * has a rotated page, whose lines run down it (`model/page-turn.ts`).
 */
export function writingLines(backdrop: Backdrop, geometry: PageGeometry): LineBlock[] {
  if (backdrop.kind === "pdf" || backdrop.turn !== undefined) return [];
  if (!Object.prototype.hasOwnProperty.call(WRITING_LINES, backdrop.kind)) return [];
  const plan = WRITING_LINES[backdrop.kind];
  if (!plan) return [];
  const spacing = resolveSpacing(backdrop.spacing, backdrop.kind);
  // Designed paper rules only its ruled area, from that area's corner.
  const area = ruledArea(backdrop, geometry);
  if (area) {
    if (area.w <= 0 || area.h <= 0) return [];
    return plan({ width: area.w, height: area.h }, spacing)
      .map((block) => ({
        ...block,
        x0: block.x0 + area.x,
        x1: block.x1 + area.x,
        baselines: block.baselines.map((y) => y + area.y),
      }))
      .filter((block) => block.baselines.length > 0);
  }
  const blocks = plan(geometry, spacing);
  return blocks.filter((block) => block.baselines.length > 0);
}

/** The printed weekday names, in the language in use (read where a page is painted). */
function weekdays(): string[] {
  return [
    t("surface.paper.weekday.mon"),
    t("surface.paper.weekday.tue"),
    t("surface.paper.weekday.wed"),
    t("surface.paper.weekday.thu"),
    t("surface.paper.weekday.fri"),
    t("surface.paper.weekday.sat"),
    t("surface.paper.weekday.sun"),
  ];
}

/**
 * One ruled row with a checkbox: the rule at `y`, and a box of side `box`
 * centred in the row above it, at the left.
 */
function checkboxRow(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  y: number,
  spacing: number,
  box: number,
): void {
  hLine(ctx, x0, x1, y);
  ctx.rect(crisp(x0 + 4), crisp(y - spacing / 2 - box / 2), box, box);
}

/**
 * The segment from (x0, y0) to (x1, y1), cut to the page (Liang–Barsky), or
 * nothing when it misses the page. Slanted rules are clipped here rather
 * than by a canvas clip, so no path point lies off the page.
 */
function clippedLine(
  ctx: CanvasRenderingContext2D,
  g: PageGeometry,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const edges: Array<[number, number]> = [
    [-dx, x0],
    [dx, g.width - x0],
    [-dy, y0],
    [dy, g.height - y0],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return;
  }
  // Clamped as well: the division above can land a hair outside the page.
  const x = (t: number): number => Math.max(0, Math.min(g.width, x0 + dx * t));
  const y = (t: number): number => Math.max(0, Math.min(g.height, y0 + dy * t));
  const [ax, ay, bx, by] = [x(t0), y(t0), x(t1), y(t1)];
  // A segment lying along the page edge would draw half a rule: skip it.
  const onEdge = (u: number, v: number, max: number): boolean => u === v && (u <= 0 || u >= max);
  if (onEdge(ay, by, g.height) || onEdge(ax, bx, g.width)) return;
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
}

/**
 * The points of an isometric lattice of side `spacing` inside the page:
 * columns `spacing·√3/2` apart, odd columns dropped half a pitch.
 */
export function isometricPoints(g: PageGeometry, spacing: number): Array<[number, number]> {
  const dx = (spacing * Math.sqrt(3)) / 2;
  const points: Array<[number, number]> = [];
  for (let k = 1; k * dx < g.width; k++) {
    for (let y = k % 2 === 0 ? spacing : spacing / 2; y < g.height; y += spacing) {
      points.push([k * dx, y]);
    }
  }
  return points;
}

/** One full-pixel horizontal rule from `x0` to `x1`. */
function hLine(ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number): void {
  const py = crisp(y);
  ctx.moveTo(x0, py);
  ctx.lineTo(x1, py);
}

/** One full-pixel vertical rule from `y0` to `y1`. */
function vLine(ctx: CanvasRenderingContext2D, x: number, y0: number, y1: number): void {
  const px = crisp(x);
  ctx.moveTo(px, y0);
  ctx.lineTo(px, y1);
}

/**
 * Staves of `lines` rules, `c.spacing` apart, separated by `gap`, each closed
 * by a bar line at both ends. Returns each staff's top y.
 */
function staves(
  ctx: CanvasRenderingContext2D,
  c: RulingContext,
  lines: number,
  gap: number,
): number[] {
  const { width, height } = c.geometry;
  const margin = width * 0.06;
  const staff = c.spacing * (lines - 1);
  const tops: number[] = [];
  for (let y = margin * 1.5; y + staff < height - margin; y += staff + gap) {
    for (let i = 0; i < lines; i++) hLine(ctx, margin, width - margin, y + i * c.spacing);
    vLine(ctx, margin, y, y + staff);
    vLine(ctx, width - margin, y, y + staff);
    tops.push(y);
  }
  return tops;
}

/**
 * Printed labels on a planner page (weekday names, the TAB clef), in the
 * theme's marker colour. A real font stack: canvas `font` does not resolve
 * CSS variables.
 */
function paintLabels(
  ctx: CanvasRenderingContext2D,
  c: RulingContext,
  labels: readonly { text: string; x: number; y: number }[],
  size: number,
  align: CanvasTextAlign,
): void {
  ctx.save();
  ctx.fillStyle = c.theme.marker;
  ctx.font = `600 ${Math.round(size)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textBaseline = "top";
  ctx.textAlign = align;
  for (const label of labels) ctx.fillText(label.text, label.x, label.y);
  ctx.restore();
}

/** Ruling entry, or the plain-rules fallback for a ruling we do not know. */
function rulingEntry(ruling: Ruling): { spacing: number; draw: RulingPainter } {
  // Own-property check: `RULINGS["toString"]` returns the inherited function,
  // which is truthy, so `??` never fired and the caller threw
  // "entry.draw is not a function". Contract §4 says an unresolvable backdrop
  // degrades, never throws.
  const entry = Object.prototype.hasOwnProperty.call(RULINGS, ruling) ? RULINGS[ruling] : undefined;
  return entry ?? { spacing: DEFAULT_SPACING, draw: horizontalRules };
}

/**
 * The rulings that are one pattern repeated over the whole page, which run
 * on over a join of joined pages. Papers laid out from an edge (a Cornell
 * cue column, a header, music systems) keep their own layout per page.
 */
export const PHASED_RULINGS: ReadonlySet<Ruling> = new Set<Ruling>([
  "squared",
  "grid",
  "dotted",
  "ruled-narrow",
  "ruled-wide",
  "lined",
]);

/**
 * Draw a synthetic backdrop's ruling on top of the already-filled paper.
 * `blank` draws nothing, by design.
 *
 * One beginPath/stroke pair for the whole page: a ruled page carries ~50 rules
 * and this runs on every scroll frame on an iPad.
 */
export function drawSyntheticRules(
  ctx: CanvasRenderingContext2D,
  backdrop: SyntheticBackdrop,
  geometry: PageGeometry,
  theme: PaperTheme,
  weight = 1,
  phase?: { x: number; y: number },
  /** The part of the page being painted (a tile): the pattern draws only there. */
  region?: RulingRegion,
): void {
  const paper = backdrop;
  const entry = rulingEntry(paper.kind);
  const spacing = resolveSpacing(paper.spacing, paper.kind);
  const look = pageLook(backdrop, theme);
  // A heavy preview weight must not fill the gaps of a dense ruling (music
  // staves are 12 px apart): keep a line under a quarter of its pitch.
  const requested = Number.isFinite(weight) && weight > 0 ? weight : 1;
  const context: RulingContext = {
    geometry,
    spacing,
    color:
      paper.color === undefined
        ? look.theme.rule
        : look.night
          ? nightRule(paper.color)
          : paper.color,
    weight: Math.max(1, Math.min(requested, spacing / 4)),
    requestedWeight: requested,
    theme: look.theme,
    paper: look.paper,
  };
  if (phase && PHASED_RULINGS.has(paper.kind) && !ruledArea(paper, geometry)) {
    context.phase = phase;
  }
  if (region) context.region = region;

  ctx.save();
  // Designed paper: the ruling stops at the margins and the blank band, and
  // starts from the corner they leave (`model/paper-extras.ts`).
  const area = ruledArea(paper, geometry);
  if (area) {
    ctx.beginPath();
    ctx.rect(area.x, area.y, area.w, area.h);
    ctx.clip();
    ctx.translate(area.x, area.y);
    context.geometry = { width: area.w, height: area.h };
    if (region) {
      context.region = {
        minX: region.minX - area.x,
        minY: region.minY - area.y,
        maxX: region.maxX - area.x,
        maxY: region.maxY - area.y,
      };
    }
  }
  ctx.strokeStyle = context.color;
  ctx.fillStyle = context.color;
  ctx.lineWidth = RULE_WIDTH * context.weight;
  ctx.beginPath();
  if ((!area || (area.w > 0 && area.h > 0)) && entry.draw(ctx, context) !== "painted") {
    ctx.stroke();
  }
  ctx.restore();
}

/** Designed paper's grain, under the ruling; only the cells `region` shows, when given. */
function drawTexture(
  ctx: CanvasRenderingContext2D,
  texture: PaperTexture,
  geometry: PageGeometry,
  weight: number,
  paper: string,
  region?: TextureRegion,
): void {
  const marks = textureMarks(texture, geometry, region, weight);
  const spec = TEXTURES[texture];
  const inks = isDarkTextureGround(paper) ? spec.onDark : spec.onLight;
  ctx.save();
  for (const [rects, color] of [
    [marks.dark, inks.dark],
    [marks.light, inks.light],
  ] as const) {
    if (rects.length === 0) continue;
    ctx.beginPath();
    for (let i = 0; i + 3 < rects.length; i += 4) {
      ctx.rect(rects[i], rects[i + 1], rects[i + 2], rects[i + 3]);
    }
    ctx.fillStyle = color;
    ctx.fill();
  }
  if (marks.fibres.length > 0) {
    ctx.beginPath();
    for (let i = 0; i + 3 < marks.fibres.length; i += 4) {
      ctx.moveTo(marks.fibres[i], marks.fibres[i + 1]);
      ctx.lineTo(marks.fibres[i + 2], marks.fibres[i + 3]);
    }
    ctx.strokeStyle = inks.fibre;
    ctx.lineWidth = marks.fibreWidth;
    ctx.stroke();
  }
  ctx.restore();
}

/** Designed paper's margin lines, over the ruling, in the page's look. */
function drawMarginLines(
  ctx: CanvasRenderingContext2D,
  backdrop: SyntheticBackdrop,
  geometry: PageGeometry,
  night: boolean,
  weight: number,
): void {
  const plan = marginLinePlan(backdrop, geometry);
  if (!plan) return;
  ctx.save();
  ctx.strokeStyle = night ? nightRule(plan.color) : plan.color;
  ctx.lineWidth = RULE_WIDTH * Math.max(1, weight);
  ctx.beginPath();
  for (const x of plan.xs) {
    const px = crisp(x);
    ctx.moveTo(px, plan.y0);
    ctx.lineTo(px, plan.y1);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Paper + ruling in one call. `weight` thickens rules and dots for a small
 * preview, where a 1 page-px rule would shrink below a device pixel and vanish.
 */
export function drawSynthetic(
  ctx: CanvasRenderingContext2D,
  backdrop: SyntheticBackdrop,
  geometry: PageGeometry,
  theme: PaperTheme,
  weight = 1,
  /** The part of the page being painted (a tile), so the grain and the ruling draw only there. */
  region?: TextureRegion,
  /** Joined pages: where this page lies in its run ({@link RulingContext.phase}). */
  phase?: { x: number; y: number },
): void {
  const look = pageLook(backdrop, theme);
  fillPaper(ctx, geometry, theme, look.paper);
  if (backdrop.texture === "fine" || backdrop.texture === "heavy") {
    drawTexture(ctx, backdrop.texture, geometry, weight, look.paper, region);
  }
  drawSyntheticRules(ctx, backdrop, geometry, theme, weight, phase, region);
  if (backdrop.marginLines) drawMarginLines(ctx, backdrop, geometry, look.night, weight);
  if (backdrop.printed?.length) drawPrinted(ctx, backdrop.printed, look.night);
}

/** Printed text's colour when it names none: the grey of a printed prompt. */
export const PRINTED_COLOR = "#7a7a7a";
/**
 * The printed text's typeface. A canvas font is a CSS shorthand that cannot
 * read a CSS variable (ledger), so it names real families: the system's.
 */
const PRINTED_FONT =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** Text printed on the paper, one line each, from its baseline; `night` as {@link pageLook}. */
function drawPrinted(
  ctx: CanvasRenderingContext2D,
  lines: readonly PrintedText[],
  night: boolean,
): void {
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  for (const line of lines) {
    ctx.font = `${line.bold ? "600 " : ""}${line.size}px ${PRINTED_FONT}`;
    ctx.fillStyle = shownColor(line.color ?? PRINTED_COLOR, night);
    ctx.fillText(line.text, line.x, line.y);
  }
  ctx.restore();
}

/** A very long vault path stops here: the box stays a label, not a page of text. */
const MISSING_LINES = 5;

/**
 * Placeholder drawn when a PDF backdrop cannot be resolved (file missing,
 * page index out of range, pdf.js unavailable).
 *
 * The page is still a page and **the ink is still drawn on top** — losing a
 * user's annotations because a backdrop failed to resolve is never acceptable
 * (contracts/api.md §4).
 */
export function drawMissingSource(
  ctx: CanvasRenderingContext2D,
  geometry: PageGeometry,
  theme: PaperTheme,
  label: string,
): void {
  fillPaper(ctx, geometry, theme);

  // Sized to the page, so it can be read with the whole page in view, and near
  // the top, so a portrait page shows it before it is scrolled.
  const size = Math.max(12, Math.min(40, geometry.width * 0.032));
  const pad = size;
  const maxText = Math.max(size, Math.min(size * 26, geometry.width - pad * 4));

  ctx.save();
  // Canvas `font` is a CSS font shorthand string, not a style declaration:
  // `var(--…)` does not resolve here, so name real families.
  ctx.font = `${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textBaseline = "middle";
  // Never "start": on a canvas in a right-to-left interface that is the right.
  ctx.textAlign = "center";
  const measure = (text: string): number => ctx.measureText(text).width;
  const wrapped = wrapText(label, maxText, measure).map((line) => line.text.trim());
  // Too long for the box: the middle goes, so the file's name at the end stays.
  const lines =
    wrapped.length <= MISSING_LINES
      ? wrapped
      : [...wrapped.slice(0, 2), "…", ...wrapped.slice(3 - MISSING_LINES)];
  const pitch = size * 1.4;
  const boxW = Math.min(geometry.width - pad * 2, Math.max(...lines.map(measure)) + pad * 2);
  const boxH = lines.length * pitch + pad;
  const left = (geometry.width - boxW) / 2;
  const top = Math.max(pad, geometry.height * 0.16);

  ctx.fillStyle = theme.marker;
  ctx.globalAlpha = 0.12;
  ctx.fillRect(left, top, boxW, boxH);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = theme.marker;
  ctx.lineWidth = Math.max(1, size / 16);
  ctx.setLineDash([size / 4, size / 5]);
  ctx.strokeRect(left, top, boxW, boxH);
  ctx.setLineDash([]);
  ctx.fillStyle = theme.marker;
  lines.forEach((line, i) => {
    ctx.fillText(line, geometry.width / 2, top + pad / 2 + pitch * (i + 0.5));
  });
  ctx.restore();
}

/**
 * A {@link BackdropRenderer} that can only do synthetic paper. A `pdf` backdrop
 * falls back to the "missing source" placeholder, which is the honest result
 * when there is no vault to read the file from (inline embeds, tests).
 */
export class SyntheticBackdropRenderer implements BackdropRenderer {
  constructor(private theme: PaperTheme = LIGHT_PAPER) {}

  setTheme(theme: PaperTheme): void {
    this.theme = theme;
  }

  draw(ctx: CanvasRenderingContext2D, backdrop: Backdrop, geometry: PageGeometry): Promise<void> {
    if (backdrop.kind === "pdf") {
      drawMissingSource(
        ctx,
        geometry,
        this.theme,
        t("surface.paper.pdfUnavailable", { path: backdrop.path }),
      );
    } else {
      drawSynthetic(ctx, backdrop, geometry, this.theme);
    }
    return Promise.resolve();
  }
}

/**
 * Whether the tool bar shows its colours as on a night page, for `page`,
 * the page in view: only when that page itself is shown inverted. A page
 * whose own paper is dark keeps its ink as stored, so its swatches do too.
 * No page yet: as the theme says.
 */
export function swatchesNight(
  page: { backdrop: Backdrop } | undefined,
  theme: PaperTheme,
): boolean {
  return page ? pageLook(page.backdrop, theme).night : theme.night === true;
}
