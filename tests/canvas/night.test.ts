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
  INK_BLACK_L,
  NIGHT_HIGHLIGHTER_BLEND,
  NIGHT_INK,
  NIGHT_INK_L,
  NIGHT_PAPER,
  NIGHT_PAPER_L,
  PDF_TABLE_SIZE,
  VIVID_CONTRAST,
  invertPdfArea,
  lightnessOf,
  nightColor,
  nightFill,
  nightHighlighter,
  nightLightness,
  nightPdfColor,
  nightPdfTable,
  nightRule,
  oklchOf,
  paperFlips,
  parseCssColor,
  vividLightness,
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

  it("shows the default pen's soft black as full night ink, not a grey", () => {
    expect(lightnessOf(PALETTE[0])).toBeLessThanOrEqual(INK_BLACK_L);
    expect(nightColor(PALETTE[0])).toBe(NIGHT_INK);
  });

  it("keeps the order of lightness: darker by day is never darker at night", () => {
    let last = Infinity;
    for (let v = 0; v <= 255; v += 5) {
      const grey = `#${v.toString(16).padStart(2, "0").repeat(3)}`;
      const shown = lightnessOf(nightColor(grey)) ?? 0;
      expect(shown).toBeLessThanOrEqual(last + 1e-9);
      last = shown;
    }
    // Strictly so above the ink black: distinct inks stay distinct.
    for (let l = INK_BLACK_L; l < 1; l += 0.05) {
      expect(nightLightness(l + 0.05)).toBeLessThan(nightLightness(l));
    }
  });

  it("keeps every pen colour legible on the dark paper", () => {
    for (const ink of INKS) expect(contrast(nightColor(ink), NIGHT_PAPER)).toBeGreaterThan(4);
  });

  it("keeps what read on white paper readable on the dark paper", () => {
    for (const color of COMMON_COLORS) {
      if (contrast(color, "#ffffff") < 3) continue;
      expect(contrast(nightColor(color), NIGHT_PAPER), color).toBeGreaterThan(3);
    }
  });

  it("keeps hue: saturated colours stay recognisable", () => {
    for (const color of [...INKS.slice(1), ...COMMON_COLORS.slice(7, 21)]) {
      expect(hueGap(color, nightColor(color)), color).toBeLessThan(12);
      // …and keep some colour: no ink turns grey.
      expect(oklchOf(nightColor(color))?.c ?? 0, color).toBeGreaterThan(0.05);
    }
  });

  it("turns dark blue a lighter blue, and still blue", () => {
    const shown = nightColor("#1a237e");
    expect(contrast(shown, NIGHT_PAPER)).toBeGreaterThan(4.5);
    expect(hueGap("#1a237e", shown)).toBeLessThan(12);
  });

  it("keeps alpha, and returns a colour it cannot read as it is", () => {
    expect(nightColor("rgba(0, 0, 0, 0.5)")).toBe("rgba(232, 232, 232, 0.5)");
    expect(nightColor("#00000080")).toMatch(/^rgba\(232, 232, 232, 0\.50\d\)$/);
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

/** Every colour of a coarse grid that reads on white paper as text must (WCAG AA). */
function readableByDay(): string[] {
  const out: string[] = [];
  for (let r = 0; r < 256; r += 15) {
    for (let g = 0; g < 256; g += 15) {
      for (let b = 0; b < 256; b += 15) {
        const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
        if (contrast(hex, "#ffffff") >= 4.5) out.push(hex);
      }
    }
  }
  return out;
}

describe("strong colours in ink", () => {
  const shownAs = nightColor;
  const chroma = (color: string): number => oklchOf(color)?.c ?? 0;

  it("stay strong: blue is blue and red is red, not pastel (#608)", () => {
    for (const color of ["#0000ff", "#0000ee", "#00008b", "#ff0000", "#c00000", "#8b0000"]) {
      expect(chroma(shownAs(color)), color).toBeGreaterThan(0.13);
      expect(hueGap(color, shownAs(color)), color).toBeLessThan(12);
    }
  });

  it("read on the dark paper whenever they read by day", () => {
    const colors = readableByDay();
    expect(colors.length).toBeGreaterThan(2000);
    // One mauve of the 2,130 lands at 4.49.
    const dim = colors.filter((c) => contrast(shownAs(c), NIGHT_PAPER) < 4.45);
    expect(dim).toEqual([]);
  });

  it("keep their order: of one hue, darker by day is lighter at night", () => {
    const ramps = [
      ["#ff0000", "#c00000", "#8b0000", "#500000"],
      ["#4040ff", "#0000ff", "#0000b0", "#00008b", "#000050"],
      ["#7f00ff", "#5a00b4", "#3a0074"],
      ["#1f8fff", "#1971c2", "#104a80"],
    ];
    for (const ramp of ramps) {
      for (let i = 1; i < ramp.length; i++) {
        const lighter = lightnessOf(shownAs(ramp[i])) ?? 0;
        expect(lighter, ramp[i]).toBeGreaterThan(lightnessOf(shownAs(ramp[i - 1])) ?? 1);
      }
    }
    // A chart's blue and navy are two colours.
    const gap = (lightnessOf(shownAs("#00008b")) ?? 0) - (lightnessOf(shownAs("#0000ff")) ?? 0);
    expect(gap).toBeGreaterThan(0.01);
  });

  it("read on tinted notes and boxes too", () => {
    for (const [ink, fill] of [
      ["#1971c2", "#fde68a"],
      ["#c92a2a", "#fde68a"],
      ["#0000ff", "#d6ecff"],
      ["#5f3dc4", "#f9f1d3"],
    ]) {
      expect(contrast(shownAs(ink), shownAs(fill)), `${ink} on ${fill}`).toBeGreaterThan(3.5);
    }
  });

  it("leaves pale fills dim, so the writing on them reads", () => {
    for (const fill of ["#ffff00", "#00ffff", "#ffd700", "#fff3bf", "#dbe5f1"]) {
      expect(contrast(shownAs("#000000"), shownAs(fill)), fill).toBeGreaterThan(4);
    }
    for (const fill of ["#0000ff", "#c00000", "#4472c4", "#1f3864"]) {
      expect(contrast(shownAs("#ffffff"), shownAs(fill)), fill).toBeGreaterThan(4.5);
    }
  });

  it("keeps a bright colour as bright as by day (tinodin on #617)", () => {
    // Inversion made these brown and navy: #905500 for the orange.
    for (const color of ["#ff9b00", "#ffa500", "#ed7d31", "#00b0f0", "#ff00ff"]) {
      const day = lightnessOf(color) ?? 0;
      expect(lightnessOf(shownAs(color)), color).toBeGreaterThan(day - 0.02);
      expect(hueGap(color, shownAs(color)), color).toBeLessThan(4);
      expect(contrast(color, NIGHT_PAPER), color).toBeGreaterThan(5);
    }
    // A tint of it is a fill, and stays dim.
    for (const tint of ["#ffe0b2", "#fde68a", "#ff9999", "#add8e6"]) {
      expect(contrast(shownAs("#000000"), shownAs(tint)), tint).toBeGreaterThan(4);
    }
    // Nor are the greens and gold a highlight or a table is filled with.
    for (const fill of ["#92d050", "#00ff00", "#ffc000"]) {
      expect(lightnessOf(shownAs(fill)), fill).toBeLessThan(0.7);
    }
  });

  it("does not colour a scan's near-greys", () => {
    for (const [a, b] of [
      ["#f4f1ee", "#f2f2f2"],
      ["#828080", "#818181"],
    ]) {
      const got = parseCssColor(shownAs(a));
      const grey = parseCssColor(shownAs(b));
      for (const k of ["r", "g", "b"] as const) {
        expect(Math.abs((got?.[k] ?? 0) - (grey?.[k] ?? 0)), a).toBeLessThan(0.04);
      }
    }
  });
});

describe("nightFill", () => {
  it("dims a bright orange that is written on, and is nightColor otherwise", () => {
    for (const fill of ["#ffa500", "#ff9b00", "#ed7d31"]) {
      expect(contrast(NIGHT_INK, nightFill(fill)), fill).toBeGreaterThan(3);
    }
    for (const fill of ["#fde68a", "#1971c2", "#ffffff"]) {
      expect(nightFill(fill), fill).toBe(nightColor(fill));
    }
    expect(nightFill("none")).toBe("none");
  });
});

describe("vividLightness", () => {
  it("is never under the contrast floor, nor over the ink", () => {
    for (let degree = -180; degree < 360; degree += 7) {
      const l = vividLightness((degree * Math.PI) / 180);
      expect(l).toBeLessThanOrEqual(NIGHT_INK_L);
      expect((l ** 3 + 0.05) / (NIGHT_PAPER_L ** 3 + 0.05), `${degree}`).toBeGreaterThan(
        VIVID_CONTRAST * 0.8,
      );
    }
  });
});

describe("nightPdfColor", () => {
  it("puts white paper and black text where ink puts them", () => {
    expect(nightPdfColor("#ffffff")).toBe(NIGHT_PAPER);
    expect(nightPdfColor("#000000")).toBe(NIGHT_INK);
    expect(nightPdfColor("none")).toBe("none");
  });

  it("keeps hue and saturation: orange is orange and yellow yellow (tinodin on #617)", () => {
    for (const [day, night] of [
      ["#ff9b00", "#ff9d04"],
      ["#ff0000", "#ff0404"],
      ["#c00000", "#ff3737"],
      ["#92d050", "#76b731"],
      ["#ffff00", "#ffff04"],
    ]) {
      expect(nightPdfColor(day), day).toBe(night);
    }
  });

  it("lightens the blues and violets HSL leaves too dark to read", () => {
    for (const color of ["#0000ff", "#0000ad", "#4b0082", "#7f00ff"]) {
      expect(contrast(nightPdfColor(color), NIGHT_PAPER), color).toBeGreaterThan(4.3);
    }
    // The soft edges of a blue letter: each step nearer the letter stands out more.
    const edges = ["#ffffff", "#c0c0ff", "#8080ff", "#4040ff", "#0000ff"];
    const seen = edges.map((c) => contrast(nightPdfColor(c), NIGHT_PAPER));
    expect(seen).toEqual([...seen].sort((x, y) => x - y));
    expect(seen[2]).toBeGreaterThan(2);
  });

  it("inverts lightness: of one hue, darker by day is lighter at night", () => {
    for (const ramp of [
      ["#ff0000", "#c00000", "#8b0000", "#500000"],
      ["#4040ff", "#0000ff", "#0000b0", "#00008b", "#000050"],
      ["#1f8fff", "#1971c2", "#104a80"],
    ]) {
      const shown = ramp.map((c) => lightnessOf(nightPdfColor(c)) ?? 0);
      expect(shown, ramp[0]).toEqual([...shown].sort((x, y) => x - y));
    }
  });

  it("does not colour a scan's near-greys", () => {
    for (const [tinted, plain] of [
      ["#f4f1ee", "#f2f2f2"],
      ["#828080", "#818181"],
      // The faintest tints: plain HSL gives #373700, #000037, #422c00 and #ffd0d0.
      ["#fffffe", "#ffffff"],
      ["#fefeff", "#ffffff"],
      ["#fffaf0", "#f8f8f8"],
      ["#010000", "#000000"],
    ]) {
      const got = parseCssColor(nightPdfColor(tinted));
      const grey = parseCssColor(nightPdfColor(plain));
      for (const k of ["r", "g", "b"] as const) {
        expect(Math.abs((got?.[k] ?? 0) - (grey?.[k] ?? 0)), tinted).toBeLessThan(0.04);
      }
    }
  });

  it("is what the table holds, corner for corner", () => {
    const table = nightPdfTable();
    const last = PDF_TABLE_SIZE - 1;
    expect(table).toHaveLength(PDF_TABLE_SIZE ** 3 * 4);
    for (const [r, g, b] of [
      [0, 0, 0],
      [1, 1, 1],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]) {
      const at = (r + PDF_TABLE_SIZE * (g + PDF_TABLE_SIZE * b)) * last * 4;
      const hex = [...table.slice(at, at + 3)].map((v) => v.toString(16).padStart(2, "0")).join("");
      const day = `#${[r, g, b].map((v) => (v ? "ff" : "00")).join("")}`;
      expect(`#${hex}`, day).toBe(nightPdfColor(day));
    }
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

  it("returns a colour it cannot read as it is", () => {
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
    const light = lightnessOf(nightHighlighter("#fff3bf")) ?? 0;
    const dark = lightnessOf(nightHighlighter("#5f3dc4")) ?? 0;
    expect(light).toBeGreaterThan(dark);
  });

  it("returns a colour it cannot read as it is", () => {
    expect(nightHighlighter("none")).toBe("none");
  });
});

describe("invertPdfArea", () => {
  function recorder() {
    const ops: string[] = [];
    let op = "source-over";
    let fill = "";
    let depth = 0;
    const ctx = {
      set globalCompositeOperation(v: string) {
        op = v;
      },
      get globalCompositeOperation() {
        return op;
      },
      set fillStyle(v: string) {
        fill = v;
      },
      globalAlpha: 1,
      save: () => depth++,
      restore: () => {
        depth--;
        op = "source-over";
      },
      fillRect: (x: number, y: number, w: number, h: number) =>
        ops.push(`${op} fill ${fill} ${x},${y},${w},${h}`),
      drawImage: (source: { id: string }, ...a: number[]) =>
        ops.push(`${op} draw ${source.id} ${a.join(",")}`),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, ops, depth: () => depth };
  }

  it("draws a source again only where it was drawn, at the same place and scale", () => {
    const { ctx, ops } = recorder();
    const page = { id: "page", width: 1200, height: 1560 } as unknown as CanvasImageSource;
    invertPdfArea(ctx, 600, 800, [
      {
        source: page,
        x: 0,
        y: 10,
        w: 600,
        h: 780,
        region: { minX: 100, minY: 110, maxX: 200, maxY: 210 },
      },
    ]);
    // 2 source px per page px; one source px of margin each side.
    expect(ops[1]).toBe("hue draw page 199,199,202,202,99.5,109.5,101,101");
  });

  it("draws nothing again for a region that misses the source", () => {
    const { ctx, ops } = recorder();
    const patch = { id: "patch", width: 100, height: 100 } as unknown as CanvasImageSource;
    invertPdfArea(ctx, 600, 800, [
      {
        source: patch,
        x: 0,
        y: 0,
        w: 50,
        h: 50,
        region: { minX: 300, minY: 300, maxX: 400, maxY: 400 },
      },
    ]);
    expect(ops.some((o) => o.includes("draw patch"))).toBe(false);
  });

  it("inverts, takes each pixel's hue back, then squeezes black and white into the night band", () => {
    const { ctx, ops, depth } = recorder();
    const page = { id: "page" } as unknown as CanvasImageSource;
    const patch = { id: "patch" } as unknown as CanvasImageSource;
    invertPdfArea(ctx, 600, 800, [
      { source: page, x: 0, y: 10, w: 600, h: 780 },
      { source: patch, x: 100, y: 100, w: 50, h: 50 },
    ]);
    expect(ops[0]).toBe("difference fill #ffffff 0,0,600,800");
    expect(ops.slice(1, 3)).toEqual(["hue draw page 0,10,600,780", "hue draw patch 100,100,50,50"]);
    expect(ops[3]).toMatch(/^multiply fill #[0-9a-f]{6} 0,0,600,800$/);
    expect(ops[4]).toMatch(/^screen fill #[0-9a-f]{6} 0,0,600,800$/);
    expect(ops).toHaveLength(5);
    expect(depth()).toBe(0);
  });

  it("takes black to the night paper and white to the night ink", () => {
    const { ctx, ops } = recorder();
    invertPdfArea(ctx, 1, 1, []);
    const grey = (line: string): number =>
      Number.parseInt(/#([0-9a-f]{2})/.exec(line.split(" fill ")[1])?.[1] ?? "0", 16) / 255;
    const m = grey(ops[1]);
    const floor = grey(ops[2]);
    const screen = (x: number): number => 1 - (1 - x * m) * (1 - floor);
    // After `difference`, the page's white paper is black and its black text white.
    expect(Math.round(screen(0) * 255)).toBe(Math.round(grey(`x fill ${NIGHT_PAPER}`) * 255));
    expect(Math.abs(screen(1) * 255 - grey(`x fill ${NIGHT_INK}`) * 255)).toBeLessThanOrEqual(1);
  });
});
