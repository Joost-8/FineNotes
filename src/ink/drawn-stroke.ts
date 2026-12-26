/**
 * The stroke a pen lift stores: the colour, width and ink it was drawn with
 * on the wet layer, its recorded samples, and the Pencil's tilt where it
 * widened the brush. PURE.
 *
 * A snapped shape passes its own fields (`shape`): it is clean geometry
 * drawn at one width, so it keeps no nib or tilt, and only a straight line
 * keeps the flat tip.
 */

import type { Stroke } from "../model/document";
import { tiltShapes } from "./tilt";

/** What a stroke was drawn with (`InkSurface.currentStyle`). */
export interface DrawnStyle {
  color: string;
  size: number;
  tool: Stroke["tool"];
  nib?: number;
  tip?: Stroke["tip"];
  dash?: Stroke["dash"];
}

export function drawnStroke(
  id: string,
  style: DrawnStyle,
  pts: number[],
  recorded: { samples?: Stroke["samples"] | null; tilt?: number[] | null } = {},
  shape?: Partial<Stroke>,
): Stroke {
  const { color, size, tool, nib, tip, dash } = style;
  const { samples, tilt } = recorded;
  // Tilt does not widen a dashed line (`ink/freehand`).
  const tilted =
    !shape && !dash && tilt != null && tilt.length * 3 === pts.length && tiltShapes(tilt);
  return {
    id,
    color,
    size,
    tool,
    pts,
    ...(shape ?? {}),
    ...(samples ? { samples } : {}),
    ...(nib !== undefined && !shape ? { nib } : {}),
    // A straight line keeps the highlighter's tip: it is a highlight all the same (FineNotes#544).
    ...(tip !== undefined && (!shape || shape.shape === "line") ? { tip } : {}),
    // A shape the pen snapped is dashed as the pen is.
    ...(dash !== undefined ? { dash } : {}),
    ...(tilted ? { tilt } : {}),
  };
}
