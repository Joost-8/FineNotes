/**
 * How a page's margin paper (`model/page-margin.ts`) is ruled: its lines,
 * squares or dots continue the page's own (FineNotes#164). On a paper page
 * ruled evenly from its top (lined, squared, dotted and the column papers)
 * the margin takes the page's pitch and starts counting where the page
 * does, so a line in the margin is level with a line on the page at any
 * spacing. A PDF page, or a paper with its own layout (planners, music,
 * covers), has no pitch to follow: the margin paper keeps its own default.
 * A pitch set in the Margin popover (`marginSpacing`) wins over both.
 *
 * PURE: no DOM.
 */

import type { Page, Ruling, SyntheticBackdrop } from "../model/document";
import { pdfFrameOf } from "../model/document";
import {
  type MarginPaperChoice,
  marginBackdrop,
  marginPaperOf,
  marginRuling,
  marginSpacingOf,
} from "../model/page-margin";
import { ruledArea } from "../model/paper-extras";
import { resolveSpacing } from "./backdrop";

/** Papers whose rules (or dots) repeat at their pitch from the top of the ruled area. */
const EVEN_RULINGS: ReadonlySet<Ruling> = new Set<Ruling>([
  "ruled-narrow",
  "ruled-wide",
  "lined",
  "squared",
  "grid",
  "dotted",
  "graph",
  "cornell",
  "legal",
  "single-column",
  "two-column",
  "three-column",
  "margin-left",
  "margin-right",
]);

/** The page's own pitch the margin follows, page px; null where there is none to follow. */
export function followedSpacing(page: Page): number | null {
  const backdrop = page.backdrop;
  if (backdrop.kind === "pdf" || !EVEN_RULINGS.has(backdrop.kind)) return null;
  return resolveSpacing(backdrop.spacing, backdrop.kind);
}

/**
 * The pitch a margin of `paper` (default: the page's own) is drawn at when
 * nothing is set, page px; null for plain paper.
 */
export function defaultMarginSpacing(
  page: Page,
  paper: MarginPaperChoice = marginPaperOf(page),
): number | null {
  const ruling = marginRuling(paper);
  if (!ruling) return null;
  return followedSpacing(page) ?? resolveSpacing(undefined, ruling);
}

/** The pitch the margin is drawn at, page px; null without a ruled margin. */
export function marginSpacing(page: Page): number | null {
  if (!marginBackdrop(page)) return null;
  return marginSpacingOf(page) ?? defaultMarginSpacing(page);
}

/**
 * The pitch to store for `spacing` (page px) set on `page`'s margin of
 * `paper`: null (follow) when it is what that margin draws without one, so
 * nothing is stored that changes nothing; else `spacing`, to two decimals.
 */
export function storedMarginSpacing(
  page: Page,
  paper: MarginPaperChoice,
  spacing: number,
): number | null {
  const pitch = Math.round(spacing * 100) / 100;
  const own = defaultMarginSpacing(page, paper);
  return own !== null && Math.abs(own - pitch) < 0.005 ? null : pitch;
}

/** The paper to draw in the margins, its pitch resolved; null for plain. */
export function marginPaper(page: Page): SyntheticBackdrop | null {
  const margin = marginBackdrop(page);
  if (!margin) return null;
  const spacing = marginSpacing(page);
  return spacing === null ? margin : { ...margin, spacing };
}

/**
 * Where the room's lines run on the page, page px: one line through
 * `origin`, then every `spacing`. Every strip counts from this one origin,
 * so the room beside and the room below meet: the page's own ruled area
 * where the margin follows it (a line in the room is level with a line on
 * the page), else the frame's corner (a PDF's room starts level with the
 * slide). Null without a ruled margin.
 */
export function marginGrid(
  page: Page,
): { origin: { x: number; y: number }; spacing: number } | null {
  const spacing = marginSpacing(page);
  if (spacing === null) return null;
  const own = page.backdrop;
  const frame = pdfFrameOf(own, page.geometry);
  const followed = followedSpacing(page);
  const area =
    own.kind !== "pdf" && followed !== null && Math.abs(followed - spacing) < 0.005
      ? ruledArea(own, { width: frame.width, height: frame.height })
      : null;
  return { origin: { x: frame.x + (area?.x ?? 0), y: frame.y + (area?.y ?? 0) }, spacing };
}

/**
 * The painter's phase (`RulingContext.phase`) for a strip of the room that
 * begins at `at` on the page: its lines fall on {@link marginGrid}'s. A line
 * on the strip's own edge is drawn, so where two strips meet on a line,
 * that line is there (the strip before stops short of its edge).
 */
export function marginPhase(
  page: Page,
  at: { x: number; y: number },
): { x: number; y: number } | undefined {
  const grid = marginGrid(page);
  if (!grid) return undefined;
  const offset = (start: number, origin: number): number => {
    const o = (((start - origin) % grid.spacing) + grid.spacing) % grid.spacing;
    // On a line (or within a hair of one): an offset of a whole pitch draws it at 0.
    return o < 1e-6 || o > grid.spacing - 1e-6 ? grid.spacing : o;
  };
  return { x: offset(at.x, grid.origin.x), y: offset(at.y, grid.origin.y) };
}
