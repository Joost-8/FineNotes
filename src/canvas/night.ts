/**
 * Dark pages: how a stored colour is shown on a page drawn for night use.
 *
 * Dark pages are a view setting and nothing more. Every colour in a note
 * stays the true colour it was written in (ink colour is absolute,
 * contracts/design-brief.md); this module only decides what is *painted*,
 * at render time, and export, printing and the colour picker never see it.
 *
 * The mapping inverts lightness and keeps hue, in OKLCH, so that what was
 * dark on white paper is light on dark paper and keeps its colour: black ink
 * is shown near-white, dark blue light blue, and a saturated red stays red.
 * Lightness is mapped onto the band between {@link NIGHT_PAPER_L} (white
 * paper) and {@link NIGHT_INK_L} (black ink), so the dark paper is not pure
 * black and the ink not pure white, which is easier on the eyes at night.
 * The map is a curve ({@link NIGHT_GAMMA}), not a straight line: a straight
 * inversion leaves the bright colours of the palette (a bright red, a green,
 * an orange: lightness 0.6–0.75 on white) in the dull middle of the night
 * band, and they read as dark red and olive. The curve lifts them, while
 * still mapping white to the paper and black to the ink and keeping every
 * colour's order: of one hue, lighter by day is darker at night (save the
 * bright ones below).
 * Black starts at {@link INK_BLACK_L}, the default pen's soft black
 * (`#1a1a1a`): ink that dark is shown at the full night ink, not a grey.
 * A strong colour that loses its strength up there is then drawn part of the
 * way back down, toward the lightness its hue is most vivid at
 * ({@link vividLightness}): inverted alone, a blue title came out pastel and a
 * dark red pink. Part of the way, so navy is still told from blue, and ink
 * still reads on a tinted note, which is lighter than the paper; the pens
 * whose colour survives are not moved. It never goes under
 * {@link VIVID_CONTRAST} against the paper, and a colour that is light by day
 * (a yellow fill) is left dim, so the writing on it still reads.
 * A strong, bright colour (an orange, a sky blue) is the exception to the
 * inversion: it is shown no darker than by day, not brown or navy
 * ({@link brightShare}). Where the app knows it is written on, a sticky note
 * or a text box, it is dimmed as the rest ({@link nightFill}).
 * So ink that matched its paper still matches it, which is the answer to
 * white ink: on white paper it is a correction ink, the colour of the
 * paper, and at night it is shown the colour of the dark paper.
 *
 * A page whose paper is already dark (a navy cover, a black page) is left
 * exactly as it is, ink and all: it is a night page already, and inverting
 * it would turn its light writing dark on dark ({@link paperFlips}).
 *
 * PURE: no DOM, no Obsidian. The canvas routine, {@link invertPdfArea},
 * only issues draw calls on a context it is handed.
 */

/** OKLab lightness white paper is shown at: a dark grey, not black. */
export const NIGHT_PAPER_L = 0.22;
/** OKLab lightness black ink is shown at: a soft white. */
export const NIGHT_INK_L = 0.93;
/**
 * The curve of the lightness map: darkness by day `1 − L` is raised to this
 * power before it is spread over the night band. Under 1, the middle tones
 * come out lighter than a straight inversion would put them.
 */
export const NIGHT_GAMMA = 0.6;
/**
 * OKLab lightness of the darkest ink that is told apart: the default pen,
 * `#1a1a1a`, is 0.218. Anything as dark counts as black and is shown at
 * {@link NIGHT_INK_L}.
 */
export const INK_BLACK_L = 0.22;

/**
 * WCAG contrast a strong colour keeps against {@link NIGHT_PAPER} when it is
 * drawn back toward its vivid lightness: more than the 4.5 asked of text, as
 * what it is written on may be a tinted box.
 */
export const VIVID_CONTRAST = 5.5;
/** The OKLCH chroma a colour must lose to be drawn back the full {@link VIVID_PULL}. */
const VIVID_LOSS = 0.1;
/** How much of the way to its vivid lightness a colour is drawn back at most. */
const VIVID_PULL = 0.7;
/**
 * OKLab lightness by day up to which a strong colour is kept as bright, and
 * where that ends. Closer together, a gradient gets a band and a JPEG spots.
 */
const BRIGHT_L = { full: 0.78, none: 0.9 };
/** How little white is mixed into it (HSV saturation): under `none` it is a tint, not a colour. */
const BRIGHT_PURITY = { none: 0.5, full: 0.85 };

/** Highlighter ink is multiplied into light paper, and screened onto dark. */
export const DAY_HIGHLIGHTER_BLEND = "multiply";
export const NIGHT_HIGHLIGHTER_BLEND = "screen";

/**
 * How ink is shown on a page. `"day"`: as stored, a highlighter multiplied
 * into the paper. `"dark"`: as stored, on paper that is dark already (a black
 * template, a navy cover), where a multiplied highlighter would vanish, so it
 * is screened on as at night ({@link nightHighlighter}). `"night"`: every
 * colour through {@link nightColor}, a highlighter screened.
 */
export type InkShade = "day" | "dark" | "night";

/** Lightness a highlighter is shown at, at night, by its true lightness 0 and 1. */
const NIGHT_HIGHLIGHT_L = { dark: 0.48, light: 0.6 };

export interface Oklch {
  l: number;
  c: number;
  h: number;
}

/** sRGB channels 0–1 and alpha 0–1. */
interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

// --- Parsing and printing ----------------------------------------------------

const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_FN = /^rgba?\(\s*([^)]*)\)$/i;

/**
 * `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb(…)` or `rgba(…)` (commas or
 * spaces, an optional `/ alpha`) as channels; anything else is `null`.
 */
export function parseCssColor(input: string): Rgba | null {
  const text = input.trim();
  const hex = HEX.exec(text);
  if (hex) {
    let digits = hex[1];
    if (digits.length <= 4) digits = [...digits].map((d) => d + d).join("");
    const byte = (i: number): number => Number.parseInt(digits.slice(i, i + 2), 16) / 255;
    return { r: byte(0), g: byte(2), b: byte(4), a: digits.length === 8 ? byte(6) : 1 };
  }
  const fn = RGB_FN.exec(text);
  if (!fn) return null;
  const parts = fn[1]
    .replace("/", " ")
    .split(/[\s,]+/)
    .filter((p) => p !== "");
  if (parts.length !== 3 && parts.length !== 4) return null;
  const value = (part: string, scale: number): number => {
    const n = Number.parseFloat(part);
    if (!Number.isFinite(n)) return Number.NaN;
    return part.endsWith("%") ? n / 100 : n / scale;
  };
  const [r, g, b] = parts.slice(0, 3).map((p) => value(p, 255));
  const a = parts.length === 4 ? value(parts[3], 1) : 1;
  if (![r, g, b, a].every(Number.isFinite)) return null;
  const unit = (v: number): number => Math.max(0, Math.min(1, v));
  return { r: unit(r), g: unit(g), b: unit(b), a: unit(a) };
}

function hexByte(v: number): string {
  return Math.max(0, Math.min(255, Math.round(v * 255)))
    .toString(16)
    .padStart(2, "0");
}

/** `#rrggbb`, or `rgba(…)` when not opaque. */
function cssOf({ r, g, b, a }: Rgba): string {
  if (a >= 1) return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
  const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
  return `rgba(${byte(r)}, ${byte(g)}, ${byte(b)}, ${Math.round(a * 1000) / 1000})`;
}

// --- OKLab ---------------------------------------------------------------------

function toLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function fromLinear(v: number): number {
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
}

function toOklch({ r, g, b }: Rgba): Oklch {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

/** Linear sRGB of an OKLCH colour; may lie outside 0–1 (out of gamut). */
function linearOf({ l, c, h }: Oklch): [number, number, number] {
  const A = c * Math.cos(h);
  const B = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m_ = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s_ = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

/** The most chroma, up to the colour's own, the screen can show at its lightness and hue. */
function shownChroma({ l, c, h }: Oklch): number {
  // `linearOf` written out, and checked channel by channel: a page's table asks this for tens
  // of thousands of colours at once, and arrays made that a visible wait.
  const cos = Math.cos(h);
  const sin = Math.sin(h);
  const kl = 0.3963377774 * cos + 0.2158037573 * sin;
  const km = -0.1055613458 * cos - 0.0638541728 * sin;
  const ks = -0.0894841775 * cos - 1.291485548 * sin;
  const fits = (chroma: number): boolean => {
    const x = l + kl * chroma;
    const y = l + km * chroma;
    const z = l + ks * chroma;
    const l_ = x * x * x;
    const m_ = y * y * y;
    const s_ = z * z * z;
    const r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_;
    if (r < -1e-4 || r > 1.0001) return false;
    const g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_;
    if (g < -1e-4 || g > 1.0001) return false;
    const b = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_;
    return b >= -1e-4 && b <= 1.0001;
  };
  if (fits(c)) return c;
  let lo = 0;
  let hi = c;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * Back to sRGB, keeping lightness and hue: a colour the screen cannot show
 * loses chroma until it can, never lightness, which carries the contrast.
 */
function fromOklch(color: Oklch, a: number): Rgba {
  const [r, g, b] = linearOf({ ...color, c: shownChroma(color) }).map((v) =>
    fromLinear(Math.max(0, Math.min(1, v))),
  );
  return { r, g, b, a };
}

// --- The mapping --------------------------------------------------------------

/** A colour in OKLCH (hue in radians); `null` when it is not one {@link parseCssColor} reads. */
export function oklchOf(color: string): Oklch | null {
  const rgba = parseCssColor(color);
  return rgba ? toOklch(rgba) : null;
}

/** OKLab lightness of a colour, 0–1; `null` when it is not one {@link parseCssColor} reads. */
export function lightnessOf(color: string): number | null {
  return oklchOf(color)?.l ?? null;
}

/** The lightness `l` (0–1) is shown at on a night page. */
export function nightLightness(l: number): number {
  const t = Math.max(0, Math.min(1, (l - INK_BLACK_L) / (1 - INK_BLACK_L)));
  return NIGHT_PAPER_L + (NIGHT_INK_L - NIGHT_PAPER_L) * (1 - t) ** NIGHT_GAMMA;
}

/** WCAG contrast against the night paper of the strongest colour of this hue at lightness `l`. */
function vividContrast(l: number, h: number): number {
  const [r, g, b] = linearOf({ l, h, c: shownChroma({ l, h, c: 0.4 }) });
  // OKLab's lightness of a grey is the cube root of its luminance.
  return (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) / (NIGHT_PAPER_L ** 3 + 0.05);
}

const vivid = new Map<number, number>();
const DEGREES = 180 / Math.PI;
/** Degrees between the hues {@link vividLightness} works out; it reads between them. */
const HUE_STEP = 5;

function vividAtDegree(degree: number): number {
  const known = vivid.get(degree);
  if (known !== undefined) return known;
  const h = degree / DEGREES;
  // Chroma rises to one peak and falls: a ternary search finds it.
  let lo = NIGHT_PAPER_L;
  let hi = 1;
  for (let i = 0; i < 14; i++) {
    const a = lo + (hi - lo) / 3;
    const b = hi - (hi - lo) / 3;
    if (shownChroma({ l: a, h, c: 0.4 }) < shownChroma({ l: b, h, c: 0.4 })) lo = a;
    else hi = b;
  }
  const peak = (lo + hi) / 2;
  lo = NIGHT_PAPER_L;
  hi = NIGHT_INK_L;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (vividContrast(mid, h) < VIVID_CONTRAST) lo = mid;
    else hi = mid;
  }
  const value = Math.min(NIGHT_INK_L, Math.max(peak, hi));
  vivid.set(degree, value);
  return value;
}

/**
 * The lightness a strong colour of hue `h` (radians) is shown at on dark
 * paper: where the screen can show most of its colour, or, when that is too
 * dark to read there (blue, violet, red), where it reaches
 * {@link VIVID_CONTRAST}.
 */
export function vividLightness(h: number): number {
  const degree = (((h * DEGREES) % 360) + 360) % 360;
  const at = Math.floor(degree / HUE_STEP) * HUE_STEP;
  const from = vividAtDegree(at % 360);
  return from + ((vividAtDegree((at + HUE_STEP) % 360) - from) * (degree - at)) / HUE_STEP;
}

function ramp(from: number, to: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/**
 * How far a colour is kept as bright as by day, 0–1: a bright orange or sky
 * blue is, where inversion made it brown or navy. Not a tint (a pink fill, a
 * sticky note), nor a yellow, which are backgrounds and have writing on them.
 */
function brightShare(day: Rgba, l: number): number {
  const most = Math.max(day.r, day.g, day.b);
  if (most === 0) return 0;
  const purity = 1 - Math.min(day.r, day.g, day.b) / most;
  return (
    ramp(BRIGHT_PURITY.none, BRIGHT_PURITY.full, purity) *
    (1 - ramp(BRIGHT_L.full, BRIGHT_L.none, l))
  );
}

/**
 * The colour `rgba` (`day` in OKLCH) shown at night lightness `inverted`, but
 * no darker than by day when it is strong ({@link brightShare}), and drawn
 * back toward {@link vividLightness} by as much as it would come out paler
 * than by day.
 */
function shownAt(rgba: Rgba, day: Oklch, inverted: number, keepBright = true): Rgba {
  const lift = keepBright && day.l > inverted ? (day.l - inverted) * brightShare(rgba, day.l) : 0;
  const l = inverted + lift;
  // A smooth start: a scan's near-greys and a page's own tint are left alone.
  const share = VIVID_PULL * ramp(0, VIVID_LOSS, day.c - shownChroma({ ...day, l }));
  const goal = share > 0 ? vividLightness(day.h) : l;
  return fromOklch({ ...day, l: l > goal ? l + (goal - l) * share : l }, rgba.a);
}

/**
 * The lightness at which a paper is shown the same at night as by day. A
 * paper darker than this is already a night page. The map falls and the
 * identity rises, so they meet once; bisection finds where.
 */
export const FLIP_POINT = ((): number => {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (nightLightness(mid) > mid) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
})();

const flips = new Map<string, boolean>();
const shown = new Map<string, string>();
const fills = new Map<string, string>();
const highlights = new Map<string, string>();
/** Bound for each memo: a document holds few distinct colours, but a picker drag mints many. */
const MEMO_LIMIT = 512;

function memo<V>(cache: Map<string, V>, color: string, map: (c: string) => V): V {
  const hit = cache.get(color);
  if (hit !== undefined) return hit;
  const value = map(color);
  if (cache.size >= MEMO_LIMIT) cache.clear();
  cache.set(color, value);
  return value;
}

/**
 * Whether a page with this (true) paper colour is shown inverted at night.
 * Light paper is; paper already darker than {@link FLIP_POINT} is left as it
 * is, with everything on it. An unreadable colour counts as white paper.
 */
export function paperFlips(paper: string): boolean {
  return memo(flips, paper, (c) => (lightnessOf(c) ?? 1) > FLIP_POINT);
}

/**
 * A stored colour as a night page shows it: lightness inverted onto the
 * night band, hue kept, alpha kept. A colour it cannot read is returned as
 * it is, and a strong colour is kept vivid ({@link shownAt}). Used for ink,
 * text, rulings and printed text; what they are written on is {@link nightFill}.
 */
export function nightColor(color: string): string {
  return memo(shown, color, (c) => {
    const rgba = parseCssColor(c);
    if (!rgba) return c;
    const lch = toOklch(rgba);
    return cssOf(shownAt(rgba, lch, nightLightness(lch.l)));
  });
}

/**
 * The colour of something written on (a paper, a sticky note, a text box, a
 * table's cells) on a night page: {@link nightColor}, but a bright
 * orange is dimmed as every light colour is, for the writing on it is light.
 */
export function nightFill(color: string): string {
  return memo(fills, color, (c) => {
    const rgba = parseCssColor(c);
    if (!rgba) return c;
    const lch = toOklch(rgba);
    return cssOf(shownAt(rgba, lch, nightLightness(lch.l), false));
  });
}

/**
 * A highlighter's colour on a night page, drawn with
 * {@link NIGHT_HIGHLIGHTER_BLEND}. By day a highlighter is a light, chromatic
 * tint multiplied into white paper, which leaves dark ink dark. Its mirror at
 * night is a screen, which leaves light ink light; what it adds to the dark
 * paper is the tint, so the colour keeps its hue and chroma and is moved into
 * a middle band of lightness ({@link NIGHT_HIGHLIGHT_L}): bright enough to
 * show on dark paper, never so bright that it washes the ink under it out.
 * A dark highlighter (a dark blue one) still keeps the order: lighter by day
 * stays lighter at night.
 */
export function nightHighlighter(color: string): string {
  return memo(highlights, color, (c) => {
    const rgba = parseCssColor(c);
    if (!rgba) return c;
    const lch = toOklch(rgba);
    const t = Math.max(0, Math.min(1, lch.l));
    const l = NIGHT_HIGHLIGHT_L.dark + (NIGHT_HIGHLIGHT_L.light - NIGHT_HIGHLIGHT_L.dark) * t;
    return cssOf(fromOklch({ ...lch, l }, rgba.a));
  });
}

/**
 * How far a ruling stands out from the paper at night, as a share of what
 * {@link nightColor} gives it. The curve that lifts bright inks lifts the
 * pale rules as much, and at full strength they read heavier than by day
 * (2.5:1 against the paper, not 1.5:1); damped, they sit back as by day.
 */
const NIGHT_RULE_STRENGTH = 0.55;

/**
 * A ruling's colour (a page's lines, grid, dots) on a night page: as
 * {@link nightColor}, then drawn back toward the paper so the lines are as
 * quiet as they are by day.
 */
export function nightRule(color: string): string {
  const rgba = parseCssColor(color);
  if (!rgba) return color;
  const lch = toOklch(rgba);
  const l = NIGHT_PAPER_L + (nightLightness(lch.l) - NIGHT_PAPER_L) * NIGHT_RULE_STRENGTH;
  return cssOf(fromOklch({ ...lch, l }, rgba.a));
}

/** The paper a white page is shown on at night: `nightColor("#ffffff")`. */
export const NIGHT_PAPER = nightColor("#ffffff");
/** What black ink is shown as at night: `nightColor("#000000")`. */
export const NIGHT_INK = nightColor("#000000");

// --- PDF pages ----------------------------------------------------------------

/** One `drawImage` that painted a PDF page or a piece of one, to be drawn again. */
export interface PdfDraw {
  source: CanvasImageSource;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The part that was drawn (page px); drawn again only there. */
  region?: DrawRegion;
}

/** A rectangle in page px, as `Bounds`. */
export interface DrawRegion {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Draw `source` into `box` (page px), only the part that meets `region`
 * (whole source px, one more each side for the smoothing), at the same
 * scale and place as drawing it whole: the pixels in `region` are the same.
 * Drawn whole and clipped, a tile zoomed in drew its page image and patches
 * entire, 60-150 megapixels of source in a frame (discussion #400).
 */
export function drawWithin(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  box: { x: number; y: number; w: number; h: number },
  region?: DrawRegion,
): void {
  const size = source as { width?: unknown; height?: unknown };
  const sw = typeof size.width === "number" ? size.width : 0;
  const sh = typeof size.height === "number" ? size.height : 0;
  const kx = sw / box.w;
  const ky = sh / box.h;
  if (!region || !(kx > 0 && ky > 0) || !Number.isFinite(kx) || !Number.isFinite(ky)) {
    ctx.drawImage(source, box.x, box.y, box.w, box.h);
    return;
  }
  const sx = Math.max(0, Math.floor((region.minX - box.x) * kx) - 1);
  const sy = Math.max(0, Math.floor((region.minY - box.y) * ky) - 1);
  const ex = Math.min(sw, Math.ceil((region.maxX - box.x) * kx) + 1);
  const ey = Math.min(sh, Math.ceil((region.maxY - box.y) * ky) + 1);
  if (ex <= sx || ey <= sy) return;
  if (sx === 0 && sy === 0 && ex === sw && ey === sh) {
    ctx.drawImage(source, box.x, box.y, box.w, box.h);
    return;
  }
  ctx.drawImage(
    source,
    sx,
    sy,
    ex - sx,
    ey - sy,
    box.x + sx / kx,
    box.y + sy / ky,
    (ex - sx) / kx,
    (ey - sy) / ky,
  );
}

/**
 * A colour of a PDF page as a night page shows it: its HSL lightness inverted
 * onto the night band, hue and saturation kept, so an orange stays orange, a
 * yellow highlight yellow. Chosen over ink's own mapping ({@link nightColor})
 * for how true it is; the price is contrast on bright fills: black on pure
 * yellow reads at 1.1. The formula is tinodin's (#617), but for two things:
 *
 * - Near-greys ({@link PDF_TINT}): HSL calls the faintest tint of white fully
 *   saturated, so a scan's cream paper came out brown and its JPEG noise as
 *   coloured specks.
 * - Blues and violets ({@link readable}): dark to the eye at any HSL
 *   lightness, a textbook's blue links read at 2.0 on the dark paper.
 */
export function nightPdfColor(color: string): string {
  const rgba = parseCssColor(color);
  return rgba ? cssOf(nightPdfRgba(rgba)) : color;
}

/**
 * The spread of a PDF colour's channels (0–1) up to which it is a grey's tint,
 * never strengthened, and from which it is a colour, shown as HSL has it.
 */
const PDF_TINT = { none: 0.06, full: 0.25 };

function nightPdfRgba(day: Rgba): Rgba {
  const max = Math.max(day.r, day.g, day.b);
  const min = Math.min(day.r, day.g, day.b);
  const l = (max + min) / 2;
  const nightL = PDF_FLOOR + (PDF_TOP - PDF_FLOOR) * (1 - l);
  if (max === min) return { r: nightL, g: nightL, b: nightL, a: day.a };
  // The widest spread of the channels at each lightness: the same share of it is the same saturation.
  const full = (1 - Math.abs(2 * nightL - 1)) / (1 - Math.abs(2 * l - 1));
  const least = Math.min(1, full);
  const k = least + (full - least) * ramp(PDF_TINT.none, PDF_TINT.full, max - min);
  const channel = (v: number): number => Math.max(0, Math.min(1, nightL + k * (v - l)));
  return readable({ r: channel(day.r), g: channel(day.g), b: channel(day.b), a: day.a }, day);
}

/** The contrast text needs with its paper (WCAG AA). */
const READABLE = 4.5;
/**
 * How much of the contrast a PDF colour had with white paper by day it keeps
 * on the night paper, until it is {@link READABLE}. Continuous down to white,
 * so the soft edges of small blue letters are lifted with the letters; low
 * enough that reds, oranges, yellows and greens keep their HSL form.
 */
const KEPT_CONTRAST = 0.64;

/** `shown`, mixed with white until it reads on the night paper about as `day` did on white. */
function readable(shown: Rgba, day: Rgba): Rgba {
  const byDay = 1.05 / (luminance(day) + 0.05);
  const contrast = Math.min(READABLE, 1 + (byDay - 1) * KEPT_CONTRAST);
  const wanted = contrast * (toLinear(PDF_FLOOR) + 0.05) - 0.05;
  if (luminance(shown) >= wanted) return shown;
  const mixed = (t: number): Rgba => ({
    r: shown.r + (1 - shown.r) * t,
    g: shown.g + (1 - shown.g) * t,
    b: shown.b + (1 - shown.b) * t,
    a: shown.a,
  });
  let low = 0;
  let high = 1;
  for (let i = 0; i < 12; i++) {
    const t = (low + high) / 2;
    if (luminance(mixed(t)) < wanted) low = t;
    else high = t;
  }
  return mixed(high);
}

/** WCAG relative luminance. */
function luminance({ r, g, b }: Rgba): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** Steps along each side of {@link nightPdfTable}. */
export const PDF_TABLE_SIZE = 33;

/**
 * {@link nightPdfColor} for a whole page of pixels: a cube of RGBA bytes, red
 * running fastest, then green, then blue, to be read with interpolation
 * (`night-gl.ts`). Its corners, white paper and black text among them, are exact.
 */
export function nightPdfTable(size = PDF_TABLE_SIZE): Uint8Array {
  const table = new Uint8Array(size ** 3 * 4);
  let at = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const last = size - 1;
        const shown = nightPdfRgba({ r: r / last, g: g / last, b: b / last, a: 1 });
        table[at++] = Math.round(shown.r * 255);
        table[at++] = Math.round(shown.g * 255);
        table[at++] = Math.round(shown.b * 255);
        table[at++] = 255;
      }
    }
  }
  return table;
}

/** A grey's sRGB channel, 0–1. */
function greyChannel(color: string): number {
  return parseCssColor(color)?.r ?? 0;
}
/** The channel white paper and black text of a PDF page are shown at. */
const PDF_FLOOR = greyChannel(NIGHT_PAPER);
const PDF_TOP = greyChannel(NIGHT_INK);

/**
 * Turn the PDF page just painted into the area `width` x `height` (white
 * paper, then `draws`) into its night form, in place, with composite
 * operations, so the raster cache keeps one true copy of every page:
 *
 * 1. `difference` with white inverts every channel: black text turns white,
 *    white paper black, and every hue turns to its opposite.
 * 2. `hue` draws the page again on top, taking back each pixel's own hue
 *    while keeping the inverted lightness: red stays red.
 * 3. `multiply` then `screen` with greys squeeze black up to the night
 *    paper and white down to the night ink, as {@link nightColor} does.
 *
 * It cannot keep a strong colour vivid, so a blue title comes out pale:
 * `night-gl.ts` paints {@link nightPdfColor} itself, and this is what a
 * device without WebGL 2 gets.
 *
 * The caller has clipped to the page; the area must hold nothing but the
 * PDF yet (no ink, no pictures), since everything in it is inverted.
 */
export function invertPdfArea(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  draws: readonly PdfDraw[],
): void {
  const floor = PDF_FLOOR;
  // screen(x · m, f) = f + x · m · (1 − f): 0 → f, 1 → top.
  const m = (PDF_TOP - floor) / (1 - floor);
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "difference";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = "hue";
  for (const d of draws) drawWithin(ctx, d.source, d, d.region);
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = cssOf({ r: m, g: m, b: m, a: 1 });
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = "screen";
  ctx.fillStyle = cssOf({ r: floor, g: floor, b: floor, a: 1 });
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}
