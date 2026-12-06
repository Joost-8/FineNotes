/**
 * Turning the ruler with a mouse (FineNotes#423): a press near one of its
 * ends turns it about its middle as the pointer goes round, snapped as two
 * fingers' turn is; a press anywhere else on it slides it, as before. The
 * ends are the straight ruler's two ends, the set square's two narrow tips
 * and the protractor's base corners: where a hand would take hold of a real
 * one to swing it.
 *
 * Over an end the mouse wears {@link RULER_TURN_CURSOR}, the ↻ of the rotate
 * knob a selected picture hangs below itself, so the same symbol means turn
 * everywhere and the ruler grows no handle of its own.
 *
 * PURE: no DOM, no Obsidian.
 */

import {
  RULER_WIDTH,
  type RulerPose,
  type RulerPt,
  type RulerSpec,
  hitsRuler,
  normalizeAngle,
  rulerMiddle,
  snapAngle,
  squareCorners,
  toRuler,
} from "./ruler-geometry";

/** How far in from an end a press turns the ruler, screen px. */
export const RULER_TURN_ZONE_PX = 56;

const DEG = Math.PI / 180;

/**
 * Whether a mouse press at `p` (screen px) takes the ruler by an end, to
 * turn it. Only on the ruler itself: the pen's reach beside an edge is not.
 */
export function inTurnZone(spec: RulerSpec, pose: RulerPose, p: RulerPt): boolean {
  if (!hitsRuler(spec, pose, p, 0)) return false;
  const q = toRuler(pose, p);
  switch (spec.kind) {
    case "straight": {
      // A short ruler keeps a middle to slide by, at least as long as it is wide.
      const zone = Math.min(RULER_TURN_ZONE_PX, Math.max(0, (spec.length - RULER_WIDTH) / 2));
      return Math.abs(q.x) >= spec.length / 2 - zone;
    }
    case "square": {
      const [, foot, top] = squareCorners(spec.length);
      return [foot, top].some((c) => Math.hypot(q.x - c.x, q.y - c.y) <= RULER_TURN_ZONE_PX);
    }
    case "protractor": {
      const r = spec.length;
      return [-r, r].some((x) => Math.hypot(q.x - x, q.y) <= RULER_TURN_ZONE_PX);
    }
  }
}

/**
 * The ruler turned by a pointer that took it at `from` and is now at `to`
 * (screen px): about its middle, by the angle the pointer swept round the
 * middle, snapped from the angle it had at the press (`step` 0: no
 * snapping). The middle stays put. A pointer on the middle says no angle:
 * the ruler stays as it was.
 */
export function turnAboutMiddle(
  spec: RulerSpec,
  start: RulerPose,
  from: RulerPt,
  to: RulerPt,
  step: number,
): RulerPose {
  const mid = rulerMiddle(spec, start);
  if (
    Math.hypot(from.x - mid.x, from.y - mid.y) < 1 ||
    Math.hypot(to.x - mid.x, to.y - mid.y) < 1
  ) {
    return { ...start };
  }
  const swept = Math.atan2(to.y - mid.y, to.x - mid.x) - Math.atan2(from.y - mid.y, from.x - mid.x);
  const angle = snapAngle(start.angle + swept / DEG, step);
  const applied = normalizeAngle(angle - start.angle) * DEG;
  const cos = Math.cos(applied);
  const sin = Math.sin(applied);
  const ox = start.x - mid.x;
  const oy = start.y - mid.y;
  return { x: mid.x + ox * cos - oy * sin, y: mid.y + ox * sin + oy * cos, angle };
}

/**
 * Lucide's `refresh-cw` (the rotate knob's icon) as a cursor: dark lines on
 * a white rim, so it shows on white paper and on dark, its hotspot at its
 * middle. The arrow stands in where an SVG cursor is refused.
 */
const TURN_ICON =
  "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5" +
  "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5";
const TURN_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" ` +
  `stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="${TURN_ICON}" stroke="white" stroke-width="4.5"/>` +
  `<path d="${TURN_ICON}" stroke="#222" stroke-width="2"/></svg>`;

export const RULER_TURN_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(TURN_SVG)}") 12 12, alias`;
