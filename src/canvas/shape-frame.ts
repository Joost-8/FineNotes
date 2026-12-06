/**
 * The frame of a lone shape that has been turned: the dashed box, its
 * corner handles, side dots and rotate knob lie along the shape's own sides
 * instead of the page's, so a crooked box can be seen to be crooked, turned
 * back to level by its knob and sized along its sides (discussion #382, as
 * Goodnotes frames a turned shape). Pure: no DOM, no canvas.
 *
 * Shapes store no angle: a snapped shape is points. The frame takes the
 * angle the rotate knob already turns from ({@link shapeAngleOf}: a shape's
 * longest straight side, a curve's long axis; a diamond's diagonals), folded to within 45° of
 * level, since a box turned 90° is level again. A star, triangle or polygon,
 * whose longest side says little, is framed turned only when
 * that is clearly tighter than upright. A shape that is level, round,
 * or as well framed upright (a level star, whose longest side is any of its
 * points) keeps the upright frame, which is `null` here.
 *
 * Frame space is page space turned back by `angle` about `centre`: there
 * the frame is the plain `bounds` box, so the handles' hit tests and the
 * corner resize run on it unchanged, with points carried in by
 * {@link toFrame} and back out by {@link fromFrame}.
 */

import type { Bounds, ShapeKind } from "../model/document";
import type { Pt } from "./lasso";
import { shapeAngleOf } from "./turn-snap";

export interface ShapeFrame {
  /** The middle of the frame, page px: what the knob turns it about. */
  centre: Pt;
  /** How far the frame is turned, radians clockwise on screen, within (−45°, 45°]. */
  angle: number;
  /** The frame in frame space: a box round `centre`, page px. */
  bounds: Bounds;
}

/** A turn smaller than this is drawn level: the frame would only look smudged. */
const MIN_TILT = (0.5 * Math.PI) / 180;
/**
 * Kinds whose angle is their own: a box's sides, an ellipse's or a heart's
 * axis, a diamond's diagonals. Any other kind's "angle" is its longest side,
 * which for a level star or triangle may be any of its sides, so it is
 * framed turned only when that is tighter than upright.
 */
const OWN_ANGLE: ReadonlySet<ShapeKind> = new Set([
  "rect",
  "roundrect",
  "ellipse",
  "heart",
  "diamond",
]);
/**
 * Those other kinds' turned frame must cover less than this share of the
 * upright one's area. Ties go upright: a level triangle framed along any of
 * its sides covers exactly the upright frame's area.
 */
const TIGHTER = 0.97;

/** `angle` folded into (−45°, 45°]: a frame turned a quarter turn is the same frame. */
function quarterFold(angle: number): number {
  const q = Math.PI / 2;
  return angle - q * Math.round(angle / q - 1e-9);
}

/**
 * The turned frame of a shape (flat `[x, y, p, …]` points), or `null` when
 * it is framed upright: level, round, without a direction, or no tighter
 * turned than upright.
 */
export function shapeFrameOf(kind: ShapeKind, pts: readonly number[]): ShapeFrame | null {
  const along = ownAngle(kind, pts);
  if (along === null) return null;
  const angle = quarterFold(along);
  if (!(Math.abs(angle) >= MIN_TILT)) return null;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  let minU = Infinity;
  let minV = Infinity;
  let maxU = -Infinity;
  let maxV = -Infinity;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < pts.length; i += 3) {
    const x = pts[i];
    const y = pts[i + 1];
    const u = x * c + y * s;
    const v = -x * s + y * c;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const w = maxU - minU;
  const h = maxV - minV;
  const upright = (maxX - minX) * (maxY - minY);
  if (!OWN_ANGLE.has(kind) && !(w * h < TIGHTER * upright)) return null;
  const mu = (minU + maxU) / 2;
  const mv = (minV + maxV) / 2;
  const centre = { x: mu * c - mv * s, y: mu * s + mv * c };
  return {
    centre,
    angle,
    bounds: {
      minX: centre.x - w / 2,
      minY: centre.y - h / 2,
      maxX: centre.x + w / 2,
      maxY: centre.y + h / 2,
    },
  };
}

/**
 * The angle the rotate knob's readout and page steps start from: the one the
 * frame lies along, so a shape the frame shows level reads 0° and turns back
 * onto level (a rounded box or a diamond read by its spread would not). A
 * kind with no angle of its own (a star, a triangle) as the knob reads it.
 */
export function shapeAngle(kind: ShapeKind, pts: readonly number[]): number | null {
  if (!OWN_ANGLE.has(kind)) return shapeAngleOf(pts);
  const along = ownAngle(kind, pts);
  return along === null ? null : quarterFold(along);
}

/**
 * The angle a shape's frame lies along, before folding. A diamond is level
 * when its diagonals are, not its sides. A box's longest side, read
 * directly: a rounded box's points crowd into its corners, which tilts the
 * axis of their spread (a level one read −1.2°). Anything else as the
 * rotate knob reads it.
 */
function ownAngle(kind: ShapeKind, pts: readonly number[]): number | null {
  if (kind === "diamond" && pts.length >= 15) return Math.atan2(pts[7] - pts[1], pts[6] - pts[0]);
  if (kind !== "rect" && kind !== "roundrect") return shapeAngleOf(pts);
  let best = 0;
  let along: number | null = null;
  for (let i = 3; i + 1 < pts.length; i += 3) {
    const dx = pts[i] - pts[i - 3];
    const dy = pts[i + 1] - pts[i - 2];
    const len = dx * dx + dy * dy;
    if (len > best) {
      best = len;
      along = Math.atan2(dy, dx);
    }
  }
  return along;
}

/** Page point `p` in `frame`'s space: turned back by its angle about its middle. */
export function toFrame(frame: ShapeFrame, p: Pt): Pt {
  return turnAbout(frame.centre, -frame.angle, p);
}

/** Point `p` of `frame`'s space on the page: turned by its angle about its middle. */
export function fromFrame(frame: ShapeFrame, p: Pt): Pt {
  return turnAbout(frame.centre, frame.angle, p);
}

function turnAbout(centre: Pt, angle: number, p: Pt): Pt {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const x = p.x - centre.x;
  const y = p.y - centre.y;
  return { x: centre.x + x * c - y * s, y: centre.y + x * s + y * c };
}
