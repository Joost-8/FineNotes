/**
 * Turns the samples of one pen-down into the points a stroke stores — the
 * flat `[x, y, p, …]` buffer of the file format. It keeps a sample only once
 * the pen has moved far enough from the last one kept, and decides what
 * pressure each point stores. Pure: no DOM. The pointer events (their
 * coalesced samples) are unpacked in `input/pointer-controller.ts`.
 */

import { FALLBACK_PRESSURE, MIN_SAMPLE_DISTANCE } from "../constants";
import { POINT_STRIDE } from "../model/document";
import { TiltFilter, storedAltitude } from "./tilt";

/** One pointer sample, in page px. */
export interface InputSample {
  x: number;
  y: number;
  /** The pointer's pressure, 0..1. A 0 means the device gave no reading. */
  pressure: number;
  /** When it was sampled, ms; needed only when the builder records samples. */
  t?: number;
  /**
   * The pen's altitude above the screen, degrees (`ink/tilt` altitudeOf); NaN
   * or absent when the event gave none. Read only with `tilt` on.
   */
  altitude?: number;
}

/**
 * How the pen's positions are smoothed before they are kept: `"off"` keeps
 * them as they are; `"centred"`, for a pen whose positions arrive rounded to
 * whole screen px or whole device px (FineNotes#179), places each one from
 * the samples on both sides of it
 * ({@link CENTRED_HALF}).
 */
export type Smoothing = "off" | "centred";

export interface StrokeBuilderOptions {
  /** A sample closer than this to the last point kept is dropped (page px). */
  minDistance: number;
  /** Off: every point stores `fallbackPressure`, whatever the pen reads. */
  pressureEnabled: boolean;
  /** The pressure stored when there is no reading to go by. */
  fallbackPressure: number;
  /**
   * A pen's own response to pressure ({@link shapePressure}): the Brush pen
   * swells and thins far more than the Fountain pen. Absent: the reading as
   * it is.
   */
  pressureCurve?: PressureCurve;
  /**
   * The input is sparse: fill in points between the samples kept, along a
   * curve through them, about `minDistance` apart ({@link StrokeBuilder}).
   */
  densify?: boolean;
  /** How the positions are smoothed first; `"off"` by default. */
  smoothing?: Smoothing;
  /**
   * The grid the pen's positions arrive rounded to, page px (one whole
   * screen px, or one device px). With `"centred"` and no stabilization, a
   * sample is placed no further than half a step from where it came on
   * either axis, as rounding moved it no further (FineNotes#275). Absent:
   * no limit.
   */
  grid?: number;
  /**
   * Stroke stabilization, the pen's own setting: the centred window reaches
   * at least this far along the stroke on each side of a sample, page px
   * ({@link stabilizationReach}). With `"centred"` the window is the wider of
   * the two. 0 or absent: none.
   */
  stabilize?: number;
  /**
   * Keep every sample offered as it came, with its time ({@link recorded}):
   * a practice file's training data. Off by default.
   */
  record?: boolean;
  /**
   * Keep the pen's altitude for every point ({@link StrokeBuilder.tilts}):
   * the brush with "Pencil tilt" on. Off by default.
   */
  tilt?: boolean;
}

const DEFAULTS: StrokeBuilderOptions = {
  minDistance: MIN_SAMPLE_DISTANCE,
  pressureEnabled: true,
  fallbackPressure: FALLBACK_PRESSURE,
  densify: false,
  smoothing: "off",
};

/** At most this many points are filled in between two samples. */
const MAX_FILL = 64;

/**
 * With `"centred"`, how many samples on each side of a sample place it.
 * WebKit before iPadOS 26.2 rounds every pen position to a whole screen px
 * (FineNotes#1, read from the reporter's notebook). His iPad sent the Pencil
 * ~120 times a second and he wrote at a median 264 screen px a second, so
 * samples were ~2 px apart and half a px of rounding swung each step's
 * direction by up to ~15°. A filter that only looks back (1.1.0 used
 * perfect-freehand's streamline, ~1 sample) cannot steady that. A quadratic
 * Savitzky-Golay window of 2 × 3 + 1 samples keeps a curve's shape and
 * averages the rounding out; it drew his strokes smoother than 1.0.1 did,
 * and he confirmed it on the iPad (1.2.1-beta.1). The price is the newest 3
 * samples (~25 ms there), which stay provisional ({@link StrokeBuilder.tail})
 * until the samples after them arrive.
 *
 * The window is counted in samples, so its reach on screen does not shrink
 * with the writing: 7 samples 2 px apart span ~13 px, wider than a letter
 * written at a practice sheet's whole-page zoom (~8 px), and the quadratic
 * flattened such letters ("Five" read "Fi~", FineNotes#275). Given the
 * rounding grid ({@link StrokeBuilderOptions.grid}), a sample moves at most
 * half a step: enough to take the steps out, not a letter's shape.
 */
export const CENTRED_HALF = 3;

/**
 * The widest the centred window gets, samples each side: stabilization on a
 * slow, dense stroke would otherwise hold back ever more of it.
 */
export const MAX_CENTRED_HALF = 24;

/** The narrowest window stabilization uses, samples each side: the smallest quadratic one. */
const MIN_STABILIZE_HALF = 2;

/**
 * Stroke stabilization at 100%: the window's reach each side, screen px. It
 * is also how far the settled ink trails the pen. Goodnotes at 100% revises
 * the last ~2 mm of a stroke (about 10 px on an iPad), measured from Joost's
 * recording, 2026-10-18. But a quadratic window reaching 10 px only steadies
 * a wobble shorter than ~12 px, and a Pencil's wobble is longer: on the iPad
 * even 100% looked like nothing (#107). Reaching 20 px, the whole slider is
 * felt: 10% already halves a 12 px wobble, and 100% takes a 25 px one away,
 * at the cost of rounding small loops (a 4 px loop by ~14% at 20%).
 */
export const STABILIZE_MAX_PX = 20;

/** The reach of the setting's lowest step, screen px. */
const STABILIZE_MIN_PX = 1.5;

/**
 * The reach each side, screen px, of stroke stabilization at `strength`
 * (0..1): 0 is none; then from {@link STABILIZE_MIN_PX} up to
 * {@link STABILIZE_MAX_PX}, rising fastest at the low end, where the
 * settings people use are (Goodnotes users report 5-10% for a ball pen,
 * ~20% for fountain-pen cursive).
 */
export function stabilizationReach(strength: number): number {
  if (!(strength > 0)) return 0;
  const s = Math.min(1, strength);
  return STABILIZE_MIN_PX + (STABILIZE_MAX_PX - STABILIZE_MIN_PX) * Math.sqrt(s);
}

/**
 * Quadratic Savitzky-Golay weights by half window: 0 (the sample itself), 1,
 * 2 and 3; wider ones are made by {@link centredWeights}. A sample near
 * either end of the stroke uses the widest window that fits, so the stroke
 * starts and ends exactly where the pen did.
 */
const CENTRED_WEIGHTS: (readonly number[])[] = [
  [1],
  [1, 1, 1],
  [-3, 12, 17, 12, -3],
  [-2, 3, 6, 7, 6, 3, -2],
];

/**
 * `value` moved no further than `limit` from `from`: where rounding to a
 * grid could have left a sample that was really at `value`.
 */
function withinStep(value: number, from: number, limit: number): number {
  return Math.min(from + limit, Math.max(from - limit, value));
}

/**
 * The weights of the quadratic Savitzky-Golay window `half` samples each
 * side: 3h² + 3h − 1 − 5j² at offset j. The first four are written out, so
 * the ink they made stays the same to the last bit.
 */
function centredWeights(half: number): readonly number[] {
  for (let h = CENTRED_WEIGHTS.length; h <= half; h++) {
    const weights: number[] = [];
    for (let j = -h; j <= h; j++) weights.push(3 * h * h + 3 * h - 1 - 5 * j * j);
    CENTRED_WEIGHTS.push(weights);
  }
  return CENTRED_WEIGHTS[half];
}

/**
 * The pressure to store for one raw reading, taken on its own: the reading,
 * capped at 1, if pressure is on and there is one; otherwise the fallback.
 * (`StrokeBuilder` does better for a missing reading mid-stroke.)
 */
export interface PressureCurve {
  /** The reading stored as 0.5, which draws at the pen's own width. */
  centre: number;
  /** How much a reading away from `centre` moves the stored pressure. */
  gain: number;
}

/**
 * The Brush pen: a usual hand (0.3) draws at the brush's width, a light
 * touch much thinner and a firm one much wider. A Pencil lands and lifts
 * lightly, so a brush stroke also tapers at both ends, as it grows: nothing
 * drawn is changed afterwards.
 */
export const BRUSH_PRESSURE: PressureCurve = { centre: 0.3, gain: 1.8 };

/** The thinnest a shaped pressure goes, so a light touch still leaves ink. */
const MIN_SHAPED = 0.08;

/** A reading (0..1) through `curve`, kept within `MIN_SHAPED`..1. */
export function shapePressure(reading: number, curve: PressureCurve): number {
  return Math.min(1, Math.max(MIN_SHAPED, 0.5 + (reading - curve.centre) * curve.gain));
}

/** The reading a shaped pressure came from (the inverse of {@link shapePressure}, within its range). */
export function unshapePressure(stored: number, curve: PressureCurve): number {
  return Math.min(1, Math.max(0, curve.centre + (stored - 0.5) / curve.gain));
}

export function mapPressure(reading: number, settings: StrokeBuilderOptions): number {
  const use = settings.pressureEnabled && reading > 0;
  return use ? Math.min(reading, 1) : settings.fallbackPressure;
}

/**
 * The points of one stroke as it is drawn. `add` keeps a sample that lies
 * at least `minDistance` from the last point kept; `addFinal` keeps the
 * pen-up sample regardless, so the stroke ends where the pen lifted.
 *
 * A pressure of 0 from a pen is *no reading*, not no pressure: pointer
 * events report 0 on every pen-up, and WebKit can on a pen-down too. Mapped
 * to the 0.5 fallback, a light stroke (a Pencil writes at ~0.25) ended —
 * and could start — at twice its pressure, as a round dot 1.6x the line's
 * width: invisible at fit zoom, a blob at 5x (Joost's recording,
 * 2026-09-24). So a missing reading takes the pressure next to it: the
 * last one read, or, before any, the first one that arrives.
 *
 * Points in {@link view} never move once there (except for that first
 * pressure reading, see {@link revision}). What is still provisional — the
 * sample `densify` waits on, the samples `"centred"` smoothing waits on — is
 * {@link tail}: trace it on a shallow fork until it settles (`InkTracer.runsWithTail`).
 */
export class StrokeBuilder {
  private readonly options: StrokeBuilderOptions;
  /** The points kept so far, flat. */
  private readonly flat: number[] = [];
  /**
   * The altitude of each point in {@link flat}, degrees; NaN until the pen's
   * first tilt reading, which fills them in (see {@link revision}).
   */
  private readonly altitudes: number[] = [];
  /**
   * Densifying: the two samples kept before the newest, `[x, y, p, altitude]`,
   * and the newest, which waits for the one after it to fix the curve's way
   * into it.
   */
  private before: number[] | null = null;
  private last: number[] | null = null;
  private waiting: number[] | null = null;
  /** With `"centred"`: the samples kept, `[x, y, p, altitude]`, as the pen reported them. */
  private held: number[][] = [];
  /** Centred: the length of the stroke up to each of {@link held}, page px. */
  private along: number[] = [];
  /** With `"centred"`: how many of {@link held} have been smoothed and passed on. */
  private passed = 0;
  /** The pen's last real pressure reading; NaN until the first arrives. */
  private lastReading = Number.NaN;
  /** With `tilt`: the altitude each sample stores. */
  private tiltFilter = new TiltFilter();
  /** Counts the times points already kept were rewritten (see {@link revision}). */
  private rewrites = 0;
  /** Recording: x, y, pressure, t of every sample offered, as offered. */
  private readonly raw: number[] = [];

  constructor(overrides: Partial<StrokeBuilderOptions> = {}) {
    this.options = { ...DEFAULTS, ...overrides };
  }

  /** The samples are placed by a centred window: rounded input, or stabilization. */
  private get centred(): boolean {
    return this.options.smoothing === "centred" || (this.options.stabilize ?? 0) > 0;
  }

  /** Offer a sample; true if it was kept. */
  add(next: InputSample): boolean {
    this.recordSample(next);
    return this.offer(next, false);
  }

  /** Keep the pen-up sample, however close it is to the last point. Always true. */
  addFinal(last: InputSample): boolean {
    this.recordSample(last);
    return this.offer(last, true);
  }

  private recordSample(sample: InputSample): void {
    if (!this.options.record) return;
    this.raw.push(sample.x, sample.y, sample.pressure, sample.t ?? Number.NaN);
  }

  /**
   * Recording: every sample offered, `[x, y, pressure, t, …]`, with t in ms
   * from the first sample; a sample without a time stamp gets the one before
   * it. Null when not recording or nothing came.
   */
  recorded(): number[] | null {
    if (!this.options.record || this.raw.length === 0) return null;
    const out = this.raw.slice();
    const start = Number.isFinite(out[3]) ? out[3] : 0;
    let previous = 0;
    for (let i = 3; i < out.length; i += 4) {
      const t = Number.isFinite(out[i]) ? Math.max(previous, out[i] - start) : previous;
      out[i] = t;
      previous = t;
    }
    return out;
  }

  /** How many points have been kept (a sample still provisional counts as one). */
  get length(): number {
    return (
      this.flat.length / POINT_STRIDE + (this.waiting ? 1 : 0) + (this.held.length - this.passed)
    );
  }

  /**
   * Densifying: the newest sample, `[x, y, p]`, not yet in {@link view}
   * because the curve into it depends on the next. Null when nothing waits.
   */
  get pending(): readonly number[] | null {
    return this.waiting && this.waiting.slice(0, POINT_STRIDE);
  }

  /**
   * Everything kept but not yet in {@link view}, in order, `[x, y, p, altitude]` each:
   * the sample `densify` waits on, then the samples `"centred"` smoothing
   * waits on, each where a pen-up here would place it, so lifting does not
   * move the end of the stroke (FineNotes#179). A pen-up is one more sample,
   * so it is added for the reckoning and is the tail's last point: the pen's
   * own position. Traced provisionally while writing; empty when nothing is
   * provisional.
   */
  get tail(): readonly (readonly number[])[] {
    const out: (readonly number[])[] = this.waiting ? [this.waiting] : [];
    const { held, along } = this;
    if (this.passed >= held.length) return out;
    held.push(held[held.length - 1]);
    along.push(along[along.length - 1]);
    for (let i = this.passed; i < held.length; i++) {
      const win = this.windowAt(i, true);
      const [x, y] = win >= 0 ? this.placed(i, win >> 8, win & 0xff) : [held[i][0], held[i][1]];
      out.push([x, y, held[i][2], held[i][3]]);
    }
    held.pop();
    along.pop();
    return out;
  }

  /** Put everything still provisional into the points, as the stroke's end. */
  settle(): void {
    this.flushHeld();
    this.settleWaiting();
  }

  get isEmpty(): boolean {
    return this.flat.length === 0;
  }

  /** The kept points, flat, as a copy the caller may keep; whatever is provisional is the end. */
  points(): number[] {
    const settled = this.copy();
    settled.settle();
    return settled.flat;
  }

  /** The kept points, flat, without a copy: read them now, keep nothing. */
  get view(): readonly number[] {
    return this.flat;
  }

  /**
   * The altitude of each point in {@link view}, degrees (NaN before the pen's
   * first tilt reading), without a copy: read them now, keep nothing.
   */
  get tiltView(): readonly number[] {
    return this.altitudes;
  }

  /**
   * The altitude of every point of {@link points}, degrees, as a copy; null
   * with `tilt` off or when the pen gave no tilt reading.
   */
  tilts(): number[] | null {
    if (!this.options.tilt || Number.isNaN(this.tiltFilter.current)) return null;
    const settled = this.copy();
    settled.settle();
    return settled.altitudes;
  }

  /**
   * Changes whenever points already kept are rewritten: the pen's first
   * pressure reading fills in the points before it. Whatever was drawn from
   * the old values must be drawn again.
   */
  get revision(): number {
    return this.rewrites;
  }

  /**
   * Whether a reading the pen has not given yet (its first pressure, or its
   * first tilt, where those are kept) would rewrite the points kept so far:
   * ink drawn from them now could change when it comes.
   */
  get awaitingReading(): boolean {
    const { pressureEnabled, tilt } = this.options;
    if (pressureEnabled && Number.isNaN(this.lastReading)) return true;
    return tilt === true && Number.isNaN(this.tiltFilter.current);
  }

  /**
   * The median pressure the pen actually read over the stroke, or null if
   * it read none (or pressure is off): what the next stroke assumes until
   * its own first reading comes in.
   */
  typicalPressure(): number | null {
    if (!this.options.pressureEnabled || Number.isNaN(this.lastReading)) return null;
    const readings: number[] = [];
    for (let p = 2; p < this.flat.length; p += POINT_STRIDE) readings.push(this.flat[p]);
    if (readings.length === 0) return null;
    readings.sort((a, b) => a - b);
    const mid = readings.length >> 1;
    const median =
      readings.length % 2 === 1 ? readings[mid] : (readings[mid - 1] + readings[mid]) / 2;
    // The hand's own pressure, not the pen's response to it.
    const curve = this.options.pressureCurve;
    return curve ? unshapePressure(median, curve) : median;
  }

  private offer(sample: InputSample, final: boolean): boolean {
    // Read the pressure first, even for a sample about to be dropped: the
    // pen's first real reading still fills in the points before it.
    const pressure = this.pressureFor(sample.pressure);
    const altitude = this.altitudeFor(sample, final);
    if (this.centred) return this.offerCentred(sample, pressure, altitude, final);
    const n = this.flat.length;
    if (n > 0 && !final) {
      const from = this.waiting ?? this.last;
      const dx = sample.x - (from ? from[0] : this.flat[n - POINT_STRIDE]);
      const dy = sample.y - (from ? from[1] : this.flat[n - POINT_STRIDE + 1]);
      const min = this.options.minDistance;
      if (dx * dx + dy * dy < min * min) return false;
    }
    this.take(sample.x, sample.y, pressure, altitude);
    if (final) this.settleWaiting();
    return true;
  }

  /** Keep one point: straight into the points, or through `densify`'s curve. */
  private take(x: number, y: number, pressure: number, altitude: number): void {
    if (!this.options.densify) {
      this.flat.push(x, y, pressure);
      this.altitudes.push(altitude);
      return;
    }
    const next = [x, y, pressure, altitude];
    if (!this.last) {
      this.flat.push(x, y, pressure);
      this.altitudes.push(altitude);
      this.last = next;
    } else if (!this.waiting) {
      this.waiting = next;
    } else {
      // The sample after it fixes the curve into the one waiting: fill that in.
      const minDistance = this.options.minDistance;
      fillCurve(
        this.before ?? this.last,
        this.last,
        this.waiting,
        next,
        minDistance,
        this.flat,
        this.altitudes,
      );
      this.before = this.last;
      this.last = this.waiting;
      this.waiting = next;
    }
  }

  /** Put the sample `densify` waits on into the points, as the stroke's end. */
  private settleWaiting(): void {
    const tip = this.waiting;
    if (!tip || !this.last) return;
    const { minDistance } = this.options;
    fillCurve(
      this.before ?? this.last,
      this.last,
      tip,
      tip,
      minDistance,
      this.flat,
      this.altitudes,
    );
    this.before = this.last;
    this.last = tip;
    this.waiting = null;
  }

  /**
   * `"centred"`: hold the sample (if it is far enough from the last one
   * held), then pass on every held sample whose window is now complete. The
   * first sample passes at once, unsmoothed; the pen-up ends the stroke.
   */
  private offerCentred(
    raw: InputSample,
    pressure: number,
    altitude: number,
    final: boolean,
  ): boolean {
    const held = this.held;
    const prev = held[held.length - 1];
    if (prev && !final) {
      const min = this.options.minDistance;
      const dx = raw.x - prev[0];
      const dy = raw.y - prev[1];
      if (dx * dx + dy * dy < min * min) return false;
    }
    const along = this.along;
    along.push(prev ? along[along.length - 1] + Math.hypot(raw.x - prev[0], raw.y - prev[1]) : 0);
    held.push([raw.x, raw.y, pressure, altitude]);
    if (final) {
      this.settle();
      return true;
    }
    while (this.passed < held.length) {
      const win = this.windowAt(this.passed, false);
      if (win < 0) break;
      this.passOn(this.passed, win >> 8, win & 0xff);
      this.passed++;
    }
    return true;
  }

  /**
   * How many samples before and after held sample `i` place it, packed as
   * `(back << 8) | ahead`, or -1 mid-stroke while not enough samples have
   * arrived after `i`. With `"centred"` alone the window is symmetric in
   * sample count (up to {@link CENTRED_HALF}); with `stabilize` it spans
   * `stabilize` in arc length on each side (capped at {@link MAX_CENTRED_HALF}),
   * shrinking symmetrically near the start and end so the stroke starts
   * immediately at pen-down and ends at pen-up.
   */
  private windowAt(i: number, final: boolean): number {
    const n = this.held.length;
    const baseHalf = this.options.smoothing === "centred" ? CENTRED_HALF : 0;
    const span = this.options.stabilize ?? 0;
    if (!(span > 0)) {
      const reach = Math.min(baseHalf, MAX_CENTRED_HALF, i);
      if (final) {
        const r = Math.min(reach, n - 1 - i);
        return (r << 8) | r;
      }
      return i + reach < n ? (reach << 8) | reach : -1;
    }
    if (i === 0 || (final && i === n - 1)) return 0;
    const along = this.along;
    const rSpan = final
      ? Math.min(span, along[i], along[n - 1] - along[i])
      : Math.min(span, along[i]);
    // One sample each side can only average the three, which pulls a curve
    // inward (a 4 px loop by 15%); the quadratic needs two.
    const minHalf = Math.max(baseHalf, MIN_STABILIZE_HALF);
    const minBack = Math.min(minHalf, i);
    const minAhead = final ? Math.min(minHalf, i, n - 1 - i) : Math.min(minHalf, i);
    const maxBack =
      final && n - 1 - i < CENTRED_HALF ? Math.min(i, n - 1 - i) : Math.min(i, MAX_CENTRED_HALF);
    const maxAhead = i < CENTRED_HALF ? i : MAX_CENTRED_HALF;
    let back = 0;
    while (back < maxBack && (back < minBack || along[i] - along[i - back] < rSpan)) {
      back++;
    }
    let ahead = 0;
    while (
      ahead < maxAhead &&
      i + ahead < n - 1 &&
      (ahead < minAhead || along[i + ahead] - along[i] < rSpan)
    ) {
      ahead++;
    }
    const short = ahead < minAhead || (ahead < maxAhead && along[i + ahead] - along[i] < rSpan);
    if (short && !final) return -1;
    return (back << 8) | ahead;
  }

  /** Centred: pass on every held sample, each with the widest window that fits. */
  private flushHeld(): void {
    for (; this.passed < this.held.length; this.passed++) {
      const win = this.windowAt(this.passed, true);
      if (win >= 0) this.passOn(this.passed, win >> 8, win & 0xff);
    }
  }

  /** Pass on the held sample `i`, placed from `back` samples before and `ahead` after it. */
  private passOn(i: number, back: number, ahead: number): void {
    const [x, y] = this.placed(i, back, ahead);
    this.take(x, y, this.held[i][2], this.held[i][3]);
  }

  /**
   * Where the window `[i - back, i + ahead]` places held sample `i`. With
   * stabilization off (or narrower than `"centred"`'s own window), uses the
   * fixed Savitzky-Golay weights and stays within half a
   * {@link StrokeBuilderOptions.grid} step when one is given. With
   * stabilization, fits a local quadratic in arc length so speed changes do
   * not pull the curve toward the faster side.
   */
  private placed(i: number, back: number, ahead: number): [number, number] {
    if (back === 0 || ahead === 0) return [this.held[i][0], this.held[i][1]];
    const { grid, stabilize } = this.options;
    const span = stabilize ?? 0;
    const useFixed = !(span > 0) || this.centredSubsumesSpan(i, back, ahead, span);
    if (useFixed) {
      const weights = centredWeights(back);
      let x = 0;
      let y = 0;
      let sum = 0;
      for (let j = 0; j < weights.length; j++) {
        const s = this.held[i - back + j];
        x += weights[j] * s[0];
        y += weights[j] * s[1];
        sum += weights[j];
      }
      if (!grid || grid <= 0 || span > 0) return [x / sum, y / sum];
      const [sx, sy] = this.held[i];
      return [withinStep(x / sum, sx, grid / 2), withinStep(y / sum, sy, grid / 2)];
    }
    return this.placedArcLength(i, back, ahead);
  }

  /**
   * True when whole-px `"centred"` smoothing's own window already reaches at
   * least `span` with balanced spacing, so a low stabilization setting leaves
   * that window bit-for-bit unchanged without breaking speed-change invariance.
   */
  private centredSubsumesSpan(i: number, back: number, ahead: number, span: number): boolean {
    if (
      this.options.smoothing !== "centred" ||
      back !== ahead ||
      back > CENTRED_HALF ||
      span > CENTRED_HALF * this.options.minDistance
    ) {
      return false;
    }
    if (back < 2) return true;
    const along = this.along;
    const lastStep = this.held.length - 2;
    let minStep = Infinity;
    let maxStep = 0;
    for (let k = i - back; k < i + ahead; k++) {
      const step = along[k + 1] - along[k];
      if (k === lastStep && step < this.options.minDistance) continue;
      if (step < minStep) minStep = step;
      if (step > maxStep) maxStep = step;
    }
    return maxStep <= 2.5 * minStep;
  }

  /**
   * Local quadratic fit at sample `i` in arc length over `[i - back, i + ahead]`.
   * Centred on `held[i]` to avoid cancellation at large board coordinates; falls
   * back to a linear fit with fewer than 5 samples, or the mean if degenerate.
   */
  private placedArcLength(i: number, back: number, ahead: number): [number, number] {
    const held = this.held;
    const along = this.along;
    const s0 = along[i];
    const [x0, y0] = held[i];
    const lo = i - back;
    const hi = i + ahead;
    const scale = Math.max(s0 - along[lo], along[hi] - s0);
    if (!(scale > 1e-9)) return [x0, y0];
    let m0 = 0;
    let m1 = 0;
    let m2 = 0;
    let m3 = 0;
    let m4 = 0;
    let bx0 = 0;
    let bx1 = 0;
    let bx2 = 0;
    let by0 = 0;
    let by1 = 0;
    let by2 = 0;
    for (let k = lo; k <= hi; k++) {
      const u = (along[k] - s0) / scale;
      const u2 = u * u;
      const dx = held[k][0] - x0;
      const dy = held[k][1] - y0;
      m0 += 1;
      m1 += u;
      m2 += u2;
      m3 += u2 * u;
      m4 += u2 * u2;
      bx0 += dx;
      bx1 += u * dx;
      bx2 += u2 * dx;
      by0 += dy;
      by1 += u * dy;
      by2 += u2 * dy;
    }
    if (back + ahead >= 4) {
      const c0 = m2 * m4 - m3 * m3;
      const c1 = m2 * m3 - m1 * m4;
      const c2 = m1 * m3 - m2 * m2;
      const det = m0 * c0 + m1 * c1 + m2 * c2;
      if (Math.abs(det) > 1e-12) {
        return [
          x0 + (c0 * bx0 + c1 * bx1 + c2 * bx2) / det,
          y0 + (c0 * by0 + c1 * by1 + c2 * by2) / det,
        ];
      }
    }
    const det = m0 * m2 - m1 * m1;
    if (Math.abs(det) > 1e-12) {
      return [x0 + (m2 * bx0 - m1 * bx1) / det, y0 + (m2 * by0 - m1 * by1) / det];
    }
    return [x0 + bx0 / m0, y0 + by0 / m0];
  }

  /** A builder in the same state, for settling without touching this one. */
  private copy(): StrokeBuilder {
    const copy = new StrokeBuilder(this.options);
    for (const v of this.flat) copy.flat.push(v);
    for (const v of this.altitudes) copy.altitudes.push(v);
    copy.before = this.before && [...this.before];
    copy.last = this.last && [...this.last];
    copy.waiting = this.waiting && [...this.waiting];
    copy.held = this.held.map((s) => [...s]);
    copy.along = [...this.along];
    copy.passed = this.passed;
    copy.lastReading = this.lastReading;
    copy.tiltFilter = this.tiltFilter.copy();
    copy.rewrites = this.rewrites;
    return copy;
  }

  /**
   * The altitude to store for a sample: its reading through the
   * {@link TiltFilter}, to the tenth a file keeps; the pen-up takes the one
   * before it, as a lift is no reading. The pen's first reading also fills
   * in every point before it. NaN with `tilt` off, or before any reading.
   */
  private altitudeFor(sample: InputSample, final: boolean): number {
    if (!this.options.tilt) return Number.NaN;
    const before = storedAltitude(this.tiltFilter.current);
    if (final) return before;
    const altitude = storedAltitude(this.tiltFilter.next(sample.altitude ?? Number.NaN, sample.t));
    if (Number.isNaN(before) && !Number.isNaN(altitude) && this.hasSamples()) {
      for (let i = 0; i < this.altitudes.length; i++) this.altitudes[i] = altitude;
      for (const kept of [this.before, this.last, this.waiting]) if (kept) kept[3] = altitude;
      for (const kept of this.held) kept[3] = altitude;
      this.rewrites++;
    }
    return altitude;
  }

  /** Something has been kept, provisional samples included. */
  private hasSamples(): boolean {
    return this.flat.length > 0 || this.held.length > 0 || this.waiting !== null;
  }

  /**
   * The stored pressure for a raw reading. A real reading is kept (capped
   * at 1) and remembered, and the first one also replaces the fallback on
   * every point stored before it; a missing one repeats the last reading,
   * or stores the fallback until there has been one. With pressure off,
   * always the fallback.
   */
  private pressureFor(raw: number): number {
    const { pressureEnabled, fallbackPressure, pressureCurve } = this.options;
    if (!pressureEnabled) return fallbackPressure;
    if (!(raw > 0)) return Number.isNaN(this.lastReading) ? fallbackPressure : this.lastReading;
    const capped = Math.min(raw, 1);
    const reading = pressureCurve ? shapePressure(capped, pressureCurve) : capped;
    if (Number.isNaN(this.lastReading) && (this.flat.length > 0 || this.held.length > 0)) {
      for (let p = 2; p < this.flat.length; p += POINT_STRIDE) this.flat[p] = reading;
      for (const kept of [this.before, this.last, this.waiting]) if (kept) kept[2] = reading;
      for (const kept of this.held) kept[2] = reading;
      this.rewrites++;
    }
    this.lastReading = reading;
    return reading;
  }
}

/**
 * Append the points of the centripetal Catmull-Rom curve from `b` to `c`
 * (`[x, y, p]` each), shaped by `a` before and `d` after, about `spacing`
 * apart and ending exactly on `c`; pressure runs straight from `b` to `c`.
 * With `altitudes`, each point's altitude goes there, also straight from
 * `b[3]` to `c[3]`.
 *
 * Where WebKit has no `getCoalescedEvents` (iPadOS before 18.2), a pen
 * arrives once a frame: at 60 Hz a quick letter is a few samples 5-15 px
 * apart, and the ink tracer's midpoint curves cut its corners and show its
 * jitter. Filling the samples in along a curve through them gives the
 * tracer what a Pencil reports at 240 Hz (FineNotes#1). Centripetal, because
 * that form never loops or overshoots between two samples. The points are
 * stored, so the stroke looks the same on every device.
 */
export function fillCurve(
  a: readonly number[],
  b: readonly number[],
  c: readonly number[],
  d: readonly number[],
  spacing: number,
  out: number[],
  altitudes?: number[],
): void {
  const span = Math.hypot(c[0] - b[0], c[1] - b[1]);
  const n = Math.min(MAX_FILL, Math.max(1, Math.ceil(span / Math.max(spacing, 1e-6))));
  // A missing neighbour (at the stroke's ends) is the mirror of the far point.
  const p0 = Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6 ? a : [2 * b[0] - c[0], 2 * b[1] - c[1]];
  const p3 = Math.hypot(d[0] - c[0], d[1] - c[1]) > 1e-6 ? d : [2 * c[0] - b[0], 2 * c[1] - b[1]];
  const t1 = Math.sqrt(Math.hypot(b[0] - p0[0], b[1] - p0[1]));
  const t2 = t1 + Math.sqrt(span);
  const t3 = t2 + Math.sqrt(Math.hypot(p3[0] - c[0], p3[1] - c[1]));
  for (let i = 1; i < n && span > 1e-6; i++) {
    const t = t1 + ((t2 - t1) * i) / n;
    const at = (k: number): number => {
      const a1 = ((t1 - t) / t1) * p0[k] + (t / t1) * b[k];
      const a2 = ((t2 - t) / (t2 - t1)) * b[k] + ((t - t1) / (t2 - t1)) * c[k];
      const a3 = ((t3 - t) / (t3 - t2)) * c[k] + ((t - t2) / (t3 - t2)) * p3[k];
      const b1 = ((t2 - t) / t2) * a1 + (t / t2) * a2;
      const b2 = ((t3 - t) / (t3 - t1)) * a2 + ((t - t1) / (t3 - t1)) * a3;
      return ((t2 - t) / (t2 - t1)) * b1 + ((t - t1) / (t2 - t1)) * b2;
    };
    out.push(at(0), at(1), b[2] + ((c[2] - b[2]) * i) / n);
    altitudes?.push(storedAltitude(b[3] + ((c[3] - b[3]) * i) / n));
  }
  out.push(c[0], c[1], c[2]);
  altitudes?.push(c[3]);
}
