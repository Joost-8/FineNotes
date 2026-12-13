import { describe, expect, it } from "vitest";
import {
  MIN_GAPS,
  PAUSE_GAP_MS,
  PenSampleRate,
  SPARSE_RATE_HZ,
  STROKES_KEPT,
  STROKES_NEEDED,
  densifiesStroke,
} from "../../src/input/sample-rate";

/** One stroke of `samples` samples `gapMs` apart, sent one an event, from `t0`. */
function stroke(rate: PenSampleRate, samples: number, gapMs: number, t0 = 0): void {
  rate.start(t0);
  for (let i = 1; i < samples; i++) rate.add([t0 + i * gapMs]);
  rate.end();
}

describe("PenSampleRate", () => {
  it("knows nothing before enough strokes have counted", () => {
    const rate = new PenSampleRate();
    for (let i = 0; i < STROKES_NEEDED - 1; i++) stroke(rate, 40, 14);
    expect(rate.hz).toBeNull();
    expect(rate.sparse).toBe(false);
    stroke(rate, 40, 14);
    expect(rate.hz).toBeCloseTo(1000 / 14, 5);
  });

  it("finds a ~70 Hz pen sparse, as the AiPaper Mini's", () => {
    const rate = new PenSampleRate();
    for (let i = 0; i < STROKES_NEEDED; i++) stroke(rate, 150, 14.2);
    expect(rate.hz).toBeLessThan(SPARSE_RATE_HZ);
    expect(rate.sparse).toBe(true);
  });

  it("does not find a Pencil sparse, at 240 or 120 Hz", () => {
    for (const gap of [1000 / 240, 1000 / 120]) {
      const rate = new PenSampleRate();
      for (let i = 0; i < STROKES_NEEDED; i++) stroke(rate, 150, gap);
      expect(rate.sparse).toBe(false);
    }
  });

  it("reads the gaps, so coalesced samples count one by one", () => {
    const rate = new PenSampleRate();
    for (let s = 0; s < STROKES_NEEDED; s++) {
      rate.start(0);
      // Four samples an event, 4 ms apart: a fast pen, though the events are 16 ms apart.
      for (let e = 0; e < 20; e++) {
        const base = e * 16;
        rate.add([base + 4, base + 8, base + 12, base + 16]);
      }
      rate.end();
    }
    expect(rate.hz).toBeCloseTo(250, 5);
    expect(rate.sparse).toBe(false);
  });

  it("does not take a pause mid-stroke for a slow pen", () => {
    const rate = new PenSampleRate();
    for (let s = 0; s < STROKES_NEEDED; s++) {
      rate.start(0);
      let t = 0;
      for (let i = 0; i < 30; i++) rate.add([(t += 4)]);
      rate.add([(t += 400)]);
      for (let i = 0; i < 30; i++) rate.add([(t += 4)]);
      rate.end();
    }
    expect(rate.hz).toBeCloseTo(250, 5);
  });

  it("skips repeated and missing time stamps", () => {
    const rate = new PenSampleRate();
    for (let s = 0; s < STROKES_NEEDED; s++) {
      rate.start(0);
      for (let i = 1; i <= 20; i++) rate.add([i * 5, i * 5, undefined, Number.NaN]);
      rate.end();
    }
    expect(rate.hz).toBeCloseTo(200, 5);
  });

  it("leaves out a stroke too short to say anything: a dot, a tap", () => {
    const rate = new PenSampleRate();
    for (let i = 0; i < STROKES_NEEDED; i++) stroke(rate, 40, 4);
    for (let i = 0; i < 10; i++) stroke(rate, MIN_GAPS, 30);
    expect(rate.sparse).toBe(false);
    // A pause is no gap either: a long stroke made only of pauses says nothing.
    for (let i = 0; i < 10; i++) stroke(rate, 40, PAUSE_GAP_MS + 1);
    expect(rate.hz).toBeCloseTo(250, 5);
  });

  it("follows the recent strokes: a new pen is learned again", () => {
    const rate = new PenSampleRate();
    for (let i = 0; i < STROKES_KEPT; i++) stroke(rate, 100, 4);
    expect(rate.sparse).toBe(false);
    for (let i = 0; i < STROKES_KEPT; i++) stroke(rate, 100, 14);
    expect(rate.sparse).toBe(true);
  });

  it("ignores samples with no stroke open, and drops a stroke started over", () => {
    const rate = new PenSampleRate();
    rate.add([1, 2, 3]);
    rate.end();
    expect(rate.hz).toBeNull();
    rate.start(0);
    for (let i = 1; i < 30; i++) rate.add([i * 14]);
    // Started again before it ended (a lost pointerup): the first is dropped.
    for (let i = 0; i < STROKES_NEEDED; i++) stroke(rate, 30, 4, 1000 * (i + 1));
    expect(rate.hz).toBeCloseTo(250, 5);
  });

  it("does not take a gap from before the stroke began", () => {
    const rate = new PenSampleRate();
    for (let s = 0; s < STROKES_NEEDED; s++) {
      rate.start(undefined);
      for (let i = 1; i <= 20; i++) rate.add([1000 + i * 5]);
      rate.end();
    }
    expect(rate.hz).toBeCloseTo(200, 5);
  });
});

describe("densifiesStroke", () => {
  it("always fills in where no coalesced samples come", () => {
    expect(densifiesStroke(false, false, false)).toBe(true);
    expect(densifiesStroke(false, true, false)).toBe(true);
  });

  it("fills in a sparse pen on Android only", () => {
    expect(densifiesStroke(true, true, true)).toBe(true);
    expect(densifiesStroke(true, true, false)).toBe(false);
    // The iPad keeps its strokes as they came, whatever the rate says.
    expect(densifiesStroke(true, false, true)).toBe(false);
  });
});
