/**
 * `src/canvas/night.ts` — how a stored colour is shown on dark pages.
 *
 * Dark pages are a view setting: nothing here may change a stored colour,
 * and what is shown must keep the properties a reader relies on: ink stays
 * legible against the dark paper, keeps its hue, keeps its order (what was
 * darker by day is lighter at night), and a highlighter still reads as a
 * highlighter over the ink under it.
 */

import { describe, expect, it } from "vitest";
import {
  FLIP_POINT,
  NIGHT_HIGHLIGHTER_BLEND,
  NIGHT_INK,
  NIGHT_INK_L,
  NIGHT_PAPER,
  NIGHT_PAPER_L,
  NIGHT_SLOPE,
  createNightInverter,
  drawWithin,
  invertPdfArea,
  invertPdfPixels,
  lightnessOf,
  nightColor,
  nightHighlighter,
  nightLightness,
  nightRule,
  oklchOf,
  paperFlips,
  parseCssColor,
} from "../../src/canvas/night";
import { DEFAULT_HIGHLIGHTER_ALPHA, PALETTE } from "../../src/constants";
import { COMMON_COLORS } from "../../src/model/colors";

/** WCAG relative luminance of an opaque colour. */
function luminance(color: string): number {
  const rgba = parseCssColor(color);
  if (!rgba) throw new Error(`unreadable ${color}`);
  const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(rgba.r) + 0.7152 * lin(rgba.g) + 0.0722 * lin(rgba.b);
}

/** WCAG contrast ratio, 1–21. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Angle between two hues, in degrees, 0–180. */
function hueGap(a: string, b: string): number {
  const ha = oklchOf(a)?.h ?? 0;
  const hb = oklchOf(b)?.h ?? 0;
  const d = Math.abs(((ha - hb) * 180) / Math.PI) % 360;
  return d > 180 ? 360 - d : d;
}

/** One channel of `under` with `color` screened over it at `alpha`, as canvas blends. */
function screenOver(under: string, color: string, alpha: number): string {
  const u = parseCssColor(under);
  const c = parseCssColor(color);
  if (!u || !c) throw new Error("unreadable");
  const mix = (b: number, s: number): number => b + alpha * (1 - (1 - b) * (1 - s) - b);
  const hex = (v: number): string =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${hex(mix(u.r, c.r))}${hex(mix(u.g, c.g))}${hex(mix(u.b, c.b))}`;
}

const INKS = PALETTE.filter((c) => c !== "#ffffff");

describe("parseCssColor", () => {
  it("reads every hex form and rgb()/rgba(), with alpha", () => {
    expect(parseCssColor("#fff")).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(parseCssColor("#00000080")?.a).toBeCloseTo(128 / 255);
    expect(parseCssColor("#f008")?.a).toBeCloseTo(136 / 255);
    expect(parseCssColor(" #1A1A1A ")?.r).toBeCloseTo(26 / 255);
    expect(parseCssColor("rgba(16, 24, 40, 0.16)")).toEqual({
      r: 16 / 255,
      g: 24 / 255,
      b: 40 / 255,
      a: 0.16,
    });
    expect(parseCssColor("rgb(255 0 0 / 50%)")).toEqual({ r: 1, g: 0, b: 0, a: 0.5 });
  });

  it("refuses names, typos and other functions", () => {
    for (const text of ["red", "#12", "#12345", "hsl(0 0% 0%)", "rgb(1, 2)", "rgb(a, b, c)", ""]) {
      expect(parseCssColor(text)).toBeNull();
    }
  });
});

describe("nightColor", () => {
  it("shows white paper as the night paper and black ink as the night ink", () => {
    expect(nightColor("#ffffff")).toBe(NIGHT_PAPER);
    expect(nightColor("#000000")).toBe(NIGHT_INK);
    expect(lightnessOf(NIGHT_PAPER)).toBeCloseTo(NIGHT_PAPER_L, 2);
    expect(lightnessOf(NIGHT_INK)).toBeCloseTo(NIGHT_INK_L, 2);
  });

  it("maps day colours to their measured night colours", () => {
    expect(nightColor("#db1e4d")).toBe("#e33560");
    expect(nightColor("#35c995")).toBe("#46ce9e");
    expect(nightColor("#c08e5c")).toBe("#b37c45");
    expect(nightColor("#ff9f0a")).toBe("#ff9f0b");
    expect(nightColor("#c3c3c3")).toBe("#4b4b4b");
    expect(nightColor("#ffffff")).toBe("#141414");
    expect(nightColor("#000000")).toBe("#ffffff");
  });

  it("shows the default pen's soft black as a light ink near white, keeping it distinct", () => {
    const shown = nightColor(PALETTE[0]);
    expect(lightnessOf(PALETTE[0])).toBeCloseTo(0.102, 2);
    expect(lightnessOf(shown)).toBeGreaterThan(0.85);
    expect(contrast(shown, NIGHT_PAPER)).toBeGreaterThan(10);
    expect(shown).not.toBe(NIGHT_INK);
  });

  it("keeps the order of lightness: darker by day is never darker at night", () => {
    let last = Infinity;
    for (let v = 0; v <= 255; v += 5) {
      const grey = `#${v.toString(16).padStart(2, "0").repeat(3)}`;
      const shown = lightnessOf(nightColor(grey)) ?? 0;
      expect(shown).toBeLessThanOrEqual(last + 1e-9);
      last = shown;
    }
    // Strictly so before rounding: distinct lightnesses stay distinct.
    for (let l = 0; l < 1; l += 0.05) {
      expect(nightLightness(l + 0.05)).toBeLessThan(nightLightness(l));
    }
  });

  it("keeps every pen colour legible on the dark paper", () => {
    // HSL lightness, not WCAG luminance: saturated red and blue sit nearest the floor.
    for (const ink of INKS) expect(contrast(nightColor(ink), NIGHT_PAPER), ink).toBeGreaterThan(3);
  });

  it("stays distinct from the dark paper for what read on white paper", () => {
    // The HSL map preserves hue/order, not WCAG luminance: a bright saturated
    // blue-violet (e.g. #7950f2) becomes a deeper blue and sits near 1.8:1.
    for (const color of COMMON_COLORS) {
      if (contrast(color, "#ffffff") < 3) continue;
      expect(contrast(nightColor(color), NIGHT_PAPER), color).toBeGreaterThan(1.5);
    }
  });

  it("keeps hue: saturated colours stay recognisable", () => {
    for (const color of [...INKS.slice(1), ...COMMON_COLORS.slice(7, 21)]) {
      expect(hueGap(color, nightColor(color)), color).toBeLessThan(12);
      // …and keep some colour: no ink turns grey.
      expect(oklchOf(nightColor(color))?.c ?? 0, color).toBeGreaterThan(0.05);
    }
  });

  it("turns dark blue light blue", () => {
    const shown = nightColor("#1a237e");
    expect(lightnessOf(shown)).toBeGreaterThan(0.7);
    expect(hueGap("#1a237e", shown)).toBeLessThan(12);
  });

  it("keeps alpha, and returns a colour it cannot read as it is", () => {
    expect(nightColor("rgba(0, 0, 0, 0.5)")).toBe("rgba(255, 255, 255, 0.5)");
    expect(nightColor("#00000080")).toMatch(/^rgba\(255, 255, 255, 0\.50\d\)$/);
    expect(nightColor("currentColor")).toBe("currentColor");
    expect(nightColor("")).toBe("");
  });

  it("is a pure function: the same colour always shows the same", () => {
    const once = INKS.map(nightColor);
    expect(INKS.map(nightColor)).toEqual(once);
    expect(INKS).toEqual([...PALETTE.filter((c) => c !== "#ffffff")]);
  });

  it("puts white ink, the paper's colour by day, at the paper's colour at night", () => {
    // The decision on white ink (CHANGELOG): it is a correction ink, the
    // colour of the paper, and stays the colour of the paper.
    expect(contrast(nightColor("#ffffff"), NIGHT_PAPER)).toBe(1);
  });
});

describe("nightRule", () => {
  it("keeps rules about as quiet against the dark paper as by day", () => {
    for (const rule of ["#ccd5e0", "#d0d7de", "#b8c4d0"]) {
      const day = contrast(rule, "#ffffff");
      const night = contrast(nightRule(rule), NIGHT_PAPER);
      expect(night, rule).toBeGreaterThan(day * 0.9);
      expect(night, rule).toBeLessThan(day * 1.4);
      expect(hueGap(rule, nightRule(rule))).toBeLessThan(25);
    }
  });

  it("shows a rule as nightColor does", () => {
    expect(nightRule("#ccd5e0")).toBe(nightColor("#ccd5e0"));
    expect(nightRule("transparent")).toBe("transparent");
  });
});

describe("paperFlips", () => {
  it("is where the map meets the identity", () => {
    expect(nightLightness(FLIP_POINT)).toBeCloseTo(FLIP_POINT, 6);
  });

  it("inverts light papers and leaves dark ones as they are", () => {
    for (const paper of ["#ffffff", "#fbf8ed", "#fdf6d8", "#e8f1ff"]) {
      expect(paperFlips(paper), paper).toBe(true);
    }
    for (const paper of ["#1f3a5f", "#000000", "#2b2b2b", "#7a1f1f"]) {
      expect(paperFlips(paper), paper).toBe(false);
    }
  });

  it("counts an unreadable paper as white", () => {
    expect(paperFlips("paper")).toBe(true);
  });

  it("never shows a flipped paper lighter than it was", () => {
    for (let v = 0; v <= 255; v += 15) {
      const grey = `#${v.toString(16).padStart(2, "0").repeat(3)}`;
      if (!paperFlips(grey)) continue;
      expect(lightnessOf(nightColor(grey)) ?? 1).toBeLessThanOrEqual(lightnessOf(grey) ?? 0);
    }
  });
});

describe("nightHighlighter", () => {
  const HIGHLIGHTS = ["#fff3bf", "#ffc9c9", "#d3f9d8", "#d0ebff", "#fcc419", "#228be6"];

  it("screens onto the paper", () => {
    expect(NIGHT_HIGHLIGHTER_BLEND).toBe("screen");
  });

  it("shows as a band on the dark paper, and keeps light ink under it legible", () => {
    for (const color of HIGHLIGHTS) {
      const shown = nightHighlighter(color);
      const band = screenOver(NIGHT_PAPER, shown, DEFAULT_HIGHLIGHTER_ALPHA);
      const inkUnder = screenOver(NIGHT_INK, shown, DEFAULT_HIGHLIGHTER_ALPHA);
      expect(contrast(band, NIGHT_PAPER), color).toBeGreaterThan(1.5);
      expect(contrast(inkUnder, band), color).toBeGreaterThan(4.5);
    }
  });

  it("keeps its hue and the order of its lightness", () => {
    for (const color of HIGHLIGHTS) {
      expect(hueGap(color, nightHighlighter(color)), color).toBeLessThan(12);
    }
    // The highlighter moves OKLCH lightness, so its order is read there too.
    const light = oklchOf(nightHighlighter("#fff3bf"))?.l ?? 0;
    const dark = oklchOf(nightHighlighter("#5f3dc4"))?.l ?? 0;
    expect(light).toBeGreaterThan(dark);
  });

  it("returns a colour it cannot read as it is", () => {
    expect(nightHighlighter("none")).toBe("none");
  });
});

describe("drawWithin", () => {
  function recorder() {
    const ops: string[] = [];
    const ctx = {
      drawImage: (source: { id?: string }, ...a: number[]) =>
        ops.push(`${source.id ?? "?"} ${a.join(",")}`),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
  }

  it("draws only where the region was drawn, at the same place and scale", () => {
    const { ctx, ops } = recorder();
    const page = { id: "page", width: 1200, height: 1560 } as unknown as CanvasImageSource;
    drawWithin(
      ctx,
      page,
      { x: 0, y: 10, w: 600, h: 780 },
      {
        minX: 100,
        minY: 110,
        maxX: 200,
        maxY: 210,
      },
    );
    // 2 source px per page px; one source px of margin each side.
    expect(ops).toEqual(["page 199,199,202,202,99.5,109.5,101,101"]);
  });

  it("draws nothing for a region that misses the source", () => {
    const { ctx, ops } = recorder();
    const patch = { id: "patch", width: 100, height: 100 } as unknown as CanvasImageSource;
    drawWithin(
      ctx,
      patch,
      { x: 0, y: 0, w: 50, h: 50 },
      {
        minX: 300,
        minY: 300,
        maxX: 400,
        maxY: 400,
      },
    );
    expect(ops).toEqual([]);
  });

  it("draws the whole source when no region is given", () => {
    const { ctx, ops } = recorder();
    const page = { id: "page", width: 1200, height: 1560 } as unknown as CanvasImageSource;
    drawWithin(ctx, page, { x: 0, y: 10, w: 600, h: 780 });
    expect(ops).toEqual(["page 0,10,600,780"]);
  });
});

describe("invertPdfArea", () => {
  interface Matrix {
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
  }

  /** A flat canvas with real pixels behind the handful of 2D-context calls the transform uses. */
  function pixelContext(width: number, height: number, transform?: Partial<Matrix>) {
    const data = new Uint8ClampedArray(width * height * 4);
    const reads: Array<[number, number, number, number]> = [];
    const writes: Array<[number, number, number, number]> = [];
    const set = (x: number, y: number, color: string): void => {
      const rgba = parseCssColor(color);
      if (!rgba) throw new Error(`unreadable ${color}`);
      const i = (y * width + x) * 4;
      data[i] = Math.round(rgba.r * 255);
      data[i + 1] = Math.round(rgba.g * 255);
      data[i + 2] = Math.round(rgba.b * 255);
      data[i + 3] = Math.round(rgba.a * 255);
    };
    const ctx = {
      canvas: { width, height },
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, ...transform }),
      getImageData: (x: number, y: number, w: number, h: number): ImageData => {
        reads.push([x, y, w, h]);
        const out = new Uint8ClampedArray(w * h * 4);
        for (let row = 0; row < h; row++) {
          const sy = y + row;
          if (sy < 0 || sy >= height) continue;
          const sx = Math.max(0, x);
          const ex = Math.min(width, x + w);
          if (ex <= sx) continue;
          const src = (sy * width + sx) * 4;
          const dst = (row * w + (sx - x)) * 4;
          out.set(data.subarray(src, src + (ex - sx) * 4), dst);
        }
        return { data: out, width: w, height: h } as ImageData;
      },
      putImageData: (image: ImageData, x: number, y: number): void => {
        writes.push([x, y, image.width, image.height]);
        for (let row = 0; row < image.height; row++) {
          const dy = y + row;
          if (dy < 0 || dy >= height) continue;
          const sx = Math.max(0, x);
          const ex = Math.min(width, x + image.width);
          if (ex <= sx) continue;
          const src = (row * image.width + (sx - x)) * 4;
          const dst = (dy * width + sx) * 4;
          data.set(image.data.subarray(src, src + (ex - sx) * 4), dst);
        }
      },
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, data, reads, writes, set };
  }

  function pixelHex(data: Uint8ClampedArray, width: number, x: number, y: number): string {
    const i = (y * width + x) * 4;
    const hex = (v: number): string => v.toString(16).padStart(2, "0");
    return `#${hex(data[i])}${hex(data[i + 1])}${hex(data[i + 2])}`;
  }

  it("turns painted pixels by the same map as nightColor, keeping alpha", () => {
    const page = pixelContext(4, 1);
    const colors = ["#db1e4d", "#35c995", "#ff9f0a", "#000000"];
    colors.forEach((color, x) => page.set(x, 0, color));
    page.data[2 * 4 + 3] = 128;
    invertPdfArea(page.ctx, 4, 1);
    expect(pixelHex(page.data, 4, 0, 0)).toBe("#e33560");
    expect(pixelHex(page.data, 4, 1, 0)).toBe("#46ce9e");
    expect(pixelHex(page.data, 4, 2, 0)).toBe("#ff9f0b");
    expect(pixelHex(page.data, 4, 3, 0)).toBe("#ffffff");
    expect(page.data[2 * 4 + 3]).toBe(128);
    expect(page.reads).toEqual([[0, 0, 4, 1]]);
    expect(page.writes).toEqual([[0, 0, 4, 1]]);
  });

  it("maps pixels by the same table as nightColor across maxima and channel values", () => {
    const levels = [0, 1, 2, 3, 17, 63, 64, 127, 128, 129, 191, 192, 254, 255];
    const colors: string[] = [];
    for (const r of levels) {
      for (const g of levels) {
        for (const b of levels) {
          colors.push(`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`);
        }
      }
    }
    const page = pixelContext(colors.length, 1);
    colors.forEach((color, x) => page.set(x, 0, color));
    invertPdfArea(page.ctx, colors.length, 1);
    colors.forEach((color, x) => {
      expect(pixelHex(page.data, colors.length, x, 0), color).toBe(nightColor(color));
    });
  });

  it("takes black to night white, white to night paper and grey to its night grey", () => {
    const page = pixelContext(3, 1);
    page.set(0, 0, "#000000");
    page.set(1, 0, "#ffffff");
    page.set(2, 0, "#c3c3c3");
    invertPdfArea(page.ctx, 3, 1);
    expect(pixelHex(page.data, 3, 0, 0)).toBe(NIGHT_INK);
    expect(pixelHex(page.data, 3, 1, 0)).toBe(NIGHT_PAPER);
    expect(pixelHex(page.data, 3, 2, 0)).toBe("#4b4b4b");
  });

  it("inverts only the region asked for", () => {
    const page = pixelContext(3, 1);
    for (let x = 0; x < 3; x++) page.set(x, 0, "#ffffff");
    invertPdfArea(page.ctx, 3, 1, { minX: 1, minY: 0, maxX: 2, maxY: 1 });
    expect(page.reads).toEqual([[1, 0, 1, 1]]);
    expect(page.writes).toEqual([[1, 0, 1, 1]]);
    expect(pixelHex(page.data, 3, 0, 0)).toBe("#ffffff");
    expect(pixelHex(page.data, 3, 1, 0)).toBe(NIGHT_PAPER);
    expect(pixelHex(page.data, 3, 2, 0)).toBe("#ffffff");
  });

  it("maps the page region through the context's scale and offset", () => {
    const page = pixelContext(6, 2, { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 });
    for (let y = 0; y < 2; y++) for (let x = 0; x < 6; x++) page.set(x, y, "#ffffff");
    invertPdfArea(page.ctx, 3, 1, { minX: 1, minY: 0, maxX: 2, maxY: 1 });
    expect(page.reads).toEqual([[2, 0, 2, 2]]);
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 6; x++) {
        const expected = x === 2 || x === 3 ? NIGHT_PAPER : "#ffffff";
        expect(pixelHex(page.data, 6, x, y), `${x},${y}`).toBe(expected);
      }
    }
  });

  it("follows a turned page, leaving pixels outside the turned page alone", () => {
    // Maps page (x, y) to device (3 − y, x): a 2×2 page turned a quarter in a 4×4 canvas.
    const page = pixelContext(4, 4, { a: 0, b: 1, c: -1, d: 0, e: 3, f: 0 });
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) page.set(x, y, "#ffffff");
    invertPdfArea(page.ctx, 2, 2);
    expect(page.reads).toEqual([[1, 0, 2, 2]]);
    const turned = new Set(["1,0", "2,0", "1,1", "2,1"]);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const expected = turned.has(`${x},${y}`) ? NIGHT_PAPER : "#ffffff";
        expect(pixelHex(page.data, 4, x, y), `${x},${y}`).toBe(expected);
      }
    }
  });

  it("does nothing for an empty or outside region", () => {
    const page = pixelContext(2, 2);
    page.set(0, 0, "#ffffff");
    invertPdfArea(page.ctx, 2, 2, { minX: 3, minY: 3, maxX: 4, maxY: 4 });
    invertPdfArea(page.ctx, 2, 2, { minX: 1, minY: 0, maxX: 1, maxY: 1 });
    expect(page.reads).toEqual([]);
    expect(pixelHex(page.data, 2, 0, 0)).toBe("#ffffff");
  });

  it("reads and writes a tall page in bands, so no single ImageData is page-sized", () => {
    const page = pixelContext(2, 600);
    for (let y = 0; y < 600; y++) {
      page.set(0, y, "#ffffff");
      page.set(1, y, "#db1e4d");
    }
    invertPdfArea(page.ctx, 2, 600);
    expect(page.writes).toEqual(page.reads);
    expect(page.reads.length).toBeGreaterThan(1);
    let next = 0;
    for (const [x, y, w, h] of page.reads) {
      expect(x).toBe(0);
      expect(w).toBe(2);
      expect(y).toBe(next);
      expect(h).toBeGreaterThan(0);
      expect(h).toBeLessThanOrEqual(512);
      next += h;
    }
    expect(next).toBe(600);
    for (let y = 0; y < 600; y++) {
      expect(pixelHex(page.data, 2, 0, y)).toBe(NIGHT_PAPER);
      expect(pixelHex(page.data, 2, 1, y)).toBe("#e33560");
    }
  });

  it("leaves the pixels alone when the canvas refuses a read", () => {
    const page = pixelContext(2, 2);
    page.set(0, 0, "#ffffff");
    page.set(1, 0, "#db1e4d");
    page.ctx.getImageData = () => {
      throw new Error("memory pressure");
    };
    expect(() => invertPdfArea(page.ctx, 2, 2)).not.toThrow();
    expect(pixelHex(page.data, 2, 0, 0)).toBe("#ffffff");
    expect(pixelHex(page.data, 2, 1, 0)).toBe("#db1e4d");
  });

  it("serializes invertPdfPixels cleanly for the PDF worker", () => {
    const evalInvert = new Function(
      `return (${invertPdfPixels.toString()})`,
    )() as typeof invertPdfPixels;
    const data = new Uint8ClampedArray([
      255, 255, 255, 255, 0, 0, 0, 255, 219, 30, 77, 128, 10, 20, 30, 0,
    ]);
    evalInvert(data, NIGHT_PAPER_L, NIGHT_SLOPE);
    expect([data[0], data[1], data[2], data[3]]).toEqual([20, 20, 20, 255]);
    expect([data[4], data[5], data[6], data[7]]).toEqual([255, 255, 255, 255]);
    expect([data[8], data[9], data[10], data[11]]).toEqual([227, 53, 96, 128]);
    expect([data[12], data[13], data[14], data[15]]).toEqual([10, 20, 30, 0]);
  });

  it("serializes createNightInverter cleanly and falls back when WebGL is unavailable", () => {
    const evalCreate = new Function(
      `return (${createNightInverter.toString()})`,
    )() as typeof createNightInverter;
    const noGl = evalCreate(
      (width, height) =>
        ({ width, height, getContext: () => null }) as unknown as HTMLCanvasElement,
      NIGHT_PAPER_L,
      NIGHT_SLOPE,
    );
    const fakeTarget = {
      save: () => undefined,
      setTransform: () => undefined,
      drawImage: () => undefined,
      restore: () => undefined,
      globalCompositeOperation: "source-over",
    } as unknown as CanvasRenderingContext2D;
    expect(noGl.invert({} as HTMLCanvasElement, fakeTarget, 10, 10)).toBe(false);
    noGl.dispose();
  });

  it("runs the WebGL night pass and reuses the texture for matching page sizes", () => {
    const calls: string[] = [];
    let attrs: WebGLContextAttributes | undefined;
    const gl = {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      ARRAY_BUFFER: 5,
      STATIC_DRAW: 6,
      FLOAT: 7,
      TEXTURE_2D: 8,
      CLAMP_TO_EDGE: 9,
      NEAREST: 10,
      TEXTURE_WRAP_S: 11,
      TEXTURE_WRAP_T: 12,
      TEXTURE_MIN_FILTER: 13,
      TEXTURE_MAG_FILTER: 14,
      RGBA: 15,
      UNSIGNED_BYTE: 16,
      TRIANGLE_STRIP: 17,
      isContextLost: () => false,
      createShader: () => ({}),
      shaderSource: () => undefined,
      compileShader: () => undefined,
      getShaderParameter: () => true,
      createProgram: () => ({}),
      attachShader: () => undefined,
      linkProgram: () => undefined,
      getProgramParameter: () => true,
      useProgram: () => undefined,
      createBuffer: () => ({}),
      bindBuffer: () => undefined,
      bufferData: () => undefined,
      getAttribLocation: () => 0,
      enableVertexAttribArray: () => undefined,
      vertexAttribPointer: () => undefined,
      createTexture: () => ({}),
      bindTexture: () => undefined,
      texParameteri: () => undefined,
      viewport: () => calls.push("viewport"),
      texImage2D: (...args: unknown[]) => calls.push(`tex:${args.length}`),
      texSubImage2D: (...args: unknown[]) => calls.push(`sub:${args.length}`),
      drawArrays: () => calls.push("draw"),
      getExtension: () => ({ loseContext: () => calls.push("lose") }),
    };
    const glCanvas = {
      width: 1,
      height: 1,
      getContext: (_type: string, a?: WebGLContextAttributes) => {
        attrs = a;
        return gl;
      },
    } as unknown as HTMLCanvasElement;
    const inverter = createNightInverter(() => glCanvas, NIGHT_PAPER_L, NIGHT_SLOPE);
    const target = {
      save: () => calls.push("save"),
      setTransform: () => calls.push("reset"),
      drawImage: () => calls.push("copy"),
      restore: () => calls.push("restore"),
      globalCompositeOperation: "source-over",
    } as unknown as CanvasRenderingContext2D;
    expect(inverter.invert({} as HTMLCanvasElement, target, 1920, 1080)).toBe(true);
    expect(attrs?.preserveDrawingBuffer).toBe(false);
    expect(glCanvas.width).toBe(1920);
    expect(glCanvas.height).toBe(1080);
    expect(inverter.invert({} as HTMLCanvasElement, target, 1920, 1080)).toBe(true);
    expect(calls).toEqual([
      "viewport",
      "tex:6",
      "draw",
      "save",
      "reset",
      "copy",
      "restore",
      "sub:7",
      "draw",
      "save",
      "reset",
      "copy",
      "restore",
    ]);
    inverter.dispose();
    expect(calls.slice(-2)).toEqual(["tex:9", "lose"]);
    expect(glCanvas.width).toBe(0);
  });
});
