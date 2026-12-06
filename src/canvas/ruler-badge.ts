/**
 * The ruler's angle badge (FineNotes#423, from Joost's recording of another
 * iPad app's ruler): a small faint dial in the ruler's middle, with a whole
 * number of degrees inside it and no degree sign. It reads 0–179 counted
 * the way a protractor counts, up from level to the right, so a ruler
 * rising to the right reads 30 and one leaning a hair the other way reads
 * 178, not -2 or 2. It turns with the ruler, and its number is turned a
 * half turn whenever the ruler lies upside down, so it always reads upright.
 *
 * PURE: no DOM, no Obsidian.
 */

import { normalizeAngle } from "./ruler-geometry";

/** The dial's radius, screen px: small beside the scale's numbers. */
export const BADGE_RADIUS = 12;
/** The dial's marks, round its rim. */
export const BADGE_TICKS = 12;
/** How far in from the rim the marks reach, screen px. */
export const BADGE_TICK_LENGTH = 2.5;

/**
 * What the badge reads for a ruler turned `angle` degrees (clockwise on
 * screen, as `RulerPose.angle`): 0–179, counter-clockwise from level, the
 * direction of its base (the straight ruler's edges, the set square's
 * bottom leg, the protractor's diameter) whichever way round it lies.
 */
export function badgeAngle(angle: number): number {
  const up = Math.round(-normalizeAngle(angle));
  return ((up % 180) + 180) % 180;
}

/** Whether the ruler lies upside down, so the badge's number is turned to read upright. */
export function badgeUpsideDown(angle: number): boolean {
  return Math.abs(normalizeAngle(angle)) > 90;
}

/** The dial as one path about (`cx`, `cy`): its rim and its marks. */
export function badgeDialPath(cx: number, cy: number): string {
  const r = BADGE_RADIUS;
  const inner = r - BADGE_TICK_LENGTH;
  const f = (n: number): string => n.toFixed(2);
  let d = `M${f(cx - r)} ${f(cy)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  for (let i = 0; i < BADGE_TICKS; i++) {
    const a = (i / BADGE_TICKS) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    d += `M${f(cx + r * cos)} ${f(cy + r * sin)}L${f(cx + inner * cos)} ${f(cy + inner * sin)}`;
  }
  return d;
}
