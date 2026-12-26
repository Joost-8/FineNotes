/**
 * Dashed handwriting on a canvas (`ink/dash.ts`): a run is stroked with the
 * canvas's own line dash, started where the run before left off.
 *
 * The caller has set the colour, the width and the round caps.
 */

import { dashShows } from "../ink/dash";
import type { InkDash, InkRun } from "../ink/freehand";

type DashContext = Pick<
  CanvasRenderingContext2D,
  "beginPath" | "getTransform" | "lineTo" | "moveTo" | "setLineDash" | "lineDashOffset" | "stroke"
>;

/**
 * The pattern as it can be seen: a dash or dot covers at least a device pixel
 * of the line, or half the pattern where even that is less than one. Chrome
 * samples a line thinner than a pixel, and dotted ink in a thumbnail, or a
 * hairline on a 1x screen, went missing between the samples.
 */
function visiblePattern(ctx: DashContext, [on, off]: InkDash["pattern"]): [number, number] {
  const { a, b } = ctx.getTransform();
  const pixel = 1 / (Math.hypot(a, b) || 1);
  if (on >= pixel) return [on, off];
  const seen = Math.max(on, Math.min(pixel, (on + off) / 2));
  return [seen, on + off - seen];
}

function startDash(ctx: DashContext, dash: InkDash, along = 0): void {
  ctx.setLineDash(visiblePattern(ctx, dash.pattern));
  ctx.lineDashOffset = dash.offset + along;
}

function endDash(ctx: DashContext): void {
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}

/** Stroke a whole dashed run, `path` being its polyline. */
export function strokeDashed(ctx: DashContext, run: InkRun, path: Path2D): void {
  if (!run.dash) return;
  // A run of one point is a dot of ink (a tap, or the pen pressed harder
  // where it stood): there or not, it has no length to dash.
  if (run.pts.length < 4) {
    if (dashShows(run.dash)) ctx.stroke(path);
    return;
  }
  startDash(ctx, run.dash);
  ctx.stroke(path);
  endDash(ctx);
}

/**
 * Stroke some stretches of a dashed run (`stretchesWithin`), each from its
 * own place in the pattern, so a part painted again lands on the dashes that
 * are there.
 */
export function strokeDashedStretches(
  ctx: DashContext,
  run: InkRun,
  stretches: readonly number[],
): void {
  const { dash, pts } = run;
  if (!dash) return;
  let along = 0;
  let at = 0;
  for (let s = 0; s + 1 < stretches.length; s += 2) {
    const first = stretches[s];
    const last = stretches[s + 1];
    for (; at < first; at++) along += segment(pts, at);
    ctx.beginPath();
    ctx.moveTo(pts[2 * first], pts[2 * first + 1]);
    if (first === last) {
      if (!dashShows({ pattern: dash.pattern, offset: dash.offset + along })) continue;
      ctx.lineTo(pts[2 * first], pts[2 * first + 1]);
      ctx.stroke();
      continue;
    }
    for (let i = first + 1; i <= last; i++) ctx.lineTo(pts[2 * i], pts[2 * i + 1]);
    startDash(ctx, dash, along);
    ctx.stroke();
    endDash(ctx);
  }
}

/** How long the segment from point `i` to the next is. */
function segment(pts: readonly number[], i: number): number {
  return Math.hypot(pts[2 * i + 2] - pts[2 * i], pts[2 * i + 3] - pts[2 * i + 1]);
}
