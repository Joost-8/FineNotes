/**
 * The pen's predicted samples as a short tail ahead of the stroke in
 * progress (FineNotes#287, an experiment for Android, off by default).
 *
 * Android's WebView shows ink a frame or two after FineNotes draws it; the
 * compositor's share is out of any page's reach. Chromium predicts where the
 * pen is going (`PointerEvent.getPredictedEvents`), and drawing a little of
 * that hides part of the delay. The iPad taught the risk (`freehand.ts`):
 * WebKit's guesses reached 40-50 px ahead and drew hooks at every turn. So
 * the tail is short, follows the pen's heading, and stops where a guess
 * turns away. It is drawn on the wet layer only, redrawn every frame, and
 * never becomes part of the stroke.
 *
 * Pure: points in, points out.
 */

/** The longest tail, in screen px along the path. Tune here. */
export const PREDICT_MAX_PX = 6;
/** The furthest a predicted sample may lie ahead of the last real one, ms. */
export const PREDICT_MAX_MS = 12;
/** A predicted step turning more than this from the pen's heading ends the tail, degrees. */
export const PREDICT_MAX_TURN_DEG = 25;
/** The pen's heading is read over at least this much of the stroke, screen px. */
export const PREDICT_HEADING_PX = 1;

export interface PredictedPoint {
  x: number;
  y: number;
  /** The sample's time stamp, ms; undefined when the browser gave none. */
  t?: number;
}

export interface TailLimits {
  /** The longest tail, in the points' own units. */
  maxLength: number;
  /** The shortest stretch of the stroke the heading is read over, same units. */
  headingGap: number;
  /** How far ahead of the last real sample a prediction may lie, ms. */
  maxAheadMs: number;
  /** The sharpest turn from the heading a predicted step may make, degrees. */
  maxTurnDeg: number;
}

/**
 * The tail to draw after the stroke, as flat `[x, y, …]` (the stroke's last
 * point not included). `back` is the stroke as drawn, flat `[x, y, …]`, its
 * last pair the anchor the tail starts from; `anchorT` is that sample's time.
 * Empty when the stroke has no heading yet, or the first guess turns away.
 */
export function predictedTail(
  back: readonly number[],
  predicted: readonly PredictedPoint[],
  anchorT: number | undefined,
  limits: TailLimits,
): number[] {
  const out: number[] = [];
  const n = back.length - (back.length % 2);
  if (n < 4 || predicted.length === 0 || !(limits.maxLength > 0)) return out;
  const ax = back[n - 2];
  const ay = back[n - 1];
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return out;
  // The heading: from the latest point at least `headingGap` back.
  let hx = 0;
  let hy = 0;
  let hl = 0;
  for (let i = n - 4; i >= 0; i -= 2) {
    hx = ax - back[i];
    hy = ay - back[i + 1];
    hl = Math.hypot(hx, hy);
    if (hl >= limits.headingGap) break;
  }
  if (!(hl > 0) || !Number.isFinite(hl)) return out;
  const cosMax = Math.cos((limits.maxTurnDeg * Math.PI) / 180);
  let px = ax;
  let py = ay;
  let left = limits.maxLength;
  for (const p of predicted) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) break;
    if (p.t !== undefined && anchorT !== undefined && p.t - anchorT > limits.maxAheadMs) break;
    const dx = p.x - px;
    const dy = p.y - py;
    const d = Math.hypot(dx, dy);
    if (d === 0) continue;
    if ((dx * hx + dy * hy) / (d * hl) < cosMax) break;
    if (d >= left) {
      out.push(px + (dx * left) / d, py + (dy * left) / d);
      break;
    }
    out.push(p.x, p.y);
    left -= d;
    px = p.x;
    py = p.y;
  }
  return out;
}

/**
 * The pen's latest predicted samples, kept between a move and the frame
 * that draws it. The surface sets them at each pen move and clears them when
 * the stroke ends; `tail` maps them into the page and cuts them.
 */
export class PenPrediction {
  private samples: readonly PredictedPoint[] = [];
  private at: number | undefined;
  // For the debug overlay, running averages over moves and frames: how far
  // ahead the browser's last guess lies (ms), the share of frames that drew
  // a tail, and its length when drawn (screen px).
  private moves = 0;
  private aheadMs = Number.NaN;
  private drawnShare = 0;
  private drawnPx = 0;

  /** The guesses of one move (surface space), and that move's time. */
  set(samples: readonly PredictedPoint[], at: number): void {
    this.samples = samples;
    this.at = at;
    this.moves++;
    const last = samples[samples.length - 1]?.t;
    if (last !== undefined) this.aheadMs = average(this.aheadMs, last - at);
  }

  /** Whether any predicted samples are waiting to be drawn. */
  get hasSamples(): boolean {
    return this.samples.length > 0;
  }

  /** Forget the guesses (a stroke ended or a new press began); the overlay's figures stay. */
  clear(): void {
    this.samples = [];
    this.at = undefined;
  }

  /**
   * The overlay's figure, `pred=<share of frames with a tail>% <its mean
   * length>px +<how far ahead the guesses reach>ms`; empty until a pen move
   * brought guesses, so with the setting off the overlay is as it was.
   */
  hud(): string {
    if (this.moves === 0) return "";
    const ahead = Number.isFinite(this.aheadMs) ? Math.round(this.aheadMs) : "?";
    const share = Math.round(this.drawnShare * 100);
    return `pred=${share}% ${this.drawnPx.toFixed(1)}px +${ahead}ms`;
  }

  /**
   * The tail after `back` (page space, flat `[x, y, …]`), or nothing.
   * `toPage` maps a guess into the page; `pagePx` is a screen px in page px
   * at the current zoom.
   */
  tail(
    back: readonly number[],
    toPage: (at: PredictedPoint) => { x: number; y: number },
    pagePx: number,
  ): number[] {
    if (this.samples.length === 0) return [];
    const guesses = this.samples.map((s) => ({ ...toPage(s), t: s.t }));
    const out = predictedTail(back, guesses, this.at, {
      maxLength: PREDICT_MAX_PX * pagePx,
      headingGap: PREDICT_HEADING_PX * pagePx,
      maxAheadMs: PREDICT_MAX_MS,
      maxTurnDeg: PREDICT_MAX_TURN_DEG,
    });
    this.drawnShare += (Number(out.length > 0) - this.drawnShare) * HUD_WEIGHT;
    if (out.length > 0) {
      const n = back.length - (back.length % 2);
      const px = pathLength(back[n - 2], back[n - 1], out) / (pagePx > 0 ? pagePx : 1);
      this.drawnPx = average(this.drawnPx || Number.NaN, px);
    }
    return out;
  }
}

/** The weight of the newest reading in the overlay's running averages. */
const HUD_WEIGHT = 0.1;

/** A running average; NaN (no reading yet) takes the first value. */
function average(mean: number, value: number): number {
  return Number.isFinite(mean) ? mean + (value - mean) * HUD_WEIGHT : value;
}

/** The length of the path from (x, y) through the flat `pts`. */
function pathLength(x: number, y: number, pts: readonly number[]): number {
  let length = 0;
  for (let i = 0; i + 1 < pts.length; i += 2) {
    length += Math.hypot(pts[i] - x, pts[i + 1] - y);
    x = pts[i];
    y = pts[i + 1];
  }
  return length;
}
