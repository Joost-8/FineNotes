/**
 * The predicted tail ahead of a stroke in progress (src/ink/predicted-tail.ts).
 * The promises: never longer than the cap, never ahead of the time horizon,
 * never turning away from the pen's heading, and nothing at all without a
 * heading.
 */

import { describe, expect, it } from "vitest";
import {
  PREDICT_HEADING_PX,
  PREDICT_MAX_MS,
  PREDICT_MAX_PX,
  PREDICT_MAX_TURN_DEG,
  PenPrediction,
  type PredictedPoint,
  type TailLimits,
  predictedTail,
} from "../../src/ink/predicted-tail";

const limits: TailLimits = {
  maxLength: PREDICT_MAX_PX,
  headingGap: PREDICT_HEADING_PX,
  maxAheadMs: PREDICT_MAX_MS,
  maxTurnDeg: PREDICT_MAX_TURN_DEG,
};

/** A stroke going right along y = 0, ending at (10, 0). */
const back = [0, 0, 5, 0, 10, 0];

const pathLength = (from: [number, number], tail: number[]): number => {
  let len = 0;
  let [x, y] = from;
  for (let i = 0; i + 1 < tail.length; i += 2) {
    len += Math.hypot(tail[i] - x, tail[i + 1] - y);
    x = tail[i];
    y = tail[i + 1];
  }
  return len;
};

describe("predictedTail", () => {
  it("follows guesses along the heading", () => {
    const tail = predictedTail(
      back,
      [
        { x: 12, y: 0, t: 4 },
        { x: 14, y: 0.3, t: 8 },
      ],
      0,
      limits,
    );
    expect(tail).toEqual([12, 0, 14, 0.3]);
  });

  it("is cut at the length cap, wherever the guesses reach", () => {
    const far: PredictedPoint[] = [
      { x: 20, y: 0 },
      { x: 40, y: 0 },
      { x: 60, y: 0 },
    ];
    const tail = predictedTail(back, far, undefined, limits);
    expect(tail).toHaveLength(2);
    expect(pathLength([10, 0], tail)).toBeCloseTo(PREDICT_MAX_PX, 9);
    for (const max of [0.5, 2, 3, 8]) {
      const cut = predictedTail(back, far, undefined, { ...limits, maxLength: max });
      expect(pathLength([10, 0], cut)).toBeLessThanOrEqual(max + 1e-9);
    }
  });

  it("drops a guess that turns sharply, and every guess after it", () => {
    const hook: PredictedPoint[] = [
      { x: 11, y: 0 },
      { x: 11, y: 2 }, // a right angle: the hook the iPad drew
      { x: 12, y: 2 },
    ];
    expect(predictedTail(back, hook, undefined, limits)).toEqual([11, 0]);
    // Backwards from the start draws nothing.
    expect(predictedTail(back, [{ x: 8, y: 0 }], undefined, limits)).toEqual([]);
    // A gentle bend under the cap is kept.
    const bend = Math.tan((PREDICT_MAX_TURN_DEG - 5) * (Math.PI / 180));
    expect(predictedTail(back, [{ x: 12, y: 2 * bend }], undefined, limits)).toHaveLength(2);
  });

  it("stops at guesses beyond the time horizon", () => {
    const tail = predictedTail(
      back,
      [
        { x: 11, y: 0, t: 105 },
        { x: 12, y: 0, t: 100 + PREDICT_MAX_MS + 1 },
      ],
      100,
      limits,
    );
    expect(tail).toEqual([11, 0]);
  });

  it("draws nothing without a heading or without guesses", () => {
    expect(predictedTail([10, 0], [{ x: 11, y: 0 }], undefined, limits)).toEqual([]);
    expect(predictedTail([10, 0, 10, 0], [{ x: 11, y: 0 }], undefined, limits)).toEqual([]);
    expect(predictedTail(back, [], undefined, limits)).toEqual([]);
    expect(predictedTail(back, [{ x: 11, y: 0 }], undefined, { ...limits, maxLength: 0 })).toEqual(
      [],
    );
    expect(predictedTail(back, [{ x: Number.NaN, y: 0 }], undefined, limits)).toEqual([]);
  });

  it("reads the heading over the gap, not over the last sub-pixel step", () => {
    // The last step wobbles straight down by a tenth of a px; the stroke goes right.
    const wobble = [0, 0, 10, 0, 10, 0.1];
    expect(predictedTail(wobble, [{ x: 12, y: 0.1 }], undefined, limits)).toEqual([12, 0.1]);
  });

  it("skips a guess on the anchor itself", () => {
    expect(
      predictedTail(
        back,
        [
          { x: 10, y: 0 },
          { x: 11, y: 0 },
        ],
        undefined,
        limits,
      ),
    ).toEqual([11, 0]);
  });
});

describe("PenPrediction", () => {
  /** Surface px to page px: an offset, and 2 surface px to a page px (zoomed in 2x). */
  const toPage = (s: { x: number; y: number }) => ({ x: (s.x - 100) / 2, y: s.y / 2 });

  it("maps its guesses into the page and caps them in screen px at the zoom", () => {
    const prediction = new PenPrediction();
    expect(prediction.tail(back, toPage, 0.5)).toEqual([]);
    prediction.set([{ x: 140, y: 0, t: 5 }], 0);
    // A guess 20 page px ahead is cut at 6 screen px: 3 page px at 2x.
    expect(prediction.tail(back, toPage, 0.5)).toEqual([13, 0]);
    expect(prediction.tail(back, toPage, 1)).toEqual([16, 0]);
    // Past the time horizon from the move it came with: nothing.
    prediction.set([{ x: 140, y: 0, t: PREDICT_MAX_MS + 1 }], 0);
    expect(prediction.tail(back, toPage, 0.5)).toEqual([]);
  });

  it("shows nothing on the overlay until guesses come, then how they fared", () => {
    const prediction = new PenPrediction();
    expect(prediction.hud()).toBe("");
    // Every guess 10 ms ahead; the first frame draws 3 page px at 2x (6 screen px).
    prediction.set([{ x: 140, y: 0, t: 10 }], 0);
    prediction.tail(back, toPage, 0.5);
    expect(prediction.hud()).toBe("pred=10% 6.0px +10ms");
    // A guess that turns away draws nothing: the share falls, the length stays.
    prediction.set([{ x: 100, y: 40, t: 18 }], 10);
    prediction.tail(back, toPage, 0.5);
    expect(prediction.hud()).toBe("pred=9% 6.0px +10ms");
    // Clearing at the lift keeps the figures for the overlay.
    prediction.clear();
    expect(prediction.hud()).toBe("pred=9% 6.0px +10ms");
  });

  it("draws nothing once cleared, as at the lift", () => {
    const prediction = new PenPrediction();
    prediction.set([{ x: 140, y: 0 }], 0);
    prediction.clear();
    expect(prediction.tail(back, toPage, 1)).toEqual([]);
  });
});
