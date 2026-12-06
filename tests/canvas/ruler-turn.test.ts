/**
 * `src/canvas/ruler-turn.ts` — the mouse turning the ruler by an end
 * (FineNotes#423): which presses take an end, and how the drag turns it.
 */

import { describe, expect, it } from "vitest";
import {
  RULER_WIDTH,
  type RulerPose,
  type RulerPt,
  rulerMiddle,
  rulerSettingsOf,
  rulerSpecFor,
  squareCorners,
  toScreen,
} from "../../src/canvas/ruler-geometry";
import { badgeAngle } from "../../src/canvas/ruler-badge";
import {
  RULER_TURN_CURSOR,
  RULER_TURN_ZONE_PX,
  inTurnZone,
  turnAboutMiddle,
} from "../../src/canvas/ruler-turn";

const straight = rulerSpecFor("straight", 800); // 640 long
const square = rulerSpecFor("square", 800);
const protractor = rulerSpecFor("protractor", 800);
const level: RulerPose = { x: 400, y: 300, angle: 0 };

const near = (a: RulerPt, b: RulerPt, eps = 1e-9): void => {
  expect(Math.abs(a.x - b.x)).toBeLessThan(eps);
  expect(Math.abs(a.y - b.y)).toBeLessThan(eps);
};

describe("inTurnZone", () => {
  it("takes the straight ruler's two ends, not its middle", () => {
    const half = straight.length / 2;
    expect(inTurnZone(straight, level, { x: 400 + half - 5, y: 300 })).toBe(true);
    expect(inTurnZone(straight, level, { x: 400 - half + 5, y: 300 + 30 })).toBe(true);
    expect(inTurnZone(straight, level, { x: 400 + half - RULER_TURN_ZONE_PX + 1, y: 300 })).toBe(
      true,
    );
    expect(inTurnZone(straight, level, { x: 400 + half - RULER_TURN_ZONE_PX - 1, y: 300 })).toBe(
      false,
    );
    expect(inTurnZone(straight, level, { x: 400, y: 300 })).toBe(false);
  });

  it("is never off the ruler, the pen's reach beside an end included", () => {
    const half = straight.length / 2;
    expect(inTurnZone(straight, level, { x: 400 + half + 3, y: 300 })).toBe(false);
    expect(inTurnZone(straight, level, { x: 400 + half - 5, y: 300 + RULER_WIDTH / 2 + 3 })).toBe(
      false,
    );
  });

  it("follows the ruler as it turns", () => {
    const turned: RulerPose = { ...level, angle: 90 };
    const end = toScreen(turned, { x: straight.length / 2 - 10, y: 0 });
    expect(inTurnZone(straight, turned, end)).toBe(true);
    expect(inTurnZone(straight, turned, { x: 400 + straight.length / 2 - 10, y: 300 })).toBe(false);
  });

  it("keeps a middle to slide the shortest ruler by", () => {
    const short = { kind: "straight" as const, length: 100 };
    expect(inTurnZone(short, level, { x: 400, y: 300 })).toBe(false);
    expect(inTurnZone(short, level, { x: 400 + 48, y: 300 })).toBe(true);
  });

  it("takes the set square by its narrow tips, not its right angle", () => {
    const [right, foot, top] = squareCorners(square.length);
    const inward = (c: RulerPt, by: number): RulerPt => ({
      x: c.x + (-c.x / Math.hypot(c.x, c.y)) * by,
      y: c.y + (-c.y / Math.hypot(c.x, c.y)) * by,
    });
    expect(inTurnZone(square, level, toScreen(level, inward(foot, 20)))).toBe(true);
    expect(inTurnZone(square, level, toScreen(level, inward(top, 20)))).toBe(true);
    expect(inTurnZone(square, level, toScreen(level, inward(right, 20)))).toBe(false);
    expect(inTurnZone(square, level, toScreen(level, { x: 0, y: 0 }))).toBe(false);
  });

  it("takes the protractor by its base's corners, not its middle", () => {
    const r = protractor.length;
    expect(inTurnZone(protractor, level, toScreen(level, { x: r - 20, y: -5 }))).toBe(true);
    expect(inTurnZone(protractor, level, toScreen(level, { x: -r + 20, y: -5 }))).toBe(true);
    expect(inTurnZone(protractor, level, toScreen(level, { x: 0, y: -r / 2 }))).toBe(false);
    expect(inTurnZone(protractor, level, toScreen(level, { x: 0, y: -r + 10 }))).toBe(false);
  });
});

describe("turnAboutMiddle", () => {
  const end = { x: 400 + straight.length / 2 - 10, y: 300 };

  it("turns by the angle the pointer swept round the middle, the middle kept", () => {
    // A quarter of the way round, clockwise on screen: down from the right end.
    const to = { x: 400, y: 300 + 310 };
    const turned = turnAboutMiddle(straight, level, end, to, 0);
    expect(turned.angle).toBeCloseTo(90, 9);
    near(rulerMiddle(straight, turned), rulerMiddle(straight, level));
  });

  it("is snapped as two fingers' turn is", () => {
    const rad = (15.6 * Math.PI) / 180;
    const to = { x: 400 + 300 * Math.cos(rad), y: 300 + 300 * Math.sin(rad) };
    expect(turnAboutMiddle(straight, level, end, to, 15).angle).toBe(15);
    expect(turnAboutMiddle(straight, level, end, to, 0).angle).toBeCloseTo(15.6, 9);
  });

  it("reads every degree of a slow sweep at the default snapping (FineNotes#423)", () => {
    // Joost's report: with the old pull a slow turn read 70, 75, 90 and 160, 165, 180.
    const { snap } = rulerSettingsOf(undefined);
    const mid = rulerMiddle(straight, level);
    const at = (deg: number): RulerPt => ({
      x: mid.x + 300 * Math.cos((-deg * Math.PI) / 180),
      y: mid.y + 300 * Math.sin((-deg * Math.PI) / 180),
    });
    // A quarter of a degree at a time: the dial never skips a number, and
    // shows every whole degree, those beside a step and upright included.
    const read: number[] = [];
    for (let deg = 60; deg <= 179.5; deg += 0.25) {
      read.push(badgeAngle(turnAboutMiddle(straight, level, at(0), at(deg), snap).angle));
    }
    for (let i = 1; i < read.length; i++) {
      // 179 to 0 is one degree on: past level the dial counts on from 0.
      expect((read[i]! - read[i - 1]! + 180) % 180).toBeLessThanOrEqual(1);
    }
    for (let deg = 60; deg <= 179; deg++) expect(read).toContain(deg);
    // It rests a moment on each step: 75 holds while the turn sweeps 1.5° to 2°.
    expect(read.filter((d) => d === 75).length).toBeGreaterThan(
      read.filter((d) => d === 77).length,
    );
  });

  it("at 45° steps (Joost's setting) turns freely up to a degree from level", () => {
    // The old pull took anything past 170 to level ("snaps from 170 to 180 instantly").
    const mid = rulerMiddle(straight, level);
    const at = (deg: number): RulerPt => ({
      x: mid.x + 300 * Math.cos((-deg * Math.PI) / 180),
      y: mid.y + 300 * Math.sin((-deg * Math.PI) / 180),
    });
    const dial = (deg: number): number =>
      badgeAngle(turnAboutMiddle(straight, level, at(0), at(deg), 45).angle);
    for (const deg of [130, 140, 150, 160, 170, 175, 177, 178]) expect(dial(deg)).toBe(deg);
    expect(dial(179.2)).toBe(0);
    expect(dial(135.8)).toBe(135);
    expect(dial(133.9)).toBe(134);
  });

  it("measures from where the pointer took it, so a press does not jump the ruler", () => {
    const off = { x: end.x, y: end.y + 20 };
    const same = turnAboutMiddle(straight, level, off, off, 0);
    expect(same.angle).toBeCloseTo(0, 12);
    near(same, level);
  });

  it("turns a set square and a protractor about their own middles", () => {
    for (const spec of [square, protractor]) {
      const mid = rulerMiddle(spec, level);
      const from = { x: mid.x + 100, y: mid.y };
      const to = { x: mid.x, y: mid.y - 100 };
      const turned = turnAboutMiddle(spec, level, from, to, 0);
      expect(turned.angle).toBeCloseTo(-90, 9);
      near(rulerMiddle(spec, turned), mid);
    }
  });

  it("stays put for a pointer on the middle", () => {
    const mid = rulerMiddle(straight, level);
    expect(turnAboutMiddle(straight, level, end, mid, 0)).toEqual(level);
    expect(turnAboutMiddle(straight, level, mid, end, 0)).toEqual(level);
  });

  it("goes the short way across 180°", () => {
    const start: RulerPose = { ...level, angle: 170 };
    const mid = rulerMiddle(straight, start);
    const at = (deg: number): RulerPt => ({
      x: mid.x + 200 * Math.cos((deg * Math.PI) / 180),
      y: mid.y + 200 * Math.sin((deg * Math.PI) / 180),
    });
    expect(turnAboutMiddle(straight, start, at(170), at(-170), 0).angle).toBeCloseTo(-170, 9);
  });
});

describe("RULER_TURN_CURSOR", () => {
  it("is an SVG cursor centred on its hotspot, with a fallback", () => {
    expect(RULER_TURN_CURSOR).toMatch(/^url\("data:image\/svg\+xml,[^"]+"\) 12 12, alias$/);
    expect(decodeURIComponent(RULER_TURN_CURSOR)).toContain('stroke="white"');
  });
});
