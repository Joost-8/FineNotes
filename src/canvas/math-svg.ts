/**
 * A laid-out formula (`math-layout.ts`) as an SVG picture: for a surface the
 * browser draws, where it stays sharp at any zoom. In black: a page uses it
 * as a mask and gives it the text's colour. PURE.
 */

import { MATH_FONT_FAMILY, type MathLayout, type MathOp, type MathSegment } from "./math-layout";

/** Room round the formula, so that no stroke's edge is cut. */
const PAD = 1.5;

const n = (value: number): string => String(Math.round(value * 100) / 100);

function escaped(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function pathData(segments: readonly MathSegment[]): string {
  return segments.map(([k, ...at]) => k + at.map(n).join(" ")).join("");
}

function opSvg(op: MathOp): string {
  switch (op.k) {
    case "glyph": {
      const style = `${op.italic ? ' font-style="italic"' : ""}${op.bold ? ' font-weight="bold"' : ""}`;
      return `<text x="${n(op.x)}" y="${n(op.y)}" font-size="${n(op.size)}"${style}>${escaped(op.s)}</text>`;
    }
    case "rule":
      return `<rect x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}"/>`;
    case "path":
      return op.fill
        ? `<path d="${pathData(op.d)}"/>`
        : `<path d="${pathData(op.d)}" fill="none" stroke="#000" stroke-width="${n(op.w)}"/>`;
  }
}

export interface MathSvg {
  svg: string;
  /** Its size and how far it reaches under the baseline, in the layout's px. */
  width: number;
  height: number;
  depth: number;
}

export function layoutToSvg(layout: MathLayout): MathSvg {
  const width = Math.max(1, layout.w) + 2 * PAD;
  const height = Math.max(1, layout.a + layout.d) + 2 * PAD;
  const box = `${n(-PAD)} ${n(-layout.a - PAD)} ${n(width)} ${n(height)}`;
  const font = escaped(MATH_FONT_FAMILY);
  const ops = layout.ops.map(opSvg).join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${n(width)}" height="${n(height)}"` +
    ` font-family="${font}" stroke-linecap="round" stroke-linejoin="round">${ops}</svg>`;
  return { svg, width, height, depth: layout.d + PAD };
}

/** An SVG as a CSS `url(…)`. */
export function svgUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
