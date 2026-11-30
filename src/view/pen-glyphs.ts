/**
 * The pen pill's glyphs: an outline icon for each pen type, and the width
 * buttons drawn as short level bars, their ends in that pen's character (the
 * fountain pen fine at both ends, the ballpoint round, the brush lifting off,
 * the calligraphy pen cut at its nib, the highlighter square), and the size
 * preview's sample stroke.
 *
 * PURE: shapes as SVG data; the toolbar makes the elements.
 */

import { relativeLuminance } from "../model/cover";

/** The pen types a glyph exists for (`PenTypeSpec.id`). */
export type GlyphPen = "fountain" | "ball" | "brush" | "calligraphy" | "highlighter";

/** A filled piece of a pen. Ink faces can follow the selected ink colour. */
export interface GlyphPart {
  attrs: Record<string, string>;
  ink?: "base" | "facet";
}

/** The pen icons' view box. */
export const PEN_ICON_BOX = 24;

/** The pens are drawn upright, then tilted around the centre. */
const TILT = "rotate(45 12 12)";

type Faces = readonly [face: string, facet: string];

const COLLAR: Faces = [
  "M7.2 3.1A1.5 1.5 0 0 1 8.7 1.6H15.3A1.5 1.5 0 0 1 16.8 3.1V4.9Q16.8 5.4 16.3 5.4H7.7Q7.2 5.4 7.2 4.9Z",
  "M12 1.6H15.3A1.5 1.5 0 0 1 16.8 3.1V4.9Q16.8 5.4 16.3 5.4H12Z",
];
const HIGHLIGHTER_COLLAR: Faces = [
  "M6.4 3.1A1.5 1.5 0 0 1 7.9 1.6H16.1A1.5 1.5 0 0 1 17.6 3.1V4.9Q17.6 5.4 17.1 5.4H6.9Q6.4 5.4 6.4 4.9Z",
  "M12 1.6H16.1A1.5 1.5 0 0 1 17.6 3.1V4.9Q17.6 5.4 17.1 5.4H12Z",
];
const GRIPS: Partial<Record<GlyphPen, Faces>> = {
  ball: [
    "M7.9 6.8H16.1Q16.7 6.8 16.6 7.45L15.55 11.65Q15.4 12.15 14.9 12.15H9.1Q8.6 12.15 8.45 11.65L7.4 7.45Q7.3 6.8 7.9 6.8Z",
    "M12 6.8H16.1Q16.7 6.8 16.6 7.45L15.55 11.65Q15.4 12.15 14.9 12.15H12Z",
  ],
  highlighter: [
    "M7.7 6.8H16.3Q16.82 6.8 16.64 7.33L16.03 9.03Q15.9 9.45 15.45 9.45H8.55Q8.1 9.45 7.97 9.03L7.36 7.33Q7.18 6.8 7.7 6.8Z",
    "M12 6.8H16.3Q16.82 6.8 16.64 7.33L16.03 9.03Q15.9 9.45 15.45 9.45H12Z",
  ],
};
const TIPS: Record<GlyphPen, Faces> = {
  ball: [
    "M9.66 13.55H14.34Q14.96 13.55 14.82 14.16L13.19 20.08Q13.14 20.25 13.14 20.45V20.75A1.14 1.14 0 0 1 10.86 20.75V20.45Q10.86 20.25 10.81 20.08L9.18 14.16Q9.04 13.55 9.66 13.55Z",
    "M12 13.55H14.34Q14.96 13.55 14.82 14.16L13.19 20.08Q13.14 20.25 13.14 20.45V20.75A1.14 1.14 0 0 1 12 21.89Z",
  ],
  brush: [
    "M8.15 6.8H15.85Q16.3 6.8 16.45 7.25C18.45 12.65 15.5 18.6 9.9 21.9C10.6 17.95 7.1 13.65 7.6 7.35Q7.65 6.8 8.15 6.8Z",
    "M12 6.8H15.85Q16.3 6.8 16.45 7.25C18.45 12.65 15.5 18.6 9.9 21.9C12.25 17.7 12.95 12.15 12 6.8Z",
  ],
  calligraphy: [
    "M8.25 6.8H15.75Q16.2 6.8 16.34 7.22L17.4 11.9Q17.54 12.45 17.39 13L16.48 17.3Q16.41 17.64 16.1 17.77L8.2 21.52Q7.68 21.76 7.62 21.19L6.59 12.95Q6.5 12.35 6.64 11.8L7.68 7.25Q7.79 6.8 8.25 6.8Z M12 10.04A1.12 1.12 0 1 0 12 12.28A1.12 1.12 0 1 0 12 10.04Z",
    "M12 6.8H15.75Q16.2 6.8 16.34 7.22L17.4 11.9Q17.54 12.45 17.39 13L16.48 17.3Q16.41 17.64 16.1 17.77L12 19.72V12.28A1.12 1.12 0 0 0 12 10.04Z",
  ],
  fountain: [
    "M8.3 6.8H15.7Q16.1 6.8 16.35 7.25C18.2 9.8 18.55 12.5 17.2 15.1C16 17.45 14.4 19.6 12.65 21.9V14.45A1.5 1.5 0 1 0 11.35 14.45V21.9C9.6 19.6 8 17.45 6.8 15.1C5.45 12.5 5.8 9.8 7.65 7.25Q7.9 6.8 8.3 6.8Z",
    "M12 6.8H15.7Q16.1 6.8 16.35 7.25C18.2 9.8 18.55 12.5 17.2 15.1C16 17.45 14.4 19.6 12.65 21.9V14.45A1.5 1.5 0 0 0 12 11.6Z",
  ],
  highlighter: [
    "M8.37 10.85H15.63Q16.15 10.85 16.15 11.37V18.35Q16.15 18.65 15.86 18.77L8.46 21.69Q7.85 21.93 7.85 21.27V11.37Q7.85 10.85 8.37 10.85Z",
    "M12 10.85H15.63Q16.15 10.85 16.15 11.37V18.35Q16.15 18.65 15.86 18.77L12 20.3Z",
  ],
};

function body([face, facet]: Faces): GlyphPart[] {
  return [
    { attrs: { d: face, transform: TILT, fill: "currentColor" } },
    {
      attrs: {
        d: facet,
        transform: TILT,
        fill: "var(--gob-icon-body-facet, rgba(128,128,128,0.22))",
      },
    },
  ];
}

/** The two faces of each piece, from collar to tip. Unknown pens use fountain. */
export function penIconParts(pen: string): GlyphPart[] {
  const type = Object.prototype.hasOwnProperty.call(TIPS, pen) ? (pen as GlyphPen) : "fountain";
  const grip = GRIPS[type];
  const [face, facet] = TIPS[type];
  return [
    ...body(type === "highlighter" ? HIGHLIGHTER_COLLAR : COLLAR),
    ...(grip ? body(grip) : []),
    { attrs: { d: face, transform: TILT, stroke: "none" }, ink: "base" },
    { attrs: { d: facet, transform: TILT, stroke: "none" }, ink: "facet" },
  ];
}

/**
 * Whether ink of this colour would vanish into the bar behind it (black ink
 * on a dark theme, white or pale yellow on a light one). Its parts then get
 * a rim in the icon's own colour, so the pen's shape still reads.
 */
export function inkNeedsRim(ink: string, darkTheme: boolean): boolean {
  const luminance = relativeLuminance(ink);
  return darkTheme ? luminance < 0.06 : luminance > 0.75;
}

/** The width glyphs' view box. */
export const SWOOSH_WIDTH = 30;
export const SWOOSH_HEIGHT = 24;

/** A width button's stroke: a filled outline, or a path stroked at one width. */
export interface Swoosh {
  d: string;
  /** Stroked at this width (ballpoint, highlighter); absent for a filled outline. */
  strokeWidth?: number;
  cap?: "round" | "butt";
  opacity?: number;
}

/** Points along the stroke for a tapered outline. */
const SAMPLES = 20;

/** The thinnest a width mark is drawn, glyph px: below it a line is not there at all. */
const MIN_THICKNESS = 0.25;

/**
 * The thickest a width bar is drawn true size, glyph px: thicker, a 20 px
 * bar would read as a blob. A control whose widest mark is past it shrinks
 * its marks together (`fitMarks`).
 */
export const WIDTH_MARK_LIMIT = 18;

/**
 * A width mark's thickness, glyph px (one is a screen px): the stroke's own
 * width on screen, so the mark is the line it writes, up to
 * {@link WIDTH_MARK_LIMIT}.
 */
export function glyphThickness(screenPx: number): number {
  if (!Number.isFinite(screenPx)) return 1.5;
  return Math.max(MIN_THICKNESS, Math.min(WIDTH_MARK_LIMIT, screenPx));
}

/**
 * The marks of one control (the pill's widths, the popover's eraser sizes),
 * `sizes` screen px each as the ink or the eraser is on the page now: true
 * size while the largest fits `limit`, the box it is drawn in. Past it they
 * shrink together, so the sizes keep their ratios and stay apart; `scaled`
 * says they did. Shrunk, they are still drawn as solid ink (Joost,
 * 2026-10-30): the ratios already say which is which.
 */
export function fitMarks(
  sizes: readonly number[],
  limit: number,
): { sizes: number[]; scaled: boolean } {
  const largest = Math.max(0, ...sizes.filter((size) => Number.isFinite(size) && size > 0));
  if (!(limit > 0) || largest <= limit) return { sizes: [...sizes], scaled: false };
  const factor = limit / largest;
  return { sizes: sizes.map((size) => size * factor), scaled: true };
}

/** A cubic Bézier: start, two control points, end. */
type Curve = readonly [readonly number[], readonly number[], readonly number[], readonly number[]];

function at(curve: Curve, t: number): { x: number; y: number; dx: number; dy: number } {
  const [P0, P1, P2, P3] = curve;
  const u = 1 - t;
  const x = u * u * u * P0[0] + 3 * u * u * t * P1[0] + 3 * u * t * t * P2[0] + t * t * t * P3[0];
  const y = u * u * u * P0[1] + 3 * u * u * t * P1[1] + 3 * u * t * t * P2[1] + t * t * t * P3[1];
  const dx =
    3 * u * u * (P1[0] - P0[0]) + 6 * u * t * (P2[0] - P1[0]) + 3 * t * t * (P3[0] - P2[0]);
  const dy =
    3 * u * u * (P1[1] - P0[1]) + 6 * u * t * (P2[1] - P1[1]) + 3 * t * t * (P3[1] - P2[1]);
  return { x, y, dx, dy };
}

const n = (value: number): string => String(Math.round(value * 100) / 100);

/** A curve as an SVG path. */
function centre(curve: Curve): string {
  const [P0, P1, P2, P3] = curve.map((p) => `${n(p[0])} ${n(p[1])}`);
  return `M${P0}C${P1} ${P2} ${P3}`;
}

/** A filled outline around `curve`, `half(t)` wide on each side. */
function outline(curve: Curve, half: (t: number) => number): string {
  const left: string[] = [];
  const right: string[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const p = at(curve, t);
    const length = Math.hypot(p.dx, p.dy) || 1;
    const nx = -p.dy / length;
    const ny = p.dx / length;
    const w = half(t);
    left.push(`${n(p.x + nx * w)} ${n(p.y + ny * w)}`);
    right.push(`${n(p.x - nx * w)} ${n(p.y - ny * w)}`);
  }
  return `M${left.join("L")}L${right.reverse().join("L")}Z`;
}

/**
 * Each pen's thickness along a stroke, as a share of its full width at `t`
 * from 0 (pen down) to 1 (pen up). Null: one even width (the ballpoint and
 * the highlighter).
 */
function profile(pen: string): ((t: number) => number) | null {
  switch (pen) {
    case "ball":
    case "highlighter":
      return null;
    case "calligraphy":
      // A flat nib on a curve: thick across it, thin along it, twice over.
      return (t) => 0.2 + 0.8 * Math.abs(Math.sin(Math.PI * 2 * t + 0.6));
    case "brush":
      // Pressed down at the start, lifting off to a point.
      return (t) => (t < 0.12 ? 0.6 + (0.4 * t) / 0.12 : 1 - (0.9 * (t - 0.12)) / 0.88);
    default:
      // A fountain pen's swell: fine at both ends, full in the middle.
      return (t) => 0.2 + 0.8 * Math.sin(Math.PI * t);
  }
}

/** A stroke along `curve` in `pen`'s character, `thick` at its fullest. */
function penStroke(pen: string, curve: Curve, thick: number, highlighterOpacity: number): Swoosh {
  // The highlighter: a flat, translucent band.
  if (pen === "highlighter") {
    return { d: centre(curve), strokeWidth: thick, cap: "butt", opacity: highlighterOpacity };
  }
  const shape = profile(pen);
  if (!shape) return { d: centre(curve), strokeWidth: thick, cap: "round" };
  return { d: outline(curve, (t) => (thick / 2) * shape(t)) };
}

/** A width bar's length, glyph px, its ends included: one length at every width. */
export const WIDTH_BAR = 20;

/** The bar's two ends, centred in the glyph. */
const BAR_LEFT = (SWOOSH_WIDTH - WIDTH_BAR) / 2;
const BAR_RIGHT = BAR_LEFT + WIDTH_BAR;
const MID = SWOOSH_HEIGHT / 2;

/** The bar as a straight "curve", for {@link outline}. */
const BAR_LINE: Curve = [
  [BAR_LEFT, MID],
  [BAR_LEFT + WIDTH_BAR / 3, MID],
  [BAR_LEFT + (2 * WIDTH_BAR) / 3, MID],
  [BAR_RIGHT, MID],
];

/** The calligraphy pen's nib angle, degrees (its `PenTypeSpec.nib`). */
const NIB_DEGREES = 40;

/**
 * The width bar's thickness along it, as a share of its full width at `t`
 * from 0 (left end) to 1 (right end), for the pens drawn as an outline.
 */
function barProfile(pen: string): (t: number) => number {
  if (pen === "brush") {
    // Pressed down to a round start, lifting off to a point.
    return (t) =>
      t < 0.15 ? Math.sqrt(1 - ((0.15 - t) / 0.15) ** 2) : 1 - 0.88 * ((t - 0.15) / 0.85) ** 1.3;
  }
  // A fountain pen's line: fine at both ends, the nib's width in the middle.
  return (t) => 0.18 + 0.82 * Math.sin(Math.PI * t) ** 0.6;
}

/**
 * The width button for a stroke `thickness` screen px wide, with pen `pen`:
 * a short level bar, as Goodnotes draws its widths, its ends in the pen's
 * character. Round for the ballpoint, fine at both ends for the fountain
 * pen, a round start lifting off to a point for the brush, cut at the nib's
 * angle for the calligraphy pen, square and see-through for the
 * highlighter (Joost, 2026-11-08: "B, bars with ends"). Its full height is
 * the stroke's width on screen, up to {@link WIDTH_MARK_LIMIT}.
 */
export function swoosh(pen: string, thickness: number): Swoosh {
  const w = glyphThickness(thickness);
  const r = w / 2;
  switch (pen) {
    case "ball": {
      // Round caps reach past the line's ends: shorten it so the bar is one length.
      const inset = Math.min(WIDTH_BAR / 2, r);
      return {
        d: `M${n(BAR_LEFT + inset)} ${MID}H${n(BAR_RIGHT - inset)}`,
        strokeWidth: w,
        cap: "round",
      };
    }
    case "highlighter":
      return { d: `M${BAR_LEFT} ${MID}H${BAR_RIGHT}`, strokeWidth: w, cap: "butt", opacity: 0.55 };
    case "calligraphy": {
      // Both ends cut at the nib's 40°, rising to the right (Joost,
      // 2026-11-08: "calligraphy should go up"), until the cuts would leave
      // too short a band; steeper past that.
      const slant = Math.min(w / Math.tan((NIB_DEGREES * Math.PI) / 180), WIDTH_BAR / 2 - 1);
      const top = MID - r;
      const bottom = MID + r;
      return {
        d:
          `M${n(BAR_LEFT + slant)} ${n(top)}H${n(BAR_RIGHT)}` +
          `L${n(BAR_RIGHT - slant)} ${n(bottom)}H${n(BAR_LEFT)}Z`,
      };
    }
    default: {
      const share = barProfile(pen);
      return { d: outline(BAR_LINE, (t) => r * share(t)) };
    }
  }
}

/** How opaque the size preview draws the highlighter: the page's default. */
export const PREVIEW_HIGHLIGHTER_OPACITY = 0.4;

/**
 * The size preview's sample stroke: a wave across a `width` × `height` box
 * (screen px) in `pen`'s character, `thickness` screen px at its fullest,
 * the width it lays down on the page now. It stays inside the box while it
 * fits; a stroke thicker than the box is cut by it, which still reads as thick.
 */
export function sampleStroke(
  pen: string,
  thickness: number,
  width: number,
  height: number,
): Swoosh {
  const thick = Number.isFinite(thickness) && thickness > 0 ? thickness : 1;
  // Room for the caps at either end, and for the stroke above and below.
  const padX = Math.min(width / 4, thick / 2 + 10);
  const padY = Math.min(height / 2 - 1, thick / 2 + 3);
  const left = padX;
  const span = width - 2 * padX;
  const top = padY;
  const rise = height - 2 * padY;
  const curve: Curve = [
    [left, top + rise * 0.75],
    [left + span * 0.35, top - rise * 0.35],
    [left + span * 0.65, top + rise * 1.35],
    [left + span, top + rise * 0.25],
  ];
  return penStroke(pen, curve, thick, PREVIEW_HIGHLIGHTER_OPACITY);
}

/** The tool bar's width mark: thinnest and thickest, in screen px. */
const MARK_MIN = 1;
const MARK_MAX = 5;

/**
 * How thick the tool bar's pen button draws its width mark, in screen px,
 * for a stroke `width` page px wide (`strokeWidthFor`, so the highlighter's
 * fat nib reads fat). A square root, so the thin pens that are used most
 * stay apart while a highlighter still fits under a 24 px icon.
 */
export function widthMarkThickness(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return MARK_MIN;
  const px = 1.2 * Math.sqrt(width);
  return Math.round(Math.min(MARK_MAX, Math.max(MARK_MIN, px)) * 10) / 10;
}
