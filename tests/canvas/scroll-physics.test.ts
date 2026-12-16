import { describe, expect, it } from "vitest";
import {
  AXIS_LOCK_DISTANCE,
  DECELERATION_RATE,
  FLING_BOOST_MS,
  GLIDE_MS,
  KineticScroller,
  MAX_FLING_SPEED,
  MAX_STEP_MS,
  VelocityTracker,
  ZOOM_STRETCH,
  easeOutCubic,
  flingDistance,
  rubberBand,
  rubberBandInverse,
  softZoom,
} from "../../src/canvas/scroll-physics";

/** A one-page notebook on an iPad-sized viewport: taller than the view, narrower. */
function tallNarrow(): KineticScroller {
  const s = new KineticScroller();
  s.setExtent({ contentWidth: 900, contentHeight: 3000, viewportWidth: 1180, viewportHeight: 820 });
  return s;
}

/** Zoomed in: wider and taller than the viewport, so both axes scroll. */
function wideTall(): KineticScroller {
  const s = new KineticScroller();
  s.setExtent({
    contentWidth: 2400,
    contentHeight: 4000,
    viewportWidth: 1180,
    viewportHeight: 820,
  });
  return s;
}

/** Run frames at 60 Hz until the scroller rests. Returns the frame count. */
function settle(s: KineticScroller, from: number, maxFrames = 2000): number {
  let t = from;
  let frames = 0;
  while (s.step((t += 16.667)) && frames < maxFrames) frames++;
  return frames;
}

describe("rubberBand", () => {
  it("shows less of each extra pixel and never exceeds the dimension", () => {
    const d = 800;
    const a = rubberBand(100, d);
    const b = rubberBand(200, d);
    const c = rubberBand(100000, d);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(100);
    expect(b - a).toBeLessThan(a);
    expect(c).toBeLessThan(d);
  });

  it("is odd and zero at zero", () => {
    expect(rubberBand(0, 800)).toBe(0);
    expect(rubberBand(-150, 800)).toBeCloseTo(-rubberBand(150, 800), 10);
  });

  it("inverts", () => {
    for (const x of [1, 40, 300, 2500]) {
      expect(rubberBandInverse(rubberBand(x, 820), 820)).toBeCloseTo(x, 6);
    }
    expect(rubberBandInverse(0, 820)).toBe(0);
  });
});

describe("flingDistance", () => {
  it("matches the integral of the deceleration curve", () => {
    const v = 3; // px/ms
    let p = 0;
    let vel = v;
    for (let i = 0; i < 20000; i++) {
      p += vel;
      vel *= DECELERATION_RATE;
    }
    expect(flingDistance(v)).toBeCloseTo(p, -1);
  });
});

describe("softZoom", () => {
  it("passes values inside the limits through", () => {
    expect(softZoom(2, 1, 8)).toBe(2);
    expect(softZoom(1, 1, 8)).toBe(1);
  });

  it("compresses a pinch past either limit and stays within the stretch", () => {
    expect(softZoom(0.5, 1, 8)).toBeGreaterThan(0.5);
    expect(softZoom(0.5, 1, 8)).toBeLessThan(1);
    expect(softZoom(0.001, 1, 8)).toBeGreaterThan(Math.exp(-ZOOM_STRETCH));
    expect(softZoom(16, 1, 8)).toBeGreaterThan(8);
    expect(softZoom(1e6, 1, 8)).toBeLessThan(8 * Math.exp(ZOOM_STRETCH));
  });

  it("is monotonic", () => {
    let prev = 0;
    for (let z = 0.1; z < 20; z *= 1.05) {
      const s = softZoom(z, 1, 8);
      expect(s).toBeGreaterThan(prev);
      prev = s;
    }
  });

  it("falls back to the minimum for nonsense", () => {
    expect(softZoom(Number.NaN, 1, 8)).toBe(1);
    expect(softZoom(-2, 1, 8)).toBe(1);
  });
});

describe("easeOutCubic", () => {
  it("runs 0 to 1 and clamps", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(2)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });
});

describe("VelocityTracker", () => {
  it("measures speed over the recent window only", () => {
    const v = new VelocityTracker();
    v.add(0, 0, 0);
    v.add(500, 0, 0); // an old, slow stretch that must not count
    v.add(550, 0, 100);
    v.add(600, 0, 200);
    expect(v.velocity(600).y).toBeCloseTo(2, 6);
  });

  it("releases with nothing after a pause", () => {
    const v = new VelocityTracker();
    v.add(0, 0, 0);
    v.add(50, 0, 200);
    expect(v.velocity(50).y).toBeCloseTo(4, 6);
    expect(v.velocity(200).y).toBe(0);
  });

  it("needs two samples", () => {
    const v = new VelocityTracker();
    expect(v.velocity(0)).toEqual({ x: 0, y: 0 });
    v.add(0, 1, 1);
    expect(v.velocity(0)).toEqual({ x: 0, y: 0 });
  });
});

describe("KineticScroller: dragging", () => {
  it("moves the content against the finger", () => {
    const s = wideTall();
    s.dragStart(500, 500, 0);
    s.dragMove(500, 400, 16);
    expect(s.position).toEqual({ x: 0, y: 100 });
  });

  it("never scrolls sideways when the content fits the width", () => {
    const s = tallNarrow();
    s.dragStart(500, 500, 0);
    s.dragMove(200, 500, 16);
    expect(s.position.x).toBe(0);
    s.dragEnd(20);
    settle(s, 20);
    expect(s.position.x).toBe(0);
  });

  it("stretches past the top by less than the finger moved, then springs back", () => {
    const s = tallNarrow();
    s.dragStart(500, 200, 0);
    s.dragMove(500, 500, 16);
    expect(s.position.y).toBeLessThan(0);
    expect(s.position.y).toBeGreaterThan(-300);
    expect(s.isOverscrolled).toBe(true);
    s.dragEnd(32);
    expect(s.isAnimating).toBe(true);
    const frames = settle(s, 32);
    expect(s.position.y).toBe(0);
    expect(frames).toBeLessThan(60);
    expect(s.isAnimating).toBe(false);
  });

  it("does not fling on an axis it was released stretched on", () => {
    const s = tallNarrow();
    s.dragStart(500, 200, 0);
    // A fast drag straight into the top edge.
    for (let i = 1; i <= 5; i++) s.dragMove(500, 200 + i * 60, i * 16);
    s.dragEnd(80);
    settle(s, 80);
    expect(s.position.y).toBe(0);
  });

  it("resumes a stretched drag without a jump", () => {
    const s = tallNarrow();
    s.dragStart(500, 200, 0);
    s.dragMove(500, 500, 16);
    const stretched = s.position.y;
    s.dragEnd(16);
    s.dragStart(500, 500, 20);
    s.dragMove(500, 501, 36);
    expect(Math.abs(s.position.y - stretched)).toBeLessThan(2);
  });

  it("locks to the vertical axis when the drag starts nearly vertical", () => {
    const s = wideTall();
    s.setPosition(300, 300);
    s.dragStart(500, 500, 0);
    s.dragMove(502, 500 - AXIS_LOCK_DISTANCE - 2, 16);
    expect(s.axisLock).toBe("y");
    s.dragMove(600, 400, 32);
    expect(s.position.x).toBe(300);
    expect(s.position.y).toBe(400);
  });

  it("locks to the horizontal axis when the drag starts nearly horizontal", () => {
    const s = wideTall();
    s.setPosition(300, 300);
    s.dragStart(500, 500, 0);
    s.dragMove(500 - AXIS_LOCK_DISTANCE - 2, 501, 16);
    expect(s.axisLock).toBe("x");
    s.dragMove(400, 600, 32);
    expect(s.position).toEqual({ x: 400, y: 300 });
  });

  it("leaves a diagonal drag free on both axes", () => {
    const s = wideTall();
    s.setPosition(300, 300);
    s.dragStart(500, 500, 0);
    s.dragMove(480, 480, 16);
    expect(s.axisLock).toBe("free");
    expect(s.position).toEqual({ x: 320, y: 320 });
  });

  it("a tap leaves everything where it was", () => {
    const s = tallNarrow();
    s.setPosition(0, 400);
    s.dragStart(500, 500, 0);
    s.dragEnd(80);
    expect(s.isAnimating).toBe(false);
    expect(s.position.y).toBe(400);
  });
});

describe("KineticScroller: flinging", () => {
  it("coasts after a flick, further for a harder one, and rests in bounds", () => {
    const soft = new KineticScroller();
    soft.setExtent({
      contentWidth: 900,
      contentHeight: 30000,
      viewportWidth: 1180,
      viewportHeight: 820,
    });
    const hard = new KineticScroller();
    hard.setExtent({
      contentWidth: 900,
      contentHeight: 30000,
      viewportWidth: 1180,
      viewportHeight: 820,
    });

    soft.dragStart(500, 600, 0);
    for (let i = 1; i <= 5; i++) soft.dragMove(500, 600 - i * 20, i * 16);
    soft.dragEnd(80);
    const softDragged = soft.position.y;
    settle(soft, 80);

    hard.dragStart(500, 600, 0);
    for (let i = 1; i <= 5; i++) hard.dragMove(500, 600 - i * 60, i * 16);
    hard.dragEnd(80);
    const hardDragged = hard.position.y;
    settle(hard, 80);

    expect(soft.position.y).toBeGreaterThan(softDragged);
    expect(hard.position.y - hardDragged).toBeGreaterThan(2 * (soft.position.y - softDragged));
    // 3.75 px/ms should coast roughly its fling distance.
    expect(hard.position.y - hardDragged).toBeCloseTo(flingDistance(3.75), -2);
    expect(hard.isAnimating).toBe(false);
  });

  it("overshoots a hard edge a little and settles exactly on it", () => {
    const s = tallNarrow();
    s.setPosition(0, 2000);
    s.dragStart(500, 600, 0);
    for (let i = 1; i <= 5; i++) s.dragMove(500, 600 - i * 80, i * 16);
    s.dragEnd(80);
    const max = 3000 - 820;
    let peak = 0;
    let t = 80;
    while (s.step((t += 16.667))) peak = Math.max(peak, s.position.y);
    expect(peak).toBeGreaterThan(max);
    expect(peak - max).toBeLessThan(200);
    expect(s.position.y).toBe(max);
  });

  it("stops when the content is caught mid-fling", () => {
    const s = tallNarrow();
    s.dragStart(500, 600, 0);
    for (let i = 1; i <= 5; i++) s.dragMove(500, 600 - i * 60, i * 16);
    s.dragEnd(80);
    s.step(100);
    const caught = s.position.y;
    s.dragStart(500, 500, 110);
    expect(s.isAnimating).toBe(false);
    s.step(130);
    expect(s.position.y).toBe(caught);
  });

  describe("flicking again while it coasts (FineNotes#110)", () => {
    /** A long notebook, so no flick reaches the end. */
    function longDoc(): KineticScroller {
      const s = new KineticScroller();
      s.setExtent({
        contentWidth: 900,
        contentHeight: 200_000,
        viewportWidth: 1180,
        viewportHeight: 820,
      });
      return s;
    }

    /** A quick upward flick starting at `t`: the finger leaves at 3.75 px/ms. */
    function flick(s: KineticScroller, t: number, direction = 1): void {
      s.dragStart(500, 600, t);
      for (let i = 1; i <= 5; i++) s.dragMove(500, 600 - direction * i * 60, t + i * 16);
      s.dragEnd(t + 80);
    }

    function coast(s: KineticScroller, from: number, to: number): void {
      for (let t = from; t <= to; t += 16) s.step(t);
    }

    it("adds the fling's speed to the next flick the same way", () => {
      const s = longDoc();
      flick(s, 0);
      expect(s.velocity.y).toBeCloseTo(3.75, 5);
      coast(s, 96, 208);
      const coasting = s.velocity.y;
      expect(coasting).toBeGreaterThan(1);
      flick(s, 220);
      expect(s.velocity.y).toBeCloseTo(3.75 + coasting, 5);
    });

    it("builds up over several flicks, never past the cap", () => {
      const s = longDoc();
      let t = 0;
      const speeds: number[] = [];
      for (let n = 0; n < 12; n++) {
        flick(s, t);
        speeds.push(s.velocity.y);
        coast(s, t + 96, t + 176);
        t += 190;
      }
      expect(speeds[3]).toBeGreaterThan(speeds[0] * 2);
      expect(Math.max(...speeds)).toBeLessThanOrEqual(MAX_FLING_SPEED);
      expect(speeds.at(-1)).toBe(MAX_FLING_SPEED);
    });

    it("a flick the other way only reverses it, at its own speed", () => {
      const s = longDoc();
      s.setPosition(0, 50_000);
      flick(s, 0);
      coast(s, 96, 208);
      flick(s, 220, -1);
      expect(s.velocity.y).toBeCloseTo(-3.75, 5);
    });

    it("a slow drag that catches it keeps only its own speed", () => {
      const s = longDoc();
      flick(s, 0);
      coast(s, 96, 208);
      s.dragStart(500, 600, 220);
      s.dragMove(500, 590, 220 + FLING_BOOST_MS);
      for (let i = 1; i <= 5; i++) s.dragMove(500, 590 - i * 60, 220 + FLING_BOOST_MS + i * 16);
      s.dragEnd(220 + FLING_BOOST_MS + 80);
      expect(s.velocity.y).toBeCloseTo(3.75, 5);
    });

    it("a glide caught mid-way is no fling to build on", () => {
      const s = longDoc();
      s.glideTo(0, 20_000, 0);
      coast(s, 16, 160);
      flick(s, 170);
      expect(s.velocity.y).toBeCloseTo(3.75, 5);
    });
  });

  it("never teleports after a stalled frame", () => {
    const s = tallNarrow();
    s.dragStart(500, 600, 0);
    for (let i = 1; i <= 5; i++) s.dragMove(500, 600 - i * 60, i * 16);
    s.dragEnd(80);
    const before = s.position.y;
    s.step(80 + 5000);
    expect(s.position.y - before).toBeLessThan(3.75 * MAX_STEP_MS + 1);
  });

  it("setPosition and scrollBy clamp and cancel a fling", () => {
    const s = tallNarrow();
    s.dragStart(500, 600, 0);
    for (let i = 1; i <= 5; i++) s.dragMove(500, 600 - i * 60, i * 16);
    s.dragEnd(80);
    s.scrollBy(50, -10000);
    expect(s.isAnimating).toBe(false);
    expect(s.position).toEqual({ x: 0, y: 0 });
    s.setPosition(-5, 99999);
    expect(s.position).toEqual({ x: 0, y: 3000 - 820 });
  });

  it("a nudge mid-drag keeps the finger's hold and clamps otherwise", () => {
    const s = wideTall();
    s.setPosition(100, 100);
    s.dragStart(500, 500, 0);
    s.nudge(50, 50);
    s.dragMove(500, 500, 16);
    expect(s.position).toEqual({ x: 150, y: 150 });
    s.dragEnd(20);
    s.nudge(-1000, -1000);
    expect(s.position).toEqual({ x: 0, y: 0 });
  });

  it("cancel drops the gesture and settles into bounds at once", () => {
    const s = tallNarrow();
    s.dragStart(500, 200, 0);
    s.dragMove(500, 500, 16);
    expect(s.position.y).toBeLessThan(0);
    s.cancel();
    expect(s.isDragging).toBe(false);
    expect(s.position.y).toBe(0);
  });

  it("a shrinking extent pulls a resting position back into bounds", () => {
    const s = tallNarrow();
    s.setPosition(0, 2000);
    s.setExtent({
      contentWidth: 900,
      contentHeight: 1000,
      viewportWidth: 1180,
      viewportHeight: 820,
    });
    expect(s.position.y).toBe(180);
  });
});

describe("KineticScroller: page glide", () => {
  /** An eight-page notebook: pages 1,000 px apart. */
  function notebook(): KineticScroller {
    const s = new KineticScroller();
    s.setExtent({
      contentWidth: 900,
      contentHeight: 8000,
      viewportWidth: 1180,
      viewportHeight: 820,
    });
    return s;
  }

  it("takes GLIDE_MS for one page and for seven alike", () => {
    for (const distance of [1000, 7000]) {
      const s = notebook();
      s.glideTo(0, distance, 0);
      expect(s.isGliding).toBe(true);
      expect(s.step(GLIDE_MS - 1)).toBe(true);
      expect(s.step(GLIDE_MS)).toBe(false);
      expect(s.position.y).toBe(Math.min(distance, 8000 - 820));
      expect(s.isAnimating).toBe(false);
    }
  });

  it("eases out: most of the way there at half time, moving from the first frame", () => {
    const s = notebook();
    s.glideTo(0, 1000, 100);
    s.step(100 + 16);
    expect(s.position.y).toBeGreaterThan(0);
    s.step(100 + GLIDE_MS / 2);
    expect(s.position.y).toBeCloseTo(1000 * easeOutCubic(0.5), 6);
    expect(s.position.y).toBeGreaterThan(800);
  });

  it("reads its progress off the clock, so a stalled frame cannot stretch it", () => {
    const s = notebook();
    s.glideTo(0, 3000, 0);
    s.step(16);
    expect(s.step(5000)).toBe(false);
    expect(s.position.y).toBe(3000);
  });

  it("clamps the target, and a glide of nothing does not animate", () => {
    const s = notebook();
    s.glideTo(-50, 99999, 0);
    settle(s, 0);
    expect(s.position).toEqual({ x: 0, y: 8000 - 820 });
    s.glideTo(0, 8000 - 820, 1000);
    expect(s.isAnimating).toBe(false);
  });

  it("a finger, setPosition or a snap takes over from a glide", () => {
    const grabbed = notebook();
    grabbed.glideTo(0, 4000, 0);
    grabbed.step(100);
    grabbed.dragStart(500, 500, 110);
    expect(grabbed.isGliding).toBe(false);
    const held = grabbed.position.y;
    grabbed.dragMove(500, 500, 126);
    expect(grabbed.position.y).toBe(held);

    const jumped = notebook();
    jumped.glideTo(0, 4000, 0);
    jumped.setPosition(0, 10);
    expect(jumped.isGliding).toBe(false);
    expect(jumped.step(50)).toBe(false);

    const snapped = notebook();
    snapped.glideTo(0, 4000, 0);
    snapped.snapTo(null, 500, 20);
    expect(snapped.isGliding).toBe(false);
    settle(snapped, 20);
    expect(snapped.position.y).toBe(500);
  });

  it("a nudge mid-glide (a zoom) moves the whole path with it", () => {
    const s = notebook();
    s.glideTo(0, 2000, 0);
    s.step(100);
    const before = s.position.y;
    s.nudge(0, 300);
    expect(s.position.y).toBe(before + 300);
    s.step(GLIDE_MS);
    expect(s.position.y).toBe(2300);
  });

  it("a nudge mid-snap (a zoom springing back) moves the snap's target with it", () => {
    const s = notebook();
    s.setPosition(0, 1000);
    s.snapTo(null, 2000, 0);
    s.step(16);
    s.step(32);
    const before = s.position.y;
    s.nudge(0, 300);
    expect(s.position.y).toBe(before + 300);
    // Never overshoots back towards the old target on the way.
    let t = 32;
    let low = Infinity;
    while (s.step((t += 16.667)) && t < 5000) low = Math.min(low, s.position.y);
    expect(low).toBeGreaterThanOrEqual(before + 300 - 0.5);
    expect(s.position.y).toBeCloseTo(2300, 5);
  });

  it("a shrinking extent pulls the glide's target back into bounds", () => {
    const s = notebook();
    s.glideTo(0, 6000, 0);
    s.setExtent({
      contentWidth: 900,
      contentHeight: 3000,
      viewportWidth: 1180,
      viewportHeight: 820,
    });
    settle(s, 0);
    expect(s.position.y).toBe(3000 - 820);
  });

  it("tells where it is going, so a held arrow key adds step to step", () => {
    const s = notebook();
    expect(s.glideTarget).toBeNull();
    s.glideTo(0, 150, 0, 120);
    s.step(40);
    // Mid-way the content is short of 150; the next step starts from 150.
    expect(s.position.y).toBeLessThan(150);
    expect(s.glideTarget).toEqual({ x: 0, y: 150 });
    const next = s.glideTarget ?? s.position;
    s.glideTo(next.x, next.y + 150, 40, 120);
    settle(s, 40);
    expect(s.position.y).toBe(300);
    expect(s.glideTarget).toBeNull();
  });
});

describe("room below the content for the keyboard (2026-10-12)", () => {
  it("lets a page that fits the screen be lifted by the keyboard's height, then settles back", () => {
    const s = new KineticScroller();
    // A cover at fit zoom: no taller than the view, so nowhere to scroll.
    const fits = {
      contentWidth: 700,
      contentHeight: 800,
      viewportWidth: 1180,
      viewportHeight: 820,
    };
    s.setExtent(fits);
    s.setPosition(0, 300);
    expect(s.position.y).toBe(0);
    // A text box is typed in with a 400 px keyboard up.
    s.setExtent({ ...fits, trailY: 400 });
    s.setPosition(0, 300);
    expect(s.position.y).toBe(300);
    expect(s.bounds.maxY).toBe(380);
    // Editing ends: the room goes, and the page comes back into range.
    s.setExtent(fits);
    expect(s.position.y).toBe(0);
  });
});

describe("glideTo from a start outside the range", () => {
  it("glides in from the given start instead of jumping into the range", () => {
    const s = new KineticScroller();
    s.setExtent({
      contentWidth: 5000,
      contentHeight: 800,
      viewportWidth: 1000,
      viewportHeight: 800,
    });
    s.setExtent({
      contentWidth: 5000,
      contentHeight: 800,
      viewportWidth: 1000,
      viewportHeight: 800,
      rangeX: { min: 3000, max: 3500 },
    });
    expect(s.position.x).toBe(3000);
    s.glideTo(3000, 0, 0, 300, { x: 1200, y: 0 });
    expect(s.position.x).toBe(1200);
    s.step(150);
    expect(s.position.x).toBeGreaterThan(1200);
    expect(s.position.x).toBeLessThan(3000);
    s.step(300);
    expect(s.position.x).toBe(3000);
  });
});

describe("stretchTo: a wheel's pull past the end (FineNotes#111)", () => {
  /** Run frames until it rests; returns the frame count. */
  const settle = (s: KineticScroller, t0: number): number => {
    let frames = 0;
    for (let t = t0 + 16; s.step(t) && frames < 500; t += 16) frames++;
    return frames;
  };

  it("holds the content past its end at rest, through a re-layout", () => {
    const s = tallNarrow();
    const maxY = s.bounds.maxY;
    s.stretchTo(0, maxY + 80);
    expect(s.isStretched).toBe(true);
    expect(s.isAnimating).toBe(false);
    expect(s.overscrollEnd.y).toBe(80);
    s.setExtent({
      contentWidth: 900,
      contentHeight: 3000,
      viewportWidth: 1180,
      viewportHeight: 820,
    });
    expect(s.overscrollEnd.y).toBe(80);
  });

  it("springs back into the range once released", () => {
    const s = tallNarrow();
    const maxY = s.bounds.maxY;
    s.stretchTo(0, maxY + 80);
    s.release(0);
    expect(s.isStretched).toBe(false);
    expect(s.isAnimating).toBe(true);
    expect(settle(s, 0)).toBeLessThan(500);
    expect(s.position.y).toBeCloseTo(maxY, 0);
  });

  it("ends with any other move, and a release after it does nothing", () => {
    const s = tallNarrow();
    const maxY = s.bounds.maxY;
    s.stretchTo(0, maxY + 80);
    s.scrollBy(0, -100);
    expect(s.isStretched).toBe(false);
    expect(s.position.y).toBe(maxY - 20);
    s.release(0);
    expect(s.isAnimating).toBe(false);
  });

  it("never takes the content from a finger", () => {
    const s = tallNarrow();
    s.dragStart(500, 500, 0);
    s.stretchTo(0, s.bounds.maxY + 80);
    expect(s.isStretched).toBe(false);
    expect(s.overscrollEnd.y).toBe(0);
  });
});

describe("a column held to the pane's width (discussion #43)", () => {
  /**
   * Pages down at the double tap's fit-to-width: the layout, with its side
   * margins, is wider than the pane, but the page is exactly as wide, so
   * the x range is one point, the centre.
   */
  function heldColumn(diagonalsScrollY = true, holdX = false): KineticScroller {
    const s = new KineticScroller();
    s.setExtent({
      contentWidth: 1400,
      contentHeight: 6000,
      viewportWidth: 1180,
      viewportHeight: 820,
      rangeX: { min: 110, max: 110 },
      diagonalsScrollY,
      holdX,
    });
    s.setPosition(0, 1000);
    return s;
  }

  /** Run frames until it rests. */
  const settle = (s: KineticScroller, t0: number): void => {
    for (let t = t0 + 16, frames = 0; s.step(t) && frames < 500; t += 16) frames++;
  };

  it("starts centred", () => {
    expect(heldColumn().position.x).toBe(110);
  });

  it("moves a diagonal drag only down", () => {
    const s = heldColumn();
    s.dragStart(500, 500, 0);
    s.dragMove(480, 480, 16);
    expect(s.axisLock).toBe("y");
    s.dragMove(400, 300, 32);
    expect(s.position).toEqual({ x: 110, y: 1200 });
    s.dragEnd(48);
    settle(s, 48);
    expect(s.position.x).toBe(110);
  });

  it("stretches a sideways pull and springs back to the centre", () => {
    const s = heldColumn();
    s.dragStart(500, 500, 0);
    s.dragMove(500 - AXIS_LOCK_DISTANCE - 2, 501, 16);
    expect(s.axisLock).toBe("x");
    s.dragMove(300, 501, 32);
    // Rubber-banded: it gives, but less than the finger went.
    expect(s.position.x).toBeGreaterThan(110);
    expect(s.position.x).toBeLessThan(110 + 200);
    expect(s.position.y).toBe(1000);
    s.dragEnd(400);
    settle(s, 400);
    expect(s.position.x).toBe(110);
  });

  it("with holdX holds still on a sideways pull, even before the lock is decided", () => {
    const s = heldColumn(true, true);
    s.dragStart(500, 500, 0);
    s.dragMove(500 - AXIS_LOCK_DISTANCE + 2, 500, 8);
    expect(s.position.x).toBe(110);
    s.dragMove(500 - AXIS_LOCK_DISTANCE - 2, 501, 16);
    expect(s.axisLock).toBe("y");
    s.dragMove(300, 501, 32);
    expect(s.position).toEqual({ x: 110, y: 999 });
    s.dragEnd(400);
    settle(s, 400);
    expect(s.position.x).toBe(110);
  });

  it("reports a held page and the finger's travel, for a row's swipe to turn", () => {
    const s = heldColumn(true, true);
    expect(s.heldSideways).toBe(true);
    s.dragStart(300, 300, 0);
    s.dragMove(180, 290, 16);
    expect(s.dragTravel).toEqual({ x: 120, y: 10 });
    expect(heldColumn(true, false).heldSideways).toBe(false);
  });

  it("with holdX a pinch's freeDrag still moves sideways", () => {
    const s = heldColumn(true, true);
    s.dragStart(500, 500, 0);
    s.freeDrag();
    s.dragMove(480, 480, 16);
    expect(s.position.x).toBeGreaterThan(110);
  });

  it("without the option a diagonal drag is free, as before", () => {
    const s = heldColumn(false);
    s.dragStart(500, 500, 0);
    s.dragMove(480, 480, 16);
    expect(s.axisLock).toBe("free");
  });

  it("leaves a diagonal free where there is room to pan sideways", () => {
    const s = new KineticScroller();
    s.setExtent({
      contentWidth: 2400,
      contentHeight: 6000,
      viewportWidth: 1180,
      viewportHeight: 820,
      rangeX: { min: 200, max: 1020 },
      diagonalsScrollY: true,
    });
    s.setPosition(500, 1000);
    s.dragStart(500, 500, 0);
    s.dragMove(480, 480, 16);
    expect(s.axisLock).toBe("free");
    expect(s.position).toEqual({ x: 520, y: 1020 });
  });

  it("freeDrag lets a pinch's drag move both ways from where it is", () => {
    const s = heldColumn();
    s.freeDrag(); // no drag: nothing happens
    s.dragStart(500, 500, 0);
    s.dragMove(500, 480, 16);
    expect(s.axisLock).toBe("y");
    s.freeDrag();
    expect(s.axisLock).toBe("free");
    s.dragMove(480, 480, 32);
    expect(s.position.x).toBeGreaterThan(110);
    expect(s.position.y).toBe(1020);
  });
});

describe("remaining", () => {
  it("is null at rest, under a finger and on a fling", () => {
    const s = wideTall();
    expect(s.remaining).toBeNull();
    s.dragStart(500, 500, 0);
    s.dragMove(500, 300, 40);
    expect(s.remaining).toBeNull();
    s.dragEnd(50);
    expect(s.isAnimating).toBe(true);
    expect(s.remaining).toBeNull();
  });

  it("counts a snap down to its end, then is null again", () => {
    const s = wideTall();
    s.snapTo(600, null, 0);
    expect(s.remaining).toBe(600);
    let last = 600;
    let t = 0;
    while (s.step((t += 16))) {
      const left = s.remaining;
      expect(left).not.toBeNull();
      expect(left as number).toBeLessThan(last);
      last = left as number;
    }
    expect(s.position.x).toBe(600);
    expect(s.remaining).toBeNull();
  });

  it("is null while the other axis is still flinging", () => {
    const s = wideTall();
    s.dragStart(500, 500, 0);
    s.dragMove(500, 300, 40);
    s.dragEnd(50);
    // A snap across with the fling up and down still going.
    s.snapTo(600, null, 50);
    s.step(66);
    expect(s.velocity.y).not.toBe(0);
    expect(s.remaining).toBeNull();
  });

  it("counts a glide to its end on both axes", () => {
    const s = wideTall();
    s.glideTo(300, 400, 0);
    expect(s.remaining).toBe(500);
    s.step(GLIDE_MS / 2);
    expect(s.remaining as number).toBeLessThan(250);
    s.step(GLIDE_MS);
    expect(s.remaining).toBeNull();
  });
});

describe("speed", () => {
  it("is the velocity's length on a snap, and falls to nothing as it ends", () => {
    const s = wideTall();
    s.snapTo(600, null, 0);
    s.step(16);
    expect(s.speed).toBeCloseTo(Math.hypot(s.velocity.x, s.velocity.y), 10);
    expect(s.speed).toBeGreaterThan(0);
    let t = 16;
    while (s.step((t += 16)));
    expect(s.speed).toBe(0);
  });

  it("is a glide's own, which the velocity does not carry", () => {
    const s = wideTall();
    s.glideTo(600, 0, 0);
    // An ease-out starts at three times its mean speed and slows from there.
    expect(s.speed).toBeCloseTo((3 * 600) / GLIDE_MS, 10);
    s.step(GLIDE_MS / 2);
    expect(s.speed).toBeCloseTo((0.75 * 600) / GLIDE_MS, 10);
    const before = s.position.x;
    s.step(GLIDE_MS / 2 + 1);
    expect(s.position.x - before).toBeCloseTo(s.speed, 1);
    s.step(GLIDE_MS);
    expect(s.speed).toBe(0);
  });
});

describe("KineticScroller: still, for an e-ink screen", () => {
  /** A hard flick up the page, released at t = 80. */
  function flick(s: KineticScroller, step = 60): void {
    s.dragStart(500, 600, 0);
    for (let i = 1; i <= 5; i++) s.dragMove(500, 600 - i * step, i * 16);
    s.dragEnd(80);
  }

  it("follows the finger, then stops where it lifts, with no fling", () => {
    const s = tallNarrow();
    s.still = true;
    flick(s);
    expect(s.position.y).toBeCloseTo(300, 5);
    expect(s.isAnimating).toBe(false);
    expect(s.step(100)).toBe(false);
    expect(s.position.y).toBeCloseTo(300, 5);
  });

  it("still reports how fast the finger let go, so a flick can turn a page", () => {
    const s = tallNarrow();
    s.still = true;
    flick(s);
    expect(s.velocity.y).toBeGreaterThan(1);
  });

  it("stretches past an edge under the finger, and lands on the edge when it lifts", () => {
    const s = tallNarrow();
    s.still = true;
    s.dragStart(500, 300, 0);
    s.dragMove(500, 500, 16);
    expect(s.position.y).toBeLessThan(0);
    expect(s.isOverscrolled).toBe(true);
    s.dragEnd(400);
    expect(s.position.y).toBe(0);
    expect(s.isAnimating).toBe(false);
  });

  it("lands a glide and a snap at once", () => {
    const s = tallNarrow();
    s.still = true;
    s.glideTo(0, 1500, 0);
    expect(s.position.y).toBe(1500);
    expect(s.isGliding).toBe(false);
    expect(s.isAnimating).toBe(false);
    s.snapTo(null, 900, 10);
    expect(s.position.y).toBe(900);
    expect(s.isAnimating).toBe(false);
    expect(s.remaining).toBeNull();
    // Clamped as a moving one would have come to rest.
    s.snapTo(null, 99999, 20);
    expect(s.position.y).toBe(3000 - 820);
  });

  it("lets a wheel's stretch go straight back to the edge", () => {
    const s = tallNarrow();
    s.still = true;
    s.stretchTo(0, -80);
    s.release(0);
    expect(s.position.y).toBe(0);
    expect(s.isAnimating).toBe(false);
  });

  it("lands a movement under way when it is turned on", () => {
    const s = tallNarrow();
    s.glideTo(0, 1500, 0);
    s.step(50);
    expect(s.isGliding).toBe(true);
    s.still = true;
    expect(s.position.y).toBe(1500);
    expect(s.isAnimating).toBe(false);
  });

  it("moves again as before once turned off", () => {
    const s = tallNarrow();
    s.still = true;
    s.still = false;
    flick(s);
    expect(s.isAnimating).toBe(true);
    const lifted = s.position.y;
    settle(s, 80);
    expect(s.position.y).toBeGreaterThan(lifted);
  });
});

describe("horizontal panning when content widens past the viewport", () => {
  it("keeps x centred while content fits and avoids a jump when bounceX enables mid-drag", () => {
    const s = new KineticScroller();
    const viewportWidth = 1180;
    s.setExtent({
      contentWidth: 960,
      contentHeight: 4000,
      viewportWidth,
      viewportHeight: 820,
      rangeX: { min: -110, max: -110 },
    });
    s.setPosition(-110, 500);
    s.dragStart(800, 400, 0);
    s.freeDrag();
    for (let i = 1; i <= 10; i++) {
      const contentWidth = 960 + i * 20;
      const centred = (contentWidth - viewportWidth) / 2;
      s.setExtent({
        contentWidth,
        contentHeight: 4000,
        viewportWidth,
        viewportHeight: 820,
        rangeX: { min: centred, max: centred },
      });
      s.nudge(18, 5);
      s.dragMove(800 - i * 4, 400, i * 16);
      expect(s.position.x).toBeCloseTo(centred, 5);
    }
    const crossedWidth = 1200;
    const crossedCentred = (crossedWidth - viewportWidth) / 2;
    s.setExtent({
      contentWidth: crossedWidth,
      contentHeight: 4000,
      viewportWidth,
      viewportHeight: 820,
      rangeX: { min: crossedCentred, max: crossedCentred },
    });
    s.dragMove(760, 400, 176);
    expect(s.position.x).toBeCloseTo(crossedCentred, 5);
  });
});
