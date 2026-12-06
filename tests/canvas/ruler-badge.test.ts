/**
 * `src/canvas/ruler-badge.ts` — the angle badge in the ruler's middle:
 * what it reads, when its number turns, and its dial.
 */

import { describe, expect, it } from "vitest";
import {
  BADGE_RADIUS,
  BADGE_TICKS,
  badgeAngle,
  badgeDialPath,
  badgeUpsideDown,
} from "../../src/canvas/ruler-badge";

describe("badgeAngle", () => {
  it("reads 0 level, either way round", () => {
    expect(badgeAngle(0)).toBe(0);
    expect(badgeAngle(180)).toBe(0);
    expect(badgeAngle(-180)).toBe(0);
  });

  it("counts up from level to the right (the ruler's clockwise angle is negative)", () => {
    expect(badgeAngle(-30)).toBe(30);
    expect(badgeAngle(-56)).toBe(56);
    expect(badgeAngle(-90)).toBe(90);
    expect(badgeAngle(90)).toBe(90);
  });

  it("reads 0–179: a hair the other way is 178, never -2", () => {
    expect(badgeAngle(2)).toBe(178);
    expect(badgeAngle(30)).toBe(150);
    expect(badgeAngle(-178)).toBe(178);
    expect(badgeAngle(178)).toBe(2);
    for (let a = -180; a <= 180; a += 0.5) {
      const shown = badgeAngle(a);
      expect(Number.isInteger(shown)).toBe(true);
      expect(shown).toBeGreaterThanOrEqual(0);
      expect(shown).toBeLessThan(180);
    }
  });

  it("reads the same for a ruler turned round end for end", () => {
    for (const a of [-150, -45, 0, 12, 89, 135]) {
      expect(badgeAngle(a + 180)).toBe(badgeAngle(a));
    }
  });

  it("rounds to whole degrees", () => {
    expect(badgeAngle(-37.6)).toBe(38);
    expect(badgeAngle(-0.4)).toBe(0);
    expect(badgeAngle(0.4)).toBe(0);
  });
});

describe("badgeUpsideDown", () => {
  it("turns the number only past a quarter turn either way", () => {
    expect(badgeUpsideDown(0)).toBe(false);
    expect(badgeUpsideDown(90)).toBe(false);
    expect(badgeUpsideDown(-90)).toBe(false);
    expect(badgeUpsideDown(91)).toBe(true);
    expect(badgeUpsideDown(-120)).toBe(true);
    expect(badgeUpsideDown(180)).toBe(true);
  });
});

describe("badgeDialPath", () => {
  it("draws the rim and its marks about the centre", () => {
    const d = badgeDialPath(0, 7);
    expect(d.startsWith(`M${(-BADGE_RADIUS).toFixed(2)} 7.00a`)).toBe(true);
    // One move for the rim, one per mark.
    expect(d.match(/M/g)).toHaveLength(1 + BADGE_TICKS);
    const nums = (d.match(/-?\d+\.\d+/g) ?? []).map(Number);
    for (const n of nums) expect(Number.isFinite(n)).toBe(true);
  });
});
