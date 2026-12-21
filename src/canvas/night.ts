/**
 * Dark pages: how a stored colour is shown on a page drawn for night use.
 *
 * Dark pages are a view setting and nothing more. Every colour in a note
 * stays the true colour it was written in (ink colour is absolute,
 * contracts/design-brief.md); this module only decides what is *painted*,
 * at render time, and export, printing and the colour picker never see it.
 *
 * The mapping inverts **HSL lightness** and leaves hue and saturation
 * untouched:
 *
 *     L' = NIGHT_PAPER_L + (NIGHT_INK_L - NIGHT_PAPER_L) · (1 − L)
 *
 * White paper (L = 1) becomes the night paper, black ink (L = 0) becomes
 * white, and a saturated colour (near L = 0.5) stays close to what it was:
 * brightness reverses, colour does not. Inverting HSL lightness is the RGB
 * complement with a hue turn, scaled into the night band. It is an affine
 * map of the pixel's channels, always in gamut, so no colour is crushed
 * toward grey — unlike inverting luma (blend-mode `difference`/`hue`, where
 * a saturated red at luma 0.35 becomes a pale pink at 0.65 that the gamut
 * cannot hold at full chroma) or OKLCH lightness (where bright inks leave
 * the gamut and lose chroma as they are clipped). Hue and HSL saturation
 * are kept exactly, and a highlighter still reads as a highlighter over the
 * ink under it ({@link nightHighlighter}).
 *
 * The affine form is exact and quick to apply to a pixel: with
 * `C = max − min` and `Cmax(L) = 1 − |2L − 1|`, keeping hue and saturation
 * gives `C' = C · Cmax(L') / Cmax(L)`, so each channel is
 * `c' = L' + k · (c − L)` with one shared `k`. Because `C' ≤ Cmax(L')`, a
 * colour in gamut maps to a colour in gamut without clipping.
 *
 * Lighter by day is darker at night, without exception: the map is strictly
 * decreasing in HSL lightness. A page whose paper is already dark (a navy
 * cover, a black page) is left exactly as it is, ink and all: it is a night
 * page already, and inverting it would turn its light writing dark on dark
 * ({@link paperFlips}).
 *
 * PURE: no DOM, no Obsidian. The canvas helpers ({@link invertPdfArea} and
 * {@link createNightInverter}) only operate on contexts they are handed.
 */

/** HSL lightness white paper is shown at: `#141414`, a dark grey, not black. */
export const NIGHT_PAPER_L = 0.0782;
/** HSL lightness black ink is shown at: white. */
export const NIGHT_INK_L = 1;
/** Rise of the lightness map per unit drop of true lightness. */
export const NIGHT_SLOPE = NIGHT_INK_L - NIGHT_PAPER_L;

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

// --- OKLab (highlighter only) --------------------------------------------------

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

function inGamut(rgb: readonly number[]): boolean {
  return rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
}

/**
 * Back to sRGB, keeping lightness and hue: a colour the screen cannot show
 * loses chroma until it can, never lightness, which carries the contrast.
 */
function fromOklch(color: Oklch, a: number): Rgba {
  let rgb = linearOf(color);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = color.c;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(linearOf({ ...color, c: mid }))) lo = mid;
      else hi = mid;
    }
    rgb = linearOf({ ...color, c: lo });
  }
  const [r, g, b] = rgb.map((v) => fromLinear(Math.max(0, Math.min(1, v))));
  return { r, g, b, a };
}

// --- The mapping --------------------------------------------------------------

/** A colour in OKLCH (hue in radians); `null` when it is not one {@link parseCssColor} reads. */
export function oklchOf(color: string): Oklch | null {
  const rgba = parseCssColor(color);
  return rgba ? toOklch(rgba) : null;
}

/** HSL lightness of a colour, 0–1; `null` when it is not one {@link parseCssColor} reads. */
export function lightnessOf(color: string): number | null {
  const rgba = parseCssColor(color);
  if (!rgba) return null;
  return (Math.max(rgba.r, rgba.g, rgba.b) + Math.min(rgba.r, rgba.g, rgba.b)) / 2;
}

/** The HSL lightness `l` (0–1) is shown at on a night page. */
export function nightLightness(l: number): number {
  const trueL = Math.max(0, Math.min(1, l));
  return NIGHT_PAPER_L + NIGHT_SLOPE * (1 - trueL);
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
 * A stored colour as a night page shows it: HSL lightness inverted onto the
 * night band, hue and saturation kept, alpha kept. A colour it cannot read
 * is returned as it is. Used for ink, text, text box fills, rulings, printed
 * text, and the paper itself.
 */
export function nightColor(color: string): string {
  return memo(shown, color, (c) => {
    const rgba = parseCssColor(c);
    if (!rgba) return c;
    const { r, g, b, a } = rgba;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const nightL = nightLightness(l);
    if (max === min) return cssOf({ r: nightL, g: nightL, b: nightL, a });
    const span = 1 - Math.abs(2 * l - 1);
    const k = span > 0 ? (1 - Math.abs(2 * nightL - 1)) / span : 0;
    const channel = (v: number): number => Math.max(0, Math.min(1, nightL + k * (v - l)));
    return cssOf({ r: channel(r), g: channel(g), b: channel(b), a });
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
 * A ruling's colour (a page's lines, grid, dots) on a night page: as
 * {@link nightColor} shows it. The HSL lightness map already keeps a pale
 * rule about as quiet against the night paper as it is by day (a #ccd5e0
 * rule is 1.55:1 at night against 1.48:1 by day), so rulings need no extra
 * damping.
 */
export function nightRule(color: string): string {
  return nightColor(color);
}

/** The paper a white page is shown on at night: `nightColor("#ffffff")`. */
export const NIGHT_PAPER = nightColor("#ffffff");
/** What black ink is shown as at night: `nightColor("#000000")`. */
export const NIGHT_INK = nightColor("#000000");

// --- PDF pages ----------------------------------------------------------------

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
 * Turn every non-transparent pixel in `data` into its night form using the
 * HSL-lightness map, alpha untouched, with no per-pixel allocation. Fallback
 * when WebGL is unavailable; self-contained for the PDF worker.
 */
export function invertPdfPixels(data: Uint8ClampedArray, paperL: number, slope: number): void {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = r > g ? (r > b ? r : b) : g > b ? g : b;
    const min = r < g ? (r < b ? r : b) : g < b ? g : b;
    const sum = max + min;
    const l = sum / 510;
    const nightL = paperL + slope * (1 - l);
    const span = 1 - Math.abs(2 * l - 1);
    const q = span > 0 ? (1 - Math.abs(2 * nightL - 1)) / span / 510 : 0;
    data[i] = Math.round((nightL + q * (2 * r - sum)) * 255);
    data[i + 1] = Math.round((nightL + q * (2 * g - sum)) * 255);
    data[i + 2] = Math.round((nightL + q * (2 * b - sum)) * 255);
  }
}

export interface NightInverter {
  /**
   * Apply the exact HSL-lightness night map to `source` on the GPU and copy
   * the result into `target`. Returns `false` if WebGL is unavailable, lost,
   * or fails, so the caller can fall back to the CPU table.
   */
  invert(
    source: HTMLCanvasElement | OffscreenCanvas,
    target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    width: number,
    height: number,
  ): boolean;
  /** Release the shared WebGL surface and context. */
  dispose(): void;
}

/**
 * Reusable single-context WebGL inverter applying the HSL-lightness map in
 * one fragment pass. Self-contained so the PDF worker can serialize it.
 */
export function createNightInverter(
  makeCanvas: (width: number, height: number) => HTMLCanvasElement | OffscreenCanvas,
  paperL: number,
  slope: number,
): NightInverter {
  let glCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  let gl: WebGLRenderingContext | null = null;
  let tex: WebGLTexture | null = null;
  let failed = false;
  let texW = 0;
  let texH = 0;
  let canvasW = 0;
  let canvasH = 0;
  let emptyPixel: Uint8Array | null = null;

  const init = (): WebGLRenderingContext | null => {
    if (failed) return null;
    if (gl && !gl.isContextLost()) return gl;
    try {
      glCanvas ??= makeCanvas(1, 1);
      const attrs: WebGLContextAttributes = {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
      };
      const ctx = glCanvas.getContext("webgl2", attrs) ?? glCanvas.getContext("webgl", attrs);
      if (!ctx || !("createShader" in ctx)) {
        failed = true;
        return null;
      }
      const vs = ctx.createShader(ctx.VERTEX_SHADER);
      const fs = ctx.createShader(ctx.FRAGMENT_SHADER);
      if (!vs || !fs) {
        failed = true;
        return null;
      }
      ctx.shaderSource(
        vs,
        "attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*0.5+0.5,0.5-a.y*0.5);gl_Position=vec4(a,0.0,1.0);}",
      );
      ctx.compileShader(vs);
      ctx.shaderSource(
        fs,
        `#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nuniform sampler2D u;varying vec2 v;void main(){vec4 c=texture2D(u,v);if(c.a==0.0){gl_FragColor=c;return;}float mx=max(c.r,max(c.g,c.b));float mn=min(c.r,min(c.g,c.b));float l=0.5*(mx+mn);float nl=${paperL.toFixed(6)}+${slope.toFixed(6)}*(1.0-l);float sp=1.0-abs(2.0*l-1.0);float k=sp>0.0?(1.0-abs(2.0*nl-1.0))/sp:0.0;gl_FragColor=vec4(clamp(nl+k*(c.rgb-l),0.0,1.0),c.a);}`,
      );
      ctx.compileShader(fs);
      const prog = ctx.createProgram();
      if (
        !prog ||
        !ctx.getShaderParameter(vs, ctx.COMPILE_STATUS) ||
        !ctx.getShaderParameter(fs, ctx.COMPILE_STATUS)
      ) {
        failed = true;
        return null;
      }
      ctx.attachShader(prog, vs);
      ctx.attachShader(prog, fs);
      ctx.linkProgram(prog);
      if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) {
        failed = true;
        return null;
      }
      ctx.useProgram(prog);
      const buf = ctx.createBuffer();
      ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
      ctx.bufferData(
        ctx.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        ctx.STATIC_DRAW,
      );
      const loc = ctx.getAttribLocation(prog, "a");
      ctx.enableVertexAttribArray(loc);
      ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);
      tex = ctx.createTexture();
      ctx.bindTexture(ctx.TEXTURE_2D, tex);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.NEAREST);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.NEAREST);
      emptyPixel = new Uint8Array(4);
      texW = texH = 0;
      canvasW = glCanvas.width;
      canvasH = glCanvas.height;
      gl = ctx;
      return ctx;
    } catch {
      failed = true;
      return null;
    }
  };

  return {
    invert(source, target, width, height) {
      if (!(width > 0) || !(height > 0)) return true;
      const ctx = init();
      if (!ctx || !glCanvas || !tex) return false;
      try {
        if (canvasW !== width || canvasH !== height) {
          glCanvas.width = width;
          glCanvas.height = height;
          canvasW = width;
          canvasH = height;
          ctx.viewport(0, 0, width, height);
        }
        ctx.bindTexture(ctx.TEXTURE_2D, tex);
        if (texW === width && texH === height) {
          ctx.texSubImage2D(ctx.TEXTURE_2D, 0, 0, 0, ctx.RGBA, ctx.UNSIGNED_BYTE, source);
        } else {
          ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, source);
          texW = width;
          texH = height;
        }
        ctx.drawArrays(ctx.TRIANGLE_STRIP, 0, 4);
        target.save();
        target.setTransform(1, 0, 0, 1, 0, 0);
        target.globalCompositeOperation = "copy";
        target.drawImage(glCanvas, 0, 0);
        target.restore();
        return true;
      } catch {
        texW = texH = 0;
        return false;
      }
    },
    dispose() {
      try {
        if (gl && tex && emptyPixel) {
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, emptyPixel);
        }
        const ext = gl?.getExtension("WEBGL_lose_context") as { loseContext?: () => void } | null;
        ext?.loseContext?.();
      } catch {
        // Ignore teardown errors on already-lost contexts.
      }
      if (glCanvas) glCanvas.width = glCanvas.height = 0;
      glCanvas = null;
      gl = null;
      tex = null;
      texW = texH = canvasW = canvasH = 0;
      emptyPixel = null;
    },
  };
}

/** Turn one RGB pixel of `data` at `i` into its night form, alpha untouched. */
function invertPixel(data: Uint8ClampedArray, i: number): void {
  const r = data[i];
  const g = data[i + 1];
  const b = data[i + 2];
  const max = r > g ? (r > b ? r : b) : g > b ? g : b;
  const min = r < g ? (r < b ? r : b) : g < b ? g : b;
  const sum = max + min;
  const l = sum / 510;
  const nightL = NIGHT_PAPER_L + NIGHT_SLOPE * (1 - l);
  const span = 1 - Math.abs(2 * l - 1);
  const q = span > 0 ? (1 - Math.abs(2 * nightL - 1)) / span / 510 : 0;
  data[i] = Math.round((nightL + q * (2 * r - sum)) * 255);
  data[i + 1] = Math.round((nightL + q * (2 * g - sum)) * 255);
  data[i + 2] = Math.round((nightL + q * (2 * b - sum)) * 255);
}

/**
 * Rows read, mapped and written at a time. A whole 2048 px preview is a 16 MB
 * `ImageData` on top of the canvas; on iPad that footprint was enough to
 * crash Obsidian when previews for several notebooks loaded. Tiles are 512 px
 * tall, so they still read and write in one go; a 2048 px preview reads at
 * most 4 MB at a time. The map's output is the same either way.
 */
const INVERT_BAND_ROWS = 512;

/**
 * Turn the PDF pixels just painted in `region` (page px, default the whole
 * page `width` x `height`) into their night form in place using the same
 * HSL-lightness map as {@link nightColor}.
 *
 * Used for un-inverted entries, missing-source labels and the main-thread
 * fallback when WebGL is unavailable. The context may carry a transform and
 * crop (scale, margin, rotation), so the page region is mapped to device
 * pixels and only those pixels are read and written in bands of at most
 * {@link INVERT_BAND_ROWS} rows.
 *
 * `region` must hold nothing but the PDF yet (no ink, no pictures), and must
 * be no more than this pass painted: `putImageData` ignores the clip and the
 * transform, so a wider `region` would map already-inverted pixels a second
 * time.
 */
export function invertPdfArea(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  region?: DrawRegion,
): void {
  if (!(width > 0) || !(height > 0)) return;
  const x0 = Math.max(0, region?.minX ?? 0);
  const y0 = Math.max(0, region?.minY ?? 0);
  const x1 = Math.min(width, region?.maxX ?? width);
  const y1 = Math.min(height, region?.maxY ?? height);
  if (!(x1 > x0) || !(y1 > y0)) return;
  if (typeof ctx.getImageData !== "function" || typeof ctx.putImageData !== "function") return;
  const m =
    typeof ctx.getTransform === "function"
      ? ctx.getTransform()
      : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const det = m.a * m.d - m.b * m.c;
  if (!(Math.abs(det) > 1e-12)) return;
  const canvas = ctx.canvas as { width?: unknown; height?: unknown } | undefined;
  const maxW = typeof canvas?.width === "number" ? canvas.width : Infinity;
  const maxH = typeof canvas?.height === "number" ? canvas.height : Infinity;
  const axisAligned = m.b === 0 && m.c === 0;
  let left: number;
  let top: number;
  let right: number;
  let bottom: number;
  if (axisAligned) {
    const ax0 = m.a * x0 + m.e;
    const ax1 = m.a * x1 + m.e;
    const ay0 = m.d * y0 + m.f;
    const ay1 = m.d * y1 + m.f;
    // Device pixel i covers [i, i + 1): keep pixel centres in the region.
    left = Math.max(0, Math.ceil(Math.min(ax0, ax1) - 0.5));
    right = Math.min(maxW, Math.ceil(Math.max(ax0, ax1) - 0.5));
    top = Math.max(0, Math.ceil(Math.min(ay0, ay1) - 0.5));
    bottom = Math.min(maxH, Math.ceil(Math.max(ay0, ay1) - 0.5));
  } else {
    const corners = [
      [x0, y0],
      [x0, y1],
      [x1, y0],
      [x1, y1],
    ] as const;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [px, py] of corners) {
      const dx = m.a * px + m.c * py + m.e;
      const dy = m.b * px + m.d * py + m.f;
      minX = Math.min(minX, dx);
      maxX = Math.max(maxX, dx);
      minY = Math.min(minY, dy);
      maxY = Math.max(maxY, dy);
    }
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) return;
    left = Math.max(0, Math.floor(minX));
    right = Math.min(maxW, Math.ceil(maxX));
    top = Math.max(0, Math.floor(minY));
    bottom = Math.min(maxH, Math.ceil(maxY));
  }
  const w = right - left;
  const h = bottom - top;
  if (!(w > 0) || !(h > 0) || !Number.isFinite(w) || !Number.isFinite(h)) return;
  try {
    for (let bandTop = top; bandTop < bottom; bandTop += INVERT_BAND_ROWS) {
      const rows = Math.min(INVERT_BAND_ROWS, bottom - bandTop);
      const image = ctx.getImageData(left, bandTop, w, rows);
      const data = image.data;
      if (axisAligned) {
        invertPdfPixels(data, NIGHT_PAPER_L, NIGHT_SLOPE);
      } else {
        for (let row = 0; row < rows; row++) {
          const Y = bandTop + row + 0.5 - m.f;
          for (let col = 0; col < w; col++) {
            const X = left + col + 0.5 - m.e;
            const px = (m.d * X - m.c * Y) / det;
            const py = (m.a * Y - m.b * X) / det;
            if (px < x0 || px >= x1 || py < y0 || py >= y1) continue;
            const i = (row * w + col) * 4;
            if (data[i + 3] !== 0) invertPixel(data, i);
          }
        }
      }
      ctx.putImageData(image, left, bandTop);
    }
  } catch {
    // Safari can refuse a read under memory pressure; the pixels painted so
    // far stay as they are rather than the frame throwing.
  }
}
