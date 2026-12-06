/**
 * The mouse cursor over the page on a computer (FineNotes#27): a dot in the
 * ink colour, as wide as the pen writes at the zoom in use, in place of the
 * arrow. The highlighter shows a circle as wide as it marks, in its own
 * see-through colour (a slim upright bar with the chisel tip), the laser a
 * glowing point in its colour, and while the pen is down any pen shrinks to a
 * 2 px dot so it never hides the ink being written, as rnote does.
 *
 * Every shape has a rim and a faint dark ring around it, so white ink still
 * shows on white paper and black ink on dark paper. A dot's rim is white,
 * or dark for a light ink (`rimFor`): white around white ink reads as part
 * of the dot and makes it look wider than the line.
 *
 * PURE: no DOM, no Obsidian. The cursor is an SVG data URL for CSS `cursor`.
 */

import { parseCssColor } from "../canvas/night";

/** What the setting "Cursor over the page" shows while a pen is in hand. */
export type PenCursorStyle = "ink" | "crosshair" | "arrow" | "none";

export const PEN_CURSOR_STYLES: readonly PenCursorStyle[] = ["ink", "crosshair", "arrow", "none"];

/**
 * A stored cursor setting as one. Before FineNotes#27 it was a boolean, "Crosshair
 * cursor": on becomes the ink dot (its successor), off stays the arrow.
 * Anything else is the default, the ink dot.
 */
export function penCursorStyleOf(value: unknown): PenCursorStyle {
  if (value === false) return "arrow";
  return (PEN_CURSOR_STYLES as readonly unknown[]).includes(value)
    ? (value as PenCursorStyle)
    : "ink";
}

/** The tools that wear a cursor of their own. */
export type CursorTool = "pen" | "highlighter" | "shape" | "laser";

/** The tool in hand as one that wears a cursor of its own, or `null` (the eraser, the lasso, text). */
export function cursorToolOf(tool: string): CursorTool | null {
  return tool === "pen" || tool === "highlighter" || tool === "shape" || tool === "laser"
    ? tool
    : null;
}

/** A CSS cursor image, its size and its hotspot, in CSS px from the image's top left. */
export interface PenCursor {
  url: string;
  width: number;
  height: number;
  hotX: number;
  hotY: number;
}

/** The dot's diameter on screen, in CSS px: never a speck, never a disc that hides the page. */
export const MIN_CURSOR_PX = 6;
export const MAX_CURSOR_PX = 64;
/**
 * The smallest dot drawn under a Pencil hovering over the iPad's screen
 * (discussion #400): nearly the ink's own size, for the pen itself shows
 * where it is. A mouse's is larger, as nothing else marks its place, and so
 * is a desk tablet's pen on Linux (#266), which is far from its dot.
 */
export const MIN_HOVER_PX = 3;
/** The dot a pen shrinks to while it writes. */
export const DRAWING_DOT_PX = 2;

/** The white rim, and the faint dark ring outside it. */
const RIM_PX = 1.5;
const RING_PX = 1;
/** The same round a hovering pen's dot. */
const HOVER_RIM_PX = 0.75;
const HOVER_RING_PX = 0.5;
const RING = "rgba(0,0,0,0.35)";
/** Ink used when the colour given cannot be read: the default pen's soft black, `#1a1a1a`. */
const FALLBACK_INK = { r: 0x1a / 255, g: 0x1a / 255, b: 0x1a / 255, a: 1 };

/**
 * The cursor for `tool` writing in `color` (any colour the page can show:
 * hex, `rgb()` or `rgba()`) with a nib `widthPx` CSS px wide on screen.
 * `highlighterAlpha` is how see-through highlighter ink is drawn, `chisel`
 * its tip. With `drawing`, a pen is down: a pen, highlighter or shape is a
 * 2 px dot, the laser stays as it is. With `hovering`, the image is drawn
 * under a pen in the air.
 */
export function cursorFor(
  tool: CursorTool,
  color: string,
  widthPx: number,
  options: {
    drawing?: boolean;
    hovering?: boolean;
    highlighterAlpha?: number;
    chisel?: boolean;
  } = {},
): PenCursor {
  const ink = inkOf(color);
  if (tool === "laser") return laserCursor(ink);
  if (options.drawing === true) return dotCursor(ink);
  const hovering = options.hovering === true;
  const size = cursorSize(widthPx, hovering);
  if (tool === "highlighter") {
    const alpha = clamp(options.highlighterAlpha ?? 0.4, 0, 1);
    const marker = { ...ink, alpha: ink.alpha * alpha };
    return options.chisel === true ? barCursor(marker, size) : discCursor(marker, size);
  }
  return hovering ? discCursor(ink, size, HOVER_RIM_PX, HOVER_RING_PX) : discCursor(ink, size);
}

/**
 * A nib width on screen as a cursor size: whole px between
 * {@link MIN_CURSOR_PX} (under a hovering pen {@link MIN_HOVER_PX}) and
 * {@link MAX_CURSOR_PX}. Whole px, so a zoom that
 * changes the width by a fraction makes no new cursor; non-finite is the
 * smallest.
 */
export function cursorSize(widthPx: number, hovering = false): number {
  const least = hovering ? MIN_HOVER_PX : MIN_CURSOR_PX;
  if (!Number.isFinite(widthPx)) return least;
  return Math.round(clamp(widthPx, least, MAX_CURSOR_PX));
}

/** A cursor as the value of CSS `cursor`, with `fallback` for a browser that refuses the image. */
export function cursorCss(cursor: PenCursor, fallback: string): string {
  return `url("${cursor.url}") ${cursor.hotX} ${cursor.hotY}, ${fallback}`;
}

/**
 * The small crosshair (FineNotes#25), 17 px with a white halo: the same
 * image `styles.css` gives the mouse, for the pen-hover cursor to draw.
 */
export function crosshairCursor(): PenCursor {
  const arms = "M8.5 1v6M8.5 10v6M1 8.5h6M10 8.5h6";
  return image(17, 17, [
    `<path d='${arms}' stroke='white' stroke-width='3' stroke-linecap='round'/>`,
    `<path d='${arms}' stroke='black' stroke-width='1' stroke-linecap='round'/>`,
  ]);
}

// --- A hovering pen (FineNotes#266) ------------------------------------------

/** The parts of Obsidian's `Platform` the pen cursor reads. */
export interface CursorPlatform {
  isLinux: boolean;
  isMobile: boolean;
  isIosApp?: boolean;
}

/**
 * Whether the page draws the cursor itself while a pen hovers. On Linux
 * computers a tablet pen hovering over Obsidian (Chromium on Wayland) shows
 * the system arrow whatever CSS `cursor` asks for, while a mouse shows the
 * ink dot. On the iPad an Apple Pencil that can hover (iPad Pro M2 and
 * later, Pencil 2 or Pro) shows nothing at all, though WebKit sends its
 * hover as pointer events (discussion #353). On Windows and macOS the CSS
 * cursor reaches the pen; on Android the system draws its own hover dot.
 */
export function drawsPenHoverCursor(platform: CursorPlatform): boolean {
  return (platform.isLinux && !platform.isMobile) || platform.isIosApp === true;
}

/**
 * The cursor style the page wears: the setting, where a cursor can show
 * (a computer, or a pen hovering where the page draws it); else the arrow,
 * which on a phone or tablet means nothing is drawn.
 */
export function penCursorStyleFor(stored: unknown, platform: CursorPlatform): PenCursorStyle {
  return platform.isMobile && !drawsPenHoverCursor(platform) ? "arrow" : penCursorStyleOf(stored);
}

/** The parts of a pointer event the pen-hover cursor reads. */
export interface HoverEventLike {
  type: string;
  pointerType: string;
  buttons: number;
}

/**
 * What one pointer event over the page does to the drawn pen cursor:
 * `"show"` (and follow) for a pen hovering, its tip up (a side button may be held); `"hide"` for
 * a pen touching down or leaving, and for a mouse moving, which wears the
 * CSS cursor; `"keep"` for anything else. A finger keeps it: on the iPad the
 * writing hand rests on the glass under a hovering Pencil (a scroll or pinch
 * hides it on its own).
 */
export function penHoverAction(event: HoverEventLike): "show" | "hide" | "keep" {
  if (event.pointerType !== "pen") {
    return event.type === "pointermove" && event.pointerType === "mouse" ? "hide" : "keep";
  }
  switch (event.type) {
    case "pointermove":
      return (event.buttons & 1) === 0 ? "show" : "hide";
    case "pointerdown":
    case "pointerup":
    case "pointercancel":
    case "pointerleave":
      return "hide";
    default:
      return "keep";
  }
}

/**
 * Where the drawn cursor's top left goes, in px from the surface's top left,
 * so its middle sits on the pen: to the screen's own pixel (`dpr` of them to
 * a px), so a slow move glides rather than steps.
 */
export function hoverCursorOffset(
  clientX: number,
  clientY: number,
  host: { left: number; top: number },
  cursor: { width: number; height: number },
  dpr: number,
): { x: number; y: number } {
  const snap = (v: number): number => Math.round(v * dpr) / dpr;
  return {
    x: snap(clientX - host.left - cursor.width / 2),
    y: snap(clientY - host.top - cursor.height / 2),
  };
}

// --- Shapes ----------------------------------------------------------------

interface Ink {
  hex: string;
  alpha: number;
}

/**
 * The rim around a dot of `hex` ink: white, so dark ink shows on dark
 * paper; dark for a light ink, whose white rim would read as part of the
 * dot and make it look wider than the line (discussion #404).
 */
export function rimFor(hex: string): string {
  const v = (i: number): number => parseInt(hex.slice(i, i + 2), 16) / 255;
  const light = 0.2126 * v(1) + 0.7152 * v(3) + 0.0722 * v(5);
  return light > 0.6 ? "#1a1a1a" : "#fff";
}

/** A filled circle as wide as the nib, rimmed to stand apart from its ink (`rimFor`), ringed in faint dark. */
function discCursor(ink: Ink, size: number, rim = RIM_PX, ring = RING_PX): PenCursor {
  const box = Math.ceil(size + 2 * (rim + ring));
  const c = box / 2;
  const r = size / 2;
  return image(box, box, [
    circle(c, r + rim + ring / 2, "none", RING, ring),
    // A see-through ink (the highlighter) keeps the white rim: it never reads as solid.
    circle(c, r + rim / 2, "none", ink.alpha < 1 ? "#fff" : rimFor(ink.hex), rim),
    circle(c, r, ink.hex, "none", 0, ink.alpha),
  ]);
}

/**
 * The chisel tip: a slim upright bar as tall as the highlighter's nib, its fill as
 * see-through as the highlighter ink, rimmed and ringed as the dot is.
 */
function barCursor(ink: Ink, size: number): PenCursor {
  const height = Math.max(size, 10);
  const width = Math.round(clamp(height / 4, 4, 10));
  const pad = RIM_PX + RING_PX;
  const boxW = Math.ceil(width + 2 * pad);
  const boxH = Math.ceil(height + 2 * pad);
  const x = (boxW - width) / 2;
  const y = (boxH - height) / 2;
  return image(boxW, boxH, [
    rect(
      x - RIM_PX - RING_PX / 2,
      y - RIM_PX - RING_PX / 2,
      width + 2 * RIM_PX + RING_PX,
      height + 2 * RIM_PX + RING_PX,
      "none",
      RING,
      RING_PX,
    ),
    rect(x - RIM_PX / 2, y - RIM_PX / 2, width + RIM_PX, height + RIM_PX, "none", "#fff", RIM_PX),
    rect(x, y, width, height, ink.hex, "none", 0, ink.alpha),
  ]);
}

/** The point a pen shrinks to while it writes: the ink colour, nothing around it. */
function dotCursor(ink: Ink): PenCursor {
  const box = DRAWING_DOT_PX + 2;
  return image(box, box, [circle(box / 2, DRAWING_DOT_PX / 2, ink.hex, "none", 0, ink.alpha)]);
}

/** The laser: a glowing point in the chosen laser colour, unlike any pen. */
function laserCursor(ink: Ink): PenCursor {
  const box = 24;
  const c = box / 2;
  const glow =
    `<defs><radialGradient id='g'><stop offset='0' stop-color='${ink.hex}' stop-opacity='0.55'/>` +
    `<stop offset='1' stop-color='${ink.hex}' stop-opacity='0'/></radialGradient></defs>` +
    `<circle cx='${c}' cy='${c}' r='${c}' fill='url(#g)'/>`;
  return image(box, box, [
    glow,
    circle(c, 4.5 + RING_PX / 2, "none", RING, RING_PX),
    circle(c, 4.5, "#fff", "none", 0),
    circle(c, 3.5, ink.hex, "none", 0),
  ]);
}

// --- SVG -------------------------------------------------------------------

function image(width: number, height: number, parts: string[]): PenCursor {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}' ` +
    `viewBox='0 0 ${width} ${height}'>${parts.join("")}</svg>`;
  return {
    url: `data:image/svg+xml,${escapeSvg(svg)}`,
    width,
    height,
    hotX: Math.floor(width / 2),
    hotY: Math.floor(height / 2),
  };
}

function circle(
  c: number,
  r: number,
  fill: string,
  stroke: string,
  strokeWidth: number,
  opacity = 1,
): string {
  const op = opacity < 1 ? ` fill-opacity='${num(opacity)}'` : "";
  const line = strokeWidth > 0 ? ` stroke-width='${num(strokeWidth)}'` : "";
  return `<circle cx='${num(c)}' cy='${num(c)}' r='${num(r)}' fill='${fill}'${op} stroke='${stroke}'${line}/>`;
}

function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke: string,
  strokeWidth: number,
  opacity = 1,
): string {
  const op = opacity < 1 ? ` fill-opacity='${num(opacity)}'` : "";
  const line = strokeWidth > 0 ? ` stroke-width='${num(strokeWidth)}'` : "";
  const rx = num(Math.min(w, h) / 2);
  return (
    `<rect x='${num(x)}' y='${num(y)}' width='${num(w)}' height='${num(h)}' rx='${rx}' ` +
    `fill='${fill}'${op} stroke='${stroke}'${line}/>`
  );
}

/**
 * An SVG for a CSS `url("…")` data URL: the characters that would end the
 * string or the URL, or start a fragment (`#` in a colour), percent-encoded.
 * The SVG's own quotes are single, so the CSS string can be double.
 */
export function escapeSvg(svg: string): string {
  return svg.replace(
    /["%#<>{}\\\n\r]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  );
}

/**
 * A colour as a six-digit hex and an opacity, which is all the SVG is ever
 * given: nothing from settings reaches the markup as written.
 */
function inkOf(color: string): Ink {
  const rgba = parseCssColor(color) ?? FALLBACK_INK;
  const byte = (v: number): string =>
    Math.round(clamp(v, 0, 1) * 255)
      .toString(16)
      .padStart(2, "0");
  return { hex: `#${byte(rgba.r)}${byte(rgba.g)}${byte(rgba.b)}`, alpha: clamp(rgba.a, 0, 1) };
}

function num(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
