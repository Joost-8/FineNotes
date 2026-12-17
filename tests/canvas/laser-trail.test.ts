/** `src/canvas/laser-trail.ts` — the laser pointer's neon trail and pen options (FineNotes#25). */

import { describe, expect, it } from "vitest";
import { REJOIN_MS, REJOIN_PX } from "../../src/input/pen-rejoin";
import { penOptions } from "../../src/ink/freehand";
import {
  CONTINUOUS_HEAD_MS,
  LASER_FADE_MS,
  LASER_HOLD_MS,
  LaserSession,
  LaserTrail,
  MAX_LASER_POINTS,
  continuousFade,
  fade,
  splitContinuousBuckets,
  syncLaserStream,
} from "../../src/canvas/laser-trail";

describe("fade", () => {
  it("is full when new, nothing once faded, and falls in between", () => {
    expect(fade(-5)).toBe(1);
    expect(fade(0)).toBe(1);
    expect(fade(LASER_FADE_MS)).toBe(0);
    expect(fade(LASER_FADE_MS * 2)).toBe(0);
    const half = fade(LASER_FADE_MS / 2);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);
    expect(fade(10)).toBeGreaterThan(fade(20));
  });
});

describe("LaserTrail", () => {
  it("keeps strokes 100% solid while writing, holds after lift, then fades out together", () => {
    const trail = new LaserTrail();
    trail.start({ x: 0, y: 0, t: 0 });
    trail.add({ x: 10, y: 0, t: 100 });
    trail.add({ x: 20, y: 0, t: 200 });

    const active = trail.activeStrokes(200);
    expect(active.alpha).toBe(1);
    expect(active.strokes).toHaveLength(1);
    expect(active.tip?.point).toMatchObject({ x: 20, y: 0 });

    trail.end(500);
    expect(trail.activeStrokes(500).tip).toBeNull();
    expect(trail.alpha(500 + LASER_HOLD_MS)).toBe(1);
    const mid = trail.alpha(500 + LASER_HOLD_MS + LASER_FADE_MS / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(trail.activeStrokes(500 + LASER_HOLD_MS + LASER_FADE_MS).strokes).toEqual([]);
  });

  it("keeps earlier visible strokes solid when starting a follow-up stroke", () => {
    const trail = new LaserTrail();
    trail.start({ x: 0, y: 0, t: 0 });
    trail.add({ x: 10, y: 0, t: 10 });
    trail.end(20);

    trail.start({ x: 100, y: 100, t: 30 + LASER_HOLD_MS + 100 });
    trail.add({ x: 110, y: 100, t: 40 + LASER_HOLD_MS + 100 });

    const frame = trail.activeStrokes(40 + LASER_HOLD_MS + 100);
    expect(frame.alpha).toBe(1);
    expect(frame.strokes).toHaveLength(2);
    expect(frame.strokes[0].points.map((p) => p.x)).toEqual([0, 10]);
    expect(frame.strokes[1].points.map((p) => p.x)).toEqual([100, 110]);
  });

  it("replaces active stroke points with StrokeBuilder flat/tilts and preserves PenOptions", () => {
    const calligraphy = penOptions(8, false, 40);
    const trail = new LaserTrail();
    trail.start({ x: 0, y: 0, t: 0, p: 0.5 }, calligraphy);
    trail.replaceCurrent(
      [
        { x: 0, y: 0, t: 10, p: 0.5 },
        { x: 12, y: 4, t: 20, p: 0.8 },
      ],
      [0, 0, 0.5, 12, 4, 0.8],
      [45, 50],
    );
    trail.end(20);
    trail.start({ x: 50, y: 50, t: 30 }, null);

    const frame = trail.activeStrokes(30);
    expect(frame.strokes).toHaveLength(2);
    expect(frame.strokes[0].pen).toEqual(calligraphy);
    expect(frame.strokes[0].flat).toEqual([0, 0, 0.5, 12, 4, 0.8]);
    expect(frame.strokes[0].tilts).toEqual([45, 50]);
    expect(frame.strokes[1].pen).toBeNull();
    expect(frame.tip?.pen).toBeNull();
  });

  it("prunes old points continuously behind the pen when sustain is false", () => {
    const trail = new LaserTrail();
    trail.start({ x: 0, y: 0, t: 0 });
    trail.add({ x: 10, y: 0, t: 100 });
    trail.add({ x: 20, y: 0, t: 200 });

    expect(trail.activeStrokes(200, false).strokes[0].points).toHaveLength(3);

    // After LASER_FADE_MS past the earlier points, only the live tail remains.
    trail.add({ x: 30, y: 0, t: 1000 });
    expect(trail.activeStrokes(1000, false).strokes[0].points.map((p) => p.x)).toEqual([20, 30]);
    trail.end(1000);
    expect(trail.activeStrokes(1000 + LASER_FADE_MS, false).strokes).toEqual([]);
  });

  it("takes no points while the pen is up, and clear resets everything", () => {
    const trail = new LaserTrail();
    trail.add({ x: 1, y: 1, t: 0 });
    trail.end(0);
    expect(trail.activeStrokes(0).strokes).toEqual([]);
    trail.start({ x: 0, y: 0, t: 0 });
    trail.clear();
    expect(trail.activeStrokes(0).strokes).toEqual([]);
  });

  it("never revives expired marks on delayed lift after continuous-fade pruning", () => {
    const trail = new LaserTrail();
    const times: number[] = [];
    const pen = penOptions(4, true);
    trail.start({ x: 0, y: 0, t: 100, p: 0.5 }, pen);

    // Draw 4 settled points at t = 100..130.
    const view = [0, 0, 0.5, 10, 0, 0.5, 20, 0, 0.5, 30, 0, 0.5];
    const tiltView = [40, 45, 50, 55];
    const drawn = syncLaserStream(view, tiltView, [], times, 100, false);
    trail.replaceCurrent(drawn.points, drawn.flat, drawn.tilts);
    expect(times).toEqual([100, 100, 100, 100]);

    // Pause with pen down until all 4 points have faded past LASER_FADE_MS (pruning the trail).
    const afterFade = 100 + LASER_FADE_MS + 500;
    trail.activeStrokes(afterFade, false);

    // Lift at afterFade: builder still holds all 4 settled points, but syncLaserStream must NOT revive them!
    const onLift = syncLaserStream(view, tiltView, [], times, afterFade, false);
    expect(onLift.points).toEqual([]);
    if (onLift.points.length > 0) trail.replaceCurrent(onLift.points, onLift.flat, onLift.tilts);
    trail.end(afterFade);
    expect(trail.activeStrokes(afterFade, false).strokes).toEqual([]);
  });

  it("caps retained points at MAX_LASER_POINTS and keeps version stable during stationary hold/fade", () => {
    const trail = new LaserTrail();
    trail.start({ x: 0, y: 0, t: 0 });
    for (let i = 1; i <= MAX_LASER_POINTS + 50; i++) {
      trail.add({ x: i * 2, y: 0, t: i });
    }
    const downFrame = trail.activeStrokes(MAX_LASER_POINTS + 50);
    expect(downFrame.strokes[0].points.length).toBeLessThanOrEqual(MAX_LASER_POINTS);

    trail.end(MAX_LASER_POINTS + 60);
    const holdFrame = trail.activeStrokes(MAX_LASER_POINTS + 100);
    const fadeFrame = trail.activeStrokes(MAX_LASER_POINTS + 60 + LASER_HOLD_MS + 100);
    expect(fadeFrame.version).toBe(holdFrame.version);
  });
});

describe("LaserSession", () => {
  it("never revives expired marks on delayed lift with centred-smoothing StrokeBuilder", () => {
    const session = new LaserSession();
    session.setPen({
      pen: penOptions(4, true),
      builderOpts: {
        minDistance: 2,
        pressureEnabled: true,
        fallbackPressure: 0.5,
        smoothing: "centred",
      },
    });
    session.down({ x: 0, y: 0, pressure: 0.5 }, 100, false);
    session.move(
      [
        { x: 10, y: 0, pressure: 0.5 },
        { x: 20, y: 0, pressure: 0.6 },
        { x: 30, y: 0, pressure: 0.7 },
        { x: 40, y: 0, pressure: 0.6 },
      ],
      130,
      false,
    );

    // Pause with pen down until all drawn points have faded out and pruned.
    const afterFade = 130 + LASER_FADE_MS + 500;
    session.trail.activeStrokes(afterFade, false);

    // A tiny move at the same position (rejected by StrokeBuilder) must NOT revive the expired tail.
    session.move([{ x: 40, y: 0, pressure: 0.6 }], afterFade, false);
    const afterTinyMove = session.trail.activeStrokes(afterFade, false);
    expect(afterTinyMove.strokes[0]?.points.length ?? 0).toBeLessThanOrEqual(1);
    expect(afterTinyMove.strokes[0]?.points.every((p) => p.t <= 130)).toBe(true);

    // Delayed lift flushes builder.settle(), which must NOT revive expired points.
    session.up(afterFade + 10, false);
    expect(session.trail.activeStrokes(afterFade + 10, false).strokes).toEqual([]);
  });

  it("rolls over the StrokeBuilder on very long strokes to bound memory and point count", () => {
    const session = new LaserSession();
    session.setPen({
      pen: penOptions(4, true),
      builderOpts: {
        minDistance: 1,
        pressureEnabled: true,
        fallbackPressure: 0.5,
      },
    });
    session.down({ x: 0, y: 0, pressure: 0.5 }, 0, true);
    const totalSamples = MAX_LASER_POINTS * 2 + 20;
    for (let i = 1; i <= totalSamples; i++) {
      session.move([{ x: i * 4, y: 0, pressure: 0.5 }], i, true);
    }
    const frame = session.trail.activeStrokes(totalSamples, true);
    const retained = frame.strokes.reduce((sum, s) => sum + s.points.length, 0);
    expect(retained).toBeLessThanOrEqual(MAX_LASER_POINTS);
    session.clear();
    expect(session.trail.activeStrokes(totalSamples + 1, true).strokes).toEqual([]);
  });

  it("rejoins brief contact flickers for the default laser in both sustain and continuous modes", () => {
    for (const sustain of [true, false]) {
      const session = new LaserSession();
      expect(session.down({ x: 0, y: 0, pressure: 0.2 }, 100, sustain, REJOIN_PX)).toBe(false);
      session.move(
        [
          { x: 10, y: 0, pressure: 0.2 },
          { x: 20, y: 0, pressure: 0.2 },
        ],
        120,
        sustain,
      );
      session.up(130, sustain, true);

      const rejoined = session.down({ x: 24, y: 2, pressure: 0.2 }, 130 + 20, sustain, REJOIN_PX);
      expect(rejoined).toBe(true);
      session.move([{ x: 35, y: 4, pressure: 0.2 }], 165, sustain);

      const frame = session.trail.activeStrokes(165, sustain);
      expect(frame.strokes).toHaveLength(1);
      expect(frame.strokes[0].points.map((p) => p.x)).toEqual([0, 10, 20, 24, 35]);
    }
  });

  it("rejoins a pen-inherited laser with centred smoothing and tilt into one continuous stroke", () => {
    const session = new LaserSession();
    session.setPen({
      pen: penOptions(4, true),
      builderOpts: {
        minDistance: 2,
        pressureEnabled: true,
        fallbackPressure: 0.5,
        smoothing: "centred",
        tilt: true,
      },
    });
    expect(session.down({ x: 0, y: 0, pressure: 0.3, altitude: 55 }, 100, false, REJOIN_PX)).toBe(
      false,
    );
    session.move(
      [
        { x: 10, y: 0, pressure: 0.4, altitude: 56 },
        { x: 20, y: 0, pressure: 0.5, altitude: 57 },
        { x: 30, y: 0, pressure: 0.5, altitude: 58 },
      ],
      130,
      false,
    );
    session.up(140, false, true);

    expect(
      session.down({ x: 34, y: 1, pressure: 0.5, altitude: 58 }, 140 + 18, false, REJOIN_PX),
    ).toBe(true);
    session.move(
      [
        { x: 45, y: 2, pressure: 0.6, altitude: 59 },
        { x: 55, y: 3, pressure: 0.6, altitude: 60 },
      ],
      175,
      false,
    );
    session.up(185, false, true);

    const frame = session.trail.activeStrokes(185, false);
    expect(frame.strokes).toHaveLength(1);
    const pts = frame.strokes[0].points;
    expect(pts.length).toBeGreaterThanOrEqual(6);
    expect(pts[0].t).toBe(100);
    expect(pts[pts.length - 1].t).toBe(175);
    expect(frame.strokes[0].tilts).toHaveLength(pts.length);
  });

  it("does not rejoin across long gaps, large jumps, cancels, mode/pen changes, clear, or expiry", () => {
    const startAndLift = (sustain = true): LaserSession => {
      const s = new LaserSession();
      s.down({ x: 0, y: 0, pressure: 0.2 }, 100, sustain, REJOIN_PX);
      s.move([{ x: 20, y: 0, pressure: 0.2 }], 110, sustain);
      s.up(120, sustain, true);
      return s;
    };

    // Delay past REJOIN_MS.
    const slow = startAndLift();
    expect(slow.down({ x: 21, y: 0, pressure: 0.2 }, 120 + REJOIN_MS + 1, true, REJOIN_PX)).toBe(
      false,
    );
    expect(slow.trail.activeStrokes(120 + REJOIN_MS + 1, true).strokes).toHaveLength(2);

    // Distance past maxRejoinDist.
    const far = startAndLift();
    expect(far.down({ x: 20 + REJOIN_PX + 1, y: 0, pressure: 0.2 }, 130, true, REJOIN_PX)).toBe(
      false,
    );
    expect(far.trail.activeStrokes(130, true).strokes).toHaveLength(2);

    // Cancel (`allowRejoin = false`).
    const cancelled = new LaserSession();
    cancelled.down({ x: 0, y: 0, pressure: 0.2 }, 100, true, REJOIN_PX);
    cancelled.move([{ x: 20, y: 0, pressure: 0.2 }], 110, true);
    cancelled.up(120, true, false);
    expect(cancelled.down({ x: 21, y: 0, pressure: 0.2 }, 130, true, REJOIN_PX)).toBe(false);
    expect(cancelled.trail.activeStrokes(130, true).strokes).toHaveLength(2);

    // Sustain mode changed between lift and next down.
    const switched = startAndLift(true);
    expect(switched.down({ x: 21, y: 0, pressure: 0.2 }, 130, false, REJOIN_PX)).toBe(false);
    expect(switched.trail.activeStrokes(130, false).strokes).toHaveLength(2);

    // Pen snapshot changed via setPen.
    const changedPen = startAndLift();
    changedPen.setPen({
      pen: penOptions(4, true),
      builderOpts: { minDistance: 2, pressureEnabled: true, fallbackPressure: 0.5 },
    });
    expect(changedPen.down({ x: 21, y: 0, pressure: 0.2 }, 130, true, REJOIN_PX)).toBe(false);
    expect(changedPen.trail.activeStrokes(130, true).strokes).toHaveLength(2);

    // clear() resets rejoin state.
    const cleared = startAndLift();
    cleared.clear();
    expect(cleared.down({ x: 21, y: 0, pressure: 0.2 }, 130, true, REJOIN_PX)).toBe(false);
    expect(cleared.trail.activeStrokes(130, true).strokes).toHaveLength(1);

    // Expired stroke in continuous-fade mode is not rejoined.
    const expired = new LaserSession();
    expired.down({ x: 0, y: 0, pressure: 0.2 }, 100, false, REJOIN_PX);
    expired.move([{ x: 20, y: 0, pressure: 0.2 }], 110, false);
    const liftAt = 110 + LASER_FADE_MS + 10;
    expired.up(liftAt, false, true);
    expect(expired.down({ x: 21, y: 0, pressure: 0.2 }, liftAt + 10, false, REJOIN_PX)).toBe(false);
  });
});

describe("splitContinuousBuckets", () => {
  it("keeps the entire 120 ms head at full 1.0 opacity instead of capping at the tip", () => {
    const now = 2000;
    const pts = Array.from({ length: 31 }, (_, i) => ({
      x: i * 5,
      y: 0,
      t: now - 600 + i * 20,
    }));
    const runs = splitContinuousBuckets(pts, now, 16);
    const full = runs.filter((r) => r.alpha === 1);
    expect(full.length).toBeGreaterThanOrEqual(1);
    const fullSpan = full[full.length - 1].pts.at(-1)!.x - full[0].pts[0].x;
    expect(fullSpan).toBeGreaterThanOrEqual(25);
  });

  it("splits a slow 2-point stroke smoothly with interpolated coordinates, pressure, and tilt", () => {
    const now = 2000;
    const pts = [
      { x: 0, y: 0, t: now - LASER_FADE_MS, p: 0.2, a: 30 },
      { x: 100, y: 0, t: now, p: 0.8, a: 60 },
    ];
    const runs = splitContinuousBuckets(pts, now, 16);
    expect(runs.length).toBe(17);
    for (let i = 0; i < runs.length; i++) {
      expect(runs[i].pts.length).toBe(2);
      if (i > 0) {
        expect(runs[i].pts[0].x).toBeCloseTo(runs[i - 1].pts[1].x, 6);
        expect(runs[i].alpha).toBeGreaterThan(runs[i - 1].alpha);
      }
      expect(runs[i].pts[0].p).toBeGreaterThanOrEqual(0.2);
      expect(runs[i].pts[1].a).toBeLessThanOrEqual(60);
    }
    expect(runs[runs.length - 1].alpha).toBe(1);
  });

  it("preserves the full remaining tail without snapping to a dot when max alpha is below 1/buckets", () => {
    const pts = [
      { x: 0, y: 0, t: 0 },
      { x: 100, y: 0, t: 200 },
    ];
    const now = 200 + LASER_FADE_MS - 60;
    const runs = splitContinuousBuckets(pts, now, 16);
    expect(runs).toHaveLength(1);
    expect(runs[0].alpha).toBeGreaterThan(0);
    expect(runs[0].alpha).toBeLessThan(1 / 16);
    // Clipped in time at `now - LASER_FADE_MS = 140`, so the live span starts at x = 70 (30 px), not x = 0.
    expect(runs[0].pts[0].x).toBeCloseTo(70, 5);
    expect(runs[0].pts[1].x).toBeCloseTo(100, 5);
  });

  it("coalesces dense 240 Hz strokes into at most buckets + 1 multi-point runs", () => {
    const now = 2000;
    const pts = Array.from({ length: 150 }, (_, i) => ({
      x: i * 2,
      y: Math.sin(i * 0.1) * 20,
      t: now - 600 + (i / 149) * 600,
    }));
    const runs = splitContinuousBuckets(pts, now, 16);
    expect(runs.length).toBeLessThanOrEqual(17);
    expect(runs.some((r) => r.pts.length > 5)).toBe(true);
    // Top fading bucket (below 1.0) does not stall at 1.0.
    const fading = runs.filter((r) => r.pts[0].t < now - CONTINUOUS_HEAD_MS);
    expect(fading.every((r) => r.alpha < 1)).toBe(true);
  });

  it("clips expired lead-in segments in time t instead of painting dead overhang", () => {
    const pts = [
      { x: 0, y: 0, t: 0 },
      { x: 100, y: 0, t: 500 },
    ];
    const now = 950; // tZero = 300 -> x = 60
    const runs = splitContinuousBuckets(pts, now, 16);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs[0].pts[0].x).toBeCloseTo(60, 5);
    expect(runs[runs.length - 1].pts.at(-1)!.x).toBeCloseTo(100, 5);
  });

  it("holds full brightness for CONTINUOUS_HEAD_MS before easing smoothly to zero", () => {
    expect(continuousFade(0)).toBe(1);
    expect(continuousFade(CONTINUOUS_HEAD_MS)).toBe(1);
    expect(continuousFade(300)).toBeGreaterThan(0.5);
    expect(continuousFade(LASER_FADE_MS)).toBe(0);
  });

  it("returns empty for expired or single-point strokes", () => {
    expect(splitContinuousBuckets([{ x: 0, y: 0, t: 100 }], 100, 16)).toEqual([]);
    const expired = [
      { x: 0, y: 0, t: 0 },
      { x: 10, y: 0, t: 10 },
    ];
    expect(splitContinuousBuckets(expired, 5000, 16)).toEqual([]);
  });
});
