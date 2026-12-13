/**
 * A sticky note's paper, painted rather than loaded: no file per colour in
 * the vault, any colour, crisp at every zoom and in a PDF, and nothing to
 * decode before it shows. Everything is drawn inside the note's own box, so
 * the tiles a note covers are exactly the tiles its bounds name (a drop
 * shadow outside it would outlive a move in the tiles beside it).
 *
 * No DOM beyond the canvas context it is handed.
 */

import type { ImageElement } from "../model/document";
import {
  FOLDED_SIDE,
  type NoteFrame,
  applyAffine,
  foldedFrame,
  noteToPage,
  stickyGlueHeight,
} from "../model/sticky-notes";

/** How much darker the glued band at the top is. */
const GLUE_SHADE = 0.05;
/** The note's edge. */
const EDGE = "rgba(0, 0, 0, 0.12)";
/** Subtle divider below the glued band. */
const GLUE_LINE = "rgba(0, 0, 0, 0.08)";

/**
 * Paint the paper of a note `w` by `h` in its own space (origin top-left),
 * in `color`: the colour, a faintly darker glued band at the top (capped so
 * tall notes keep a crisp header), a hairline edge, and a subtle band divider.
 */
export function paintStickyPaper(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  color: string,
): void {
  if (!(w > 0) || !(h > 0)) return;
  const glueH = stickyGlueHeight(h);
  ctx.save();
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = `rgba(0, 0, 0, ${GLUE_SHADE})`;
  ctx.fillRect(0, 0, w, glueH);
  // Half a page px inside, so the line stays within the note's box.
  const line = Math.min(1, w / 4, h / 4);
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = line;
  ctx.strokeRect(line / 2, line / 2, w - line, h - line);
  if (glueH > 4 && h > glueH + 4) {
    ctx.strokeStyle = GLUE_LINE;
    ctx.beginPath();
    ctx.moveTo(line, glueH);
    ctx.lineTo(w - line, glueH);
    ctx.stroke();
  }
  ctx.restore();
}

/** How much of a folded note's icon its turned-down corner takes. */
const DOG_EAR = 0.3;

/**
 * Paint a folded note (page space): a compact title pill when the note has
 * typed text, or a small square of its paper otherwise, turned with it
 * (`foldedFrame`) and with its bottom-right corner turned down.
 */
export function paintFoldedNote(
  ctx: CanvasRenderingContext2D,
  note: NoteFrame,
  color: string,
  title = "",
  textColor = "#1f2430",
): void {
  const cleanTitle = title.trim();
  const frame = foldedFrame(note, cleanTitle);
  const { w, h } = frame;
  if (!(w > 0) || !(h > 0)) return;
  ctx.save();
  ctx.translate(frame.x + w / 2, frame.y + h / 2);
  const r = frame.rotation ?? 0;
  if (r !== 0) ctx.rotate(r);
  ctx.translate(-w / 2, -h / 2);
  const ear = Math.min(w, h) * DOG_EAR;
  // The paper, its bottom-right corner cut where it is turned down.
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h - ear);
  ctx.lineTo(w - ear, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  const line = Math.min(1, Math.min(w, h) / 20);
  ctx.lineWidth = line;
  ctx.strokeStyle = EDGE;
  ctx.stroke();
  // The turned-down corner, a shade darker.
  ctx.beginPath();
  ctx.moveTo(w, h - ear);
  ctx.lineTo(w - ear, h - ear);
  ctx.lineTo(w - ear, h);
  ctx.closePath();
  ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
  ctx.fill();
  ctx.stroke();
  if (cleanTitle.length > 0 && w > FOLDED_SIDE + 2) {
    // Left accent strip and single-line ellipsized title.
    ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
    ctx.fillRect(0, 0, Math.min(4, w * 0.04), h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(8, 0, Math.max(1, w - ear - 12), h);
    ctx.clip();
    ctx.fillStyle = textColor;
    ctx.font = "600 11.5px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(fitFoldedTitle(ctx, cleanTitle, Math.max(12, w - ear - 14)), 9, h / 2 + 0.5);
    ctx.restore();
  } else {
    // Three lines of "writing" on an ink-only folded square.
    ctx.strokeStyle = "rgba(0, 0, 0, 0.32)";
    ctx.lineWidth = Math.max(line, Math.min(w, h) / 18);
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const [y, end] of [
      [0.3, 0.74],
      [0.48, 0.74],
      [0.66, 0.5],
    ] as const) {
      ctx.moveTo(w * 0.22, h * y);
      ctx.lineTo(w * end, h * y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function fitFoldedTitle(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (typeof ctx.measureText !== "function") return text;
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) end--;
  return `${text.slice(0, end)}…`;
}

/** Add the note's outline (turned and mirrored as it is placed), in page space, to `ctx`'s path. */
export function traceNote(ctx: CanvasRenderingContext2D, frame: NoteFrame): void {
  const m = noteToPage(frame);
  const corners = [
    applyAffine(m, 0, 0),
    applyAffine(m, frame.w, 0),
    applyAffine(m, frame.w, frame.h),
    applyAffine(m, 0, frame.h),
  ];
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i].x, corners[i].y);
  ctx.closePath();
}

/**
 * Paint `inkOnNote` clipped to `note`, in page space: what is written on a
 * note never shows past its edge, as on paper.
 */
export function withinNote(
  ctx: CanvasRenderingContext2D,
  note: ImageElement,
  inkOnNote: () => void,
): void {
  ctx.save();
  ctx.beginPath();
  traceNote(ctx, note);
  ctx.clip();
  inkOnNote();
  ctx.restore();
}
