/**
 * A typeset formula's SVG, as MathJax writes it, read into a
 * {@link MathLayout}: each glyph's outline becomes a filled path and each bar
 * (a fraction's, a root's line) a rule, in the layout's own coordinates
 * (origin at the formula's left edge, on its baseline, y down). The painter
 * that draws a hand-set formula (`paintLayout`) draws these too, on the page,
 * in the editor's preview and in the PDF export alike.
 *
 * The tree is read through {@link SvgReader}, so a DOM element, MathJax's
 * own lite tree or a test's plain objects all work.
 *
 * What it reads is what MathJax's SVG output holds for a formula: groups with
 * `translate`, `scale` and `matrix` transforms, `<use>` of an outline in
 * `<defs>`, `<path>` and `<rect>`. Anything else (a nested `<svg>` that clips
 * a stretched bracket, `<text>`, a rotation, an arc) is not guessed at: the
 * result is `null`, and the caller sets the formula another way.
 *
 * Pure: no DOM.
 */

import type { MathLayout, MathOp, MathSegment } from "./math-layout";

/** How the tree being read is walked. */
export interface SvgReader<N> {
  /** The tag name in lower case (`svg`, `g`, `use`…); text and the like start with `#`. */
  kind(node: N): string;
  /** An attribute's value, or nothing when the element has none. */
  attr(node: N, name: string): string | null | undefined;
  children(node: N): readonly N[];
}

/** An SVG transform as a matrix: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = readonly [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** The most outline pieces and the deepest nesting read before the formula is left alone. */
const MAX_OPS = 20000;
const MAX_DEPTH = 64;
/** MathJax's own units to the em, when the SVG does not say otherwise. */
const DEFAULT_UNITS_PER_EM = 1000;

/** `m` × `n`: `n` applied first, as an SVG transform list composes. */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/**
 * A `transform` attribute as a matrix: `translate`, `scale` and `matrix`,
 * listed left to right as SVG applies them. Nothing is the identity; a
 * rotation, a skew or text that is not a transform is `null`.
 */
export function parseTransform(source: string | null | undefined): Matrix | null {
  if (source === null || source === undefined || source.trim() === "") return IDENTITY;
  const call = /([A-Za-z]+)\s*\(([^)]*)\)/g;
  let total: Matrix = IDENTITY;
  let rest = source;
  for (const found of source.matchAll(call)) {
    const args = found[2]
      .split(/[\s,]+/)
      .filter((s) => s !== "")
      .map(Number);
    if (args.some((n) => !Number.isFinite(n))) return null;
    let m: Matrix;
    switch (found[1]) {
      case "translate":
        if (args.length < 1 || args.length > 2) return null;
        m = [1, 0, 0, 1, args[0], args[1] ?? 0];
        break;
      case "scale":
        if (args.length < 1 || args.length > 2) return null;
        m = [args[0], 0, 0, args[1] ?? args[0], 0, 0];
        break;
      case "matrix":
        if (args.length !== 6) return null;
        m = [args[0], args[1], args[2], args[3], args[4], args[5]];
        break;
      default:
        return null;
    }
    total = multiply(total, m);
    rest = rest.replace(found[0], "");
  }
  // Anything left over, other than the commas and spaces between calls, is not a transform.
  return rest.replace(/[\s,]+/g, "") === "" ? total : null;
}

const PATH_TOKEN = /[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

/**
 * SVG path data as absolute `M L Q C Z` segments. Relative commands, `H`,
 * `V`, `S` and `T` are resolved; an arc, or data that does not add up, is
 * `null`.
 */
export function parseSvgPath(d: string): MathSegment[] | null {
  const tokens = d.match(PATH_TOKEN) ?? [];
  const out: MathSegment[] = [];
  let i = 0;
  let cmd = "";
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  // The last control point and which curve it belonged to, for S and T.
  let ctrlX = 0;
  let ctrlY = 0;
  let ctrlKind: "" | "C" | "Q" = "";
  const isCommand = (t: string): boolean => /^[A-Za-z]$/.test(t);
  const take = (count: number): number[] | null => {
    const got: number[] = [];
    for (let n = 0; n < count; n++) {
      const t = tokens[i];
      if (t === undefined || isCommand(t)) return null;
      const v = Number(t);
      if (!Number.isFinite(v)) return null;
      got.push(v);
      i++;
    }
    return got;
  };
  while (i < tokens.length) {
    const t = tokens[i];
    if (isCommand(t)) {
      cmd = t;
      i++;
      if (cmd === "Z" || cmd === "z") {
        out.push(["Z"]);
        cx = startX;
        cy = startY;
        ctrlKind = "";
        continue;
      }
    } else if (cmd === "" || cmd === "Z" || cmd === "z") {
      return null;
    }
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    switch (cmd.toUpperCase()) {
      case "M": {
        const v = take(2);
        if (!v) return null;
        cx = v[0] + ox;
        cy = v[1] + oy;
        startX = cx;
        startY = cy;
        out.push(["M", cx, cy]);
        // More pairs after a move are lines.
        cmd = rel ? "l" : "L";
        ctrlKind = "";
        break;
      }
      case "L": {
        const v = take(2);
        if (!v) return null;
        cx = v[0] + ox;
        cy = v[1] + oy;
        out.push(["L", cx, cy]);
        ctrlKind = "";
        break;
      }
      case "H": {
        const v = take(1);
        if (!v) return null;
        cx = v[0] + ox;
        out.push(["L", cx, cy]);
        ctrlKind = "";
        break;
      }
      case "V": {
        const v = take(1);
        if (!v) return null;
        cy = v[0] + oy;
        out.push(["L", cx, cy]);
        ctrlKind = "";
        break;
      }
      case "C": {
        const v = take(6);
        if (!v) return null;
        const [x1, y1, x2, y2] = [v[0] + ox, v[1] + oy, v[2] + ox, v[3] + oy];
        cx = v[4] + ox;
        cy = v[5] + oy;
        out.push(["C", x1, y1, x2, y2, cx, cy]);
        ctrlX = x2;
        ctrlY = y2;
        ctrlKind = "C";
        break;
      }
      case "S": {
        const v = take(4);
        if (!v) return null;
        const x1 = ctrlKind === "C" ? 2 * cx - ctrlX : cx;
        const y1 = ctrlKind === "C" ? 2 * cy - ctrlY : cy;
        const [x2, y2] = [v[0] + ox, v[1] + oy];
        cx = v[2] + ox;
        cy = v[3] + oy;
        out.push(["C", x1, y1, x2, y2, cx, cy]);
        ctrlX = x2;
        ctrlY = y2;
        ctrlKind = "C";
        break;
      }
      case "Q": {
        const v = take(4);
        if (!v) return null;
        const [x1, y1] = [v[0] + ox, v[1] + oy];
        cx = v[2] + ox;
        cy = v[3] + oy;
        out.push(["Q", x1, y1, cx, cy]);
        ctrlX = x1;
        ctrlY = y1;
        ctrlKind = "Q";
        break;
      }
      case "T": {
        const v = take(2);
        if (!v) return null;
        const x1 = ctrlKind === "Q" ? 2 * cx - ctrlX : cx;
        const y1 = ctrlKind === "Q" ? 2 * cy - ctrlY : cy;
        cx = v[0] + ox;
        cy = v[1] + oy;
        out.push(["Q", x1, y1, cx, cy]);
        ctrlX = x1;
        ctrlY = y1;
        ctrlKind = "Q";
        break;
      }
      default:
        // An arc, or a letter that is no command.
        return null;
    }
  }
  return out;
}

/** What a read of one formula's tree comes to; thrown inside, `null` outside. */
class Unsupported extends Error {}

/** Coordinates are kept to a hundredth of a pixel: sharp at any zoom, and small (no -0). */
function round(n: number): number {
  return Math.round(n * 100) / 100 + 0;
}

/** The `viewBox` as [x, y, w, h], or nothing when it is not four numbers. */
function readViewBox(text: string | null | undefined): [number, number, number, number] | null {
  if (!text) return null;
  const v = text
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (v.length !== 4 || v.some((n) => !Number.isFinite(n)) || !(v[2] > 0)) return null;
  return [v[0], v[1], v[2], v[3]];
}

/** A number attribute, `fallback` when it is not there; `NaN` when it is not a number. */
function numberAttr<N>(reader: SvgReader<N>, node: N, name: string, fallback: number): number {
  const text = reader.attr(node, name);
  if (text === null || text === undefined || text === "") return fallback;
  return Number(text);
}

/**
 * The units to the em of an SVG, read from its own `width` in `ex` against
 * its `viewBox`: `emOverEx` is the em over the ex the formula was typeset
 * with. MathJax uses 1000; the check keeps a formula from coming out the
 * wrong size if that were ever not so.
 */
function unitsPerEm(
  widthAttr: string | null | undefined,
  boxWidth: number,
  emOverEx: number,
): number {
  const ex = /^\s*([0-9]*\.?[0-9]+)\s*ex\s*$/.exec(widthAttr ?? "");
  if (!ex) return DEFAULT_UNITS_PER_EM;
  const widthEx = Number(ex[1]);
  const units = (boxWidth * emOverEx) / widthEx;
  return units >= 500 && units <= 2000 ? units : DEFAULT_UNITS_PER_EM;
}

/**
 * The `<svg>` element `root` set at `size` px to the em, as a layout; `null`
 * when it holds something this does not draw (see the file's comment), or
 * nothing at all.
 *
 * `emOverEx`: the em over the ex that the formula was typeset with (MathJax's
 * `em` and `ex` options), to check the SVG's units against its width.
 */
export function svgToLayout<N>(
  root: N,
  reader: SvgReader<N>,
  size: number,
  emOverEx = 2,
): MathLayout | null {
  const box = readViewBox(reader.attr(root, "viewBox"));
  if (!box || !(size > 0)) return null;
  const k = size / unitsPerEm(reader.attr(root, "width"), box[2], emOverEx);
  const originX = box[0] * k;

  // Every element with an id (the outlines in <defs>), to follow a <use> to.
  const byId = new Map<string, N>();
  const collect = (node: N, depth: number): void => {
    if (depth > MAX_DEPTH) throw new Unsupported();
    if (reader.kind(node).startsWith("#")) return;
    const id = reader.attr(node, "id");
    if (id) byId.set(id, node);
    for (const child of reader.children(node)) collect(child, depth + 1);
  };

  const ops: MathOp[] = [];
  const pathCache = new Map<string, MathSegment[]>();
  const push = (op: MathOp): void => {
    if (ops.length >= MAX_OPS) throw new Unsupported();
    ops.push(op);
  };
  const px = (m: Matrix, x: number, y: number): number =>
    round((m[0] * x + m[2] * y + m[4]) * k - originX);
  const py = (m: Matrix, x: number, y: number): number => round((m[1] * x + m[3] * y + m[5]) * k);

  const emitPath = (segs: readonly MathSegment[], m: Matrix): void => {
    if (segs.length === 0) return;
    const d: MathSegment[] = segs.map((s): MathSegment => {
      switch (s[0]) {
        case "Z":
          return ["Z"];
        case "Q":
          return ["Q", px(m, s[1], s[2]), py(m, s[1], s[2]), px(m, s[3], s[4]), py(m, s[3], s[4])];
        case "C":
          return [
            "C",
            px(m, s[1], s[2]),
            py(m, s[1], s[2]),
            px(m, s[3], s[4]),
            py(m, s[3], s[4]),
            px(m, s[5], s[6]),
            py(m, s[5], s[6]),
          ];
        default:
          return [s[0], px(m, s[1], s[2]), py(m, s[1], s[2])];
      }
    });
    push({ k: "path", w: 0, fill: true, d });
  };

  const emitRect = (x: number, y: number, w: number, h: number, m: Matrix): void => {
    if (!(w > 0) || !(h > 0)) return;
    if (Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9) {
      const x0 = px(m, x, y);
      const x1 = px(m, x + w, y + h);
      const y0 = py(m, x, y);
      const y1 = py(m, x + w, y + h);
      const rw = Math.abs(x1 - x0);
      const rh = Math.abs(y1 - y0);
      if (rw > 0 && rh > 0) {
        push({ k: "rule", x: Math.min(x0, x1), y: Math.min(y0, y1), w: rw, h: rh });
      }
      return;
    }
    emitPath([["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]], m);
  };

  /** A `<path>`'s outline under `m`, its data read once however many times it is used. */
  const outline = (node: N, m: Matrix): void => {
    const d = reader.attr(node, "d") ?? "";
    let segs = pathCache.get(d);
    if (!segs) {
      const parsed = parseSvgPath(d);
      if (!parsed) throw new Unsupported();
      segs = parsed;
      pathCache.set(d, segs);
    }
    emitPath(segs, m);
  };

  const walk = (node: N, parent: Matrix, depth: number): void => {
    if (depth > MAX_DEPTH) throw new Unsupported();
    const kind = reader.kind(node);
    // Text between elements and the like; the title and the definitions are not drawn.
    if (kind.startsWith("#") || kind === "defs" || kind === "title" || kind === "desc") return;
    if (reader.attr(node, "data-mml-node") === "merror" || reader.attr(node, "data-mjx-error")) {
      throw new Unsupported();
    }
    const own = parseTransform(reader.attr(node, "transform"));
    if (!own) throw new Unsupported();
    const m = multiply(parent, own);
    switch (kind) {
      case "g":
      case "svg":
        // The outermost <svg> is the formula; one inside it clips (a stretched bracket's pieces).
        if (kind === "svg" && depth > 0) throw new Unsupported();
        for (const child of reader.children(node)) walk(child, m, depth + 1);
        return;
      case "use": {
        const href = reader.attr(node, "xlink:href") ?? reader.attr(node, "href") ?? "";
        const target = href.startsWith("#") ? byId.get(href.slice(1)) : undefined;
        if (target === undefined) throw new Unsupported();
        const dx = numberAttr(reader, node, "x", 0);
        const dy = numberAttr(reader, node, "y", 0);
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new Unsupported();
        // The target is read as if it stood here: its own transform goes inside the use's.
        walk(target, multiply(m, [1, 0, 0, 1, dx, dy]), depth + 1);
        return;
      }
      case "path":
        outline(node, m);
        return;
      case "rect": {
        const x = numberAttr(reader, node, "x", 0);
        const y = numberAttr(reader, node, "y", 0);
        const w = numberAttr(reader, node, "width", 0);
        const h = numberAttr(reader, node, "height", 0);
        if (![x, y, w, h].every(Number.isFinite)) throw new Unsupported();
        const fill = reader.attr(node, "fill");
        if (fill === "none") {
          // A frame (\boxed, \fbox): its outline, as four bars the stroke's width.
          const s = numberAttr(reader, node, "stroke-width", Number.NaN);
          if (!(s > 0)) throw new Unsupported();
          emitRect(x - s / 2, y - s / 2, w + s, s, m);
          emitRect(x - s / 2, y + h - s / 2, w + s, s, m);
          emitRect(x - s / 2, y + s / 2, s, h - s, m);
          emitRect(x + w - s / 2, y + s / 2, s, h - s, m);
          return;
        }
        // A coloured ground (\colorbox) would cover the formula in ink: the built-in layout sets it.
        if (fill !== undefined && fill !== "currentColor") throw new Unsupported();
        emitRect(x, y, w, h, m);
        return;
      }
      default:
        throw new Unsupported();
    }
  };

  try {
    collect(root, 0);
    walk(root, IDENTITY, 0);
  } catch (error) {
    if (error instanceof Unsupported) return null;
    throw error;
  }
  if (ops.length === 0) return null;
  return {
    w: round(box[2] * k),
    a: Math.max(0, round(-box[1] * k)),
    d: Math.max(0, round((box[1] + box[3]) * k)),
    ops,
  };
}
