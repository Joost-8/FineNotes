/**
 * A bow that is not part of a circle (FineNotes#556): the U and the parabola
 * people draw for a graph. The circle fit refuses them, because they turn
 * tightly at the bottom and hardly at all up the legs.
 *
 * What tells a narrow parabola from a V is not the tip, which turns as
 * sharply, but the whole: a parabola lies on the ink of one and not of the
 * other. Anything else must turn one way only, tightly nowhere but at its
 * bottom, with *both its legs curved*.
 *
 * The clean curve is a parabola where one fits (as every curve is in
 * Goodnotes), else a cubic, which also follows a U with upright legs. One
 * drawn nearly the same on both sides is made exactly so, and level or
 * upright when nearly that.
 *
 * PURE: no DOM.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface BowFit {
  /** The clean curve, its lowest point (the middle handle) the middle sample. */
  points: Pt[];
  /** RMS distance of the ink from the fitted curve, page px (before evening it). */
  rms: number;
}

/** Samples read off the ink, evenly by length. */
const SAMPLES = 64;
/** Samples on each side of the bottom of the clean curve. */
const PER_SIDE = 48;
/** Headings are read across this many samples, so the hand's tremor is not a turn. */
const HEADING_SPAN = 6;
/** The whole bow turns at least and at most this far, degrees... */
const MIN_TURN_DEG = 100;
const MAX_TURN_DEG = 250;
/** ...and never turns back by more than this on the way (an S, a wave). */
const MAX_BACK_DEG = 20;
/** Further than this share of the length from the bottom, a turn past {@link MAX_SIDE_TURN_DEG} is a corner. */
const BOTTOM_SHARE = 0.14;
const MAX_SIDE_TURN_DEG = 45;
/** Its tip turns at most this far across {@link TIP_REACH} samples either way: a V's, a 1's turns further. */
const MAX_TIP_DEG = 85;
const TIP_REACH = 3;
/**
 * Each leg stands outside its own chord by at least this share of it, on
 * average. Measured (2026-12-21): the legs of a pencilled parabola three
 * times as high as it is half wide by 0.035 and up, twice as high 0.049; of
 * 112 written V's (UJI), four in five by less.
 */
const MIN_LEG_BOW = 0.03;
/** And by this share of what a parabola's of the same turn do: a rounded L turns as far with straighter legs. */
const PARABOLA_BOW_SHARE = 0.6;
/** The shorter leg is at least this share of the longer one (else a hook, a J). */
const MIN_LEG_RATIO = 0.55;
/** The clean curve is as long as the ink, within this share: a fit that loops is none. */
const LENGTH_TOLERANCE = 0.12;
/**
 * A parabola this near the ink (RMS over the diagonal) is what was drawn, however
 * narrow. Measured (2026-12-21): pencilled parabolas up to six times as high as
 * half wide 0.005 to 0.012; V's with a tip of any radius under a quarter of
 * their half width 0.012 and up; 3 in 100 of the written V's (UJI) under it.
 */
const SURE_PARABOLA_RMS = 0.012;
/** ...if its shorter leg is at least this share of the longer (y = x² from -1 to 2 is). */
const SURE_MIN_LEG_RATIO = 0.2;
/** A parabola this near the ink is preferred to the closer cubic. */
const PARABOLA_MAX_RMS = 0.015;
/** Evening the two sides may move no point more than this share of the diagonal. */
const EVEN_MAX_SHIFT = 0.06;
/** Ends within this of level or upright with each other are put so, degrees. */
const LEVEL_DEG = 8;

const DEG = Math.PI / 180;

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function lengthOf(points: readonly Pt[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += dist(points[i - 1], points[i]);
  return total;
}

/** `count` points evenly along the polyline by length, ends included; null when it has no length. */
function evenly(points: readonly Pt[], count: number): Pt[] | null {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + dist(points[i - 1], points[i]));
  const total = at[at.length - 1];
  if (!(total > 0) || !Number.isFinite(total)) return null;
  const out: Pt[] = [];
  let i = 1;
  for (let k = 0; k < count; k++) {
    const want = (total * k) / (count - 1);
    while (i < points.length - 1 && at[i] < want) i++;
    const run = at[i] - at[i - 1];
    const f = run > 0 ? Math.min(1, (want - at[i - 1]) / run) : 0;
    const [a, b] = [points[i - 1], points[i]];
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  return out;
}

/** How far the path has turned at each heading, degrees, from 0 at the first. */
function turning(points: readonly Pt[]): number[] {
  const out = [0];
  let before: number | null = null;
  for (let i = 0; i + HEADING_SPAN < points.length; i++) {
    const [a, b] = [points[i], points[i + HEADING_SPAN]];
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    if (before !== null) {
      let d = heading - before;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      out.push(out[out.length - 1] + d / DEG);
    }
    before = heading;
  }
  return out;
}

/** The mean distance of `points` from the line `a` to `b`, over its length; positive on the left of it. */
function meanOffset(points: readonly Pt[], a: Pt, b: Pt): number {
  const len = dist(a, b);
  if (!(len > 0)) return 0;
  let sum = 0;
  for (const p of points) sum += (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  return sum / points.length / (len * len);
}

/** The least a leg of a bow turning `total` degrees stands outside its chord ({@link MIN_LEG_BOW}). */
function legBow(total: number): number {
  if (total >= 175) return MIN_LEG_BOW;
  // The parabola of that turn is `k` times as high as it is half wide.
  const k = Math.tan((total / 2) * DEG) / 2;
  return Math.max(MIN_LEG_BOW, (PARABOLA_BOW_SHARE * k) / (6 * (1 + k * k)));
}

/** The path crosses itself: a loop. */
function crosses(points: readonly Pt[]): boolean {
  const side = (a: Pt, b: Pt, p: Pt): number =>
    Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    for (let j = i + 2; j < points.length; j++) {
      const [c, d] = [points[j - 1], points[j]];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}

/** The point at `t` of the Bézier curve with control points `c` (three or four). */
function bezier(c: readonly Pt[], t: number): Pt {
  let run: readonly Pt[] = c;
  while (run.length > 1) {
    const next: Pt[] = [];
    for (let i = 1; i < run.length; i++) {
      const [a, b] = [run[i - 1], run[i]];
      next.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    run = next;
  }
  return run[0];
}

/** The slope of the same curve at `t`. */
function slope(c: readonly Pt[], t: number): Pt {
  const hodograph: Pt[] = [];
  for (let i = 1; i < c.length; i++) {
    hodograph.push({ x: c[i].x - c[i - 1].x, y: c[i].y - c[i - 1].y });
  }
  return bezier(hodograph, t);
}

/** The inner control points that bring the curve nearest `points` at the parameters `ts`; the ends stay the ink's. */
function solveControls(points: readonly Pt[], ts: readonly number[], cubic: boolean): Pt[] | null {
  const a = points[0];
  const b = points[points.length - 1];
  let [s11, s12, s22] = [0, 0, 0];
  const r1 = { x: 0, y: 0 };
  const r2 = { x: 0, y: 0 };
  for (let i = 0; i < points.length; i++) {
    const t = ts[i];
    const u = 1 - t;
    const wa = cubic ? u ** 3 : u * u;
    const wb = cubic ? t ** 3 : t * t;
    const w1 = cubic ? 3 * u * u * t : 2 * u * t;
    const w2 = cubic ? 3 * u * t * t : 0;
    const dx = points[i].x - wa * a.x - wb * b.x;
    const dy = points[i].y - wa * a.y - wb * b.y;
    s11 += w1 * w1;
    s12 += w1 * w2;
    s22 += w2 * w2;
    r1.x += w1 * dx;
    r1.y += w1 * dy;
    r2.x += w2 * dx;
    r2.y += w2 * dy;
  }
  if (!cubic) return s11 > 0 ? [a, { x: r1.x / s11, y: r1.y / s11 }, b] : null;
  const det = s11 * s22 - s12 * s12;
  if (!(Math.abs(det) > 1e-12)) return null;
  return [
    a,
    { x: (r1.x * s22 - r2.x * s12) / det, y: (r1.y * s22 - r2.y * s12) / det },
    { x: (r2.x * s11 - r1.x * s12) / det, y: (r2.y * s11 - r1.y * s12) / det },
    b,
  ];
}

/** Points along a fitted curve, to find the nearest to each sample of the ink. */
const SEARCH = 120;
/** How far past the last sample's nearest point the next one's is looked for. */
const SEARCH_AHEAD = 16;
const FIT_ROUNDS = 10;

/** The parabola (three control points) or cubic (four) nearest `points`, and its RMS distance from them. */
function fitCurve(points: readonly Pt[], cubic: boolean): { controls: Pt[]; rms: number } | null {
  let ts = points.map((_, i) => i / (points.length - 1));
  let best: { controls: Pt[]; rms: number } | null = null;
  for (let round = 0; round < FIT_ROUNDS; round++) {
    const controls = solveControls(points, ts, cubic);
    if (!controls) return best;
    const line: Pt[] = [];
    for (let k = 0; k <= SEARCH; k++) line.push(bezier(controls, k / SEARCH));
    // Each sample's nearest point, never before the last one's: the ink runs one way.
    let from = 0;
    let sum = 0;
    const next: number[] = [];
    for (const p of points) {
      let at = from;
      let near = Infinity;
      for (let k = from; k <= Math.min(SEARCH, from + SEARCH_AHEAD); k++) {
        const d = dist(p, line[k]);
        if (d < near) {
          near = d;
          at = k;
        }
      }
      from = at;
      sum += near * near;
      next.push(at / SEARCH);
    }
    const rms = Math.sqrt(sum / points.length);
    if (!best || rms < best.rms) best = { controls, rms };
    ts = next;
    ts[0] = 0;
    ts[ts.length - 1] = 1;
  }
  return best;
}

/** The turn (radians) that puts `d` level or upright when it is within {@link LEVEL_DEG} of either; else 0. */
function levelTurn(d: Pt): number {
  const quarter = Math.PI / 2;
  const angle = Math.atan2(d.y, d.x);
  const off = Math.round(angle / quarter) * quarter - angle;
  return Math.abs(off) <= LEVEL_DEG * DEG ? off : 0;
}

/**
 * Where the curve is lowest: where it runs along `along`, the way its ends
 * lie from each other when that is level or upright (a graph's vertex), else
 * half way through its turn.
 */
function bottomOf(controls: readonly Pt[]): number {
  // A parabola's own axis says it, however unlike its legs are.
  const [p0, p1, p2] = controls;
  const axis = { x: p0.x - 2 * p1.x + p2.x, y: p0.y - 2 * p1.y + p2.y };
  const start = slope(controls, 0);
  const end = slope(controls, 1);
  const la = Math.hypot(start.x, start.y) || 1;
  const lb = Math.hypot(end.x, end.y) || 1;
  let along = { x: start.x / la + end.x / lb, y: start.y / la + end.y / lb };
  const chord = {
    x: controls[controls.length - 1].x - controls[0].x,
    y: controls[controls.length - 1].y - controls[0].y,
  };
  // Upright legs cancel out: the ends' own line then says it.
  if (Math.hypot(along.x, along.y) < 0.2) along = chord;
  if (controls.length === 3) along = { x: axis.y, y: -axis.x };
  const turn = levelTurn(along);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  along = { x: along.x * c - along.y * s, y: along.x * s + along.y * c };
  let best = 0.5;
  let least = Infinity;
  for (let k = SEARCH * 0.1; k <= SEARCH * 0.9; k++) {
    const d = slope(controls, k / SEARCH);
    const across = Math.abs(d.x * along.y - d.y * along.x) / (Math.hypot(d.x, d.y) || 1);
    if (across < least) {
      least = across;
      best = k / SEARCH;
    }
  }
  return best;
}

/**
 * The mirror image of the open curve `points`, its samples matched end for
 * end, across the line half way between its ends; or, with `along`, across
 * the line square to that where the image is nearest the curve.
 */
export function mirrorImage(points: readonly Pt[], along?: Pt): Pt[] {
  const [a, b] = [points[0], points[points.length - 1]];
  const way = along ?? { x: b.x - a.x, y: b.y - a.y };
  const len = Math.hypot(way.x, way.y);
  if (!(len > 0)) return points.map((p) => ({ ...p }));
  const u = { x: way.x / len, y: way.y / len };
  const at = (p: Pt): number => p.x * u.x + p.y * u.y;
  const middle = along
    ? points.reduce((sum, p) => sum + at(p), 0) / points.length
    : (at(a) + at(b)) / 2;
  return points.map((_, i) => {
    const q = points[points.length - 1 - i];
    const off = 2 * (at(q) - middle);
    return { x: q.x - off * u.x, y: q.y - off * u.y };
  });
}

/** The curve made the same on both sides: each point half way to its {@link mirrorImage}. */
export function evenSides(points: readonly Pt[], along?: Pt): Pt[] {
  return mirrorImage(points, along).map((q, i) => ({
    x: (points[i].x + q.x) / 2,
    y: (points[i].y + q.y) / 2,
  }));
}

/**
 * Evened when that hardly moves it: across the upright or the level when its
 * ends nearly lie so (one end drawn a little higher is the hand's, and turning
 * the curve to level them would carry it off the ink).
 */
function tidied(points: readonly Pt[], diag: number): Pt[] {
  const [a, b] = [points[0], points[points.length - 1]];
  const chord = { x: b.x - a.x, y: b.y - a.y };
  const turn = levelTurn(chord);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const even = evenSides(points, { x: chord.x * c - chord.y * s, y: chord.x * s + chord.y * c });
  if (even.some((p, i) => dist(p, points[i]) > EVEN_MAX_SHIFT * diag)) return [...points];
  return even;
}

/** Not a parabola: the ink is still a bow when it has no corner and both its legs curve and are of a length. */
function isBow(
  ink: readonly Pt[],
  turned: readonly number[],
  ratio: number,
  bottom: number,
): boolean {
  const total = turned[turned.length - 1];
  if (ratio < MIN_LEG_RATIO) return false;
  for (let i = TIP_REACH; i + TIP_REACH <= SAMPLES; i++) {
    const [a, m, b] = [ink[i - TIP_REACH], ink[i], ink[i + TIP_REACH]];
    const cross = (m.x - a.x) * (b.y - m.y) - (m.y - a.y) * (b.x - m.x);
    const dot = (m.x - a.x) * (b.x - m.x) + (m.y - a.y) * (b.y - m.y);
    if (Math.abs(Math.atan2(cross, dot)) > MAX_TIP_DEG * DEG) return false;
  }
  const window = 4;
  for (let i = 0; i + window < turned.length; i++) {
    const at = i + (window + HEADING_SPAN) / 2;
    if (Math.abs(at - bottom) <= BOTTOM_SHARE * SAMPLES + window) continue;
    if (Math.abs(turned[i + window] - turned[i]) > MAX_SIDE_TURN_DEG) return false;
  }
  // The outside of a leg is on the side the whole turns away from.
  return [ink.slice(0, bottom + 1), ink.slice(bottom)].every(
    (leg) =>
      -Math.sign(total) * meanOffset(leg, leg[0], leg[leg.length - 1]) >= legBow(Math.abs(total)),
  );
}

/** The bow the ink `drawn` is, or null when it is something else. `diag` is its box's diagonal. */
export function fitBow(drawn: readonly Pt[], diag: number): BowFit | null {
  const ink = evenly(drawn, SAMPLES + 1);
  if (!ink || !(diag > 0)) return null;
  const turned = turning(ink);
  const total = turned[turned.length - 1];
  const way = Math.sign(total);
  if (Math.abs(total) < MIN_TURN_DEG || Math.abs(total) > MAX_TURN_DEG) return null;
  let most = 0;
  for (const t of turned) {
    most = Math.max(most, t * way);
    if (most - t * way > MAX_BACK_DEG) return null;
  }

  // Its bottom in the ink: the middle of the middle third of its turn.
  const third = total / 3;
  const enter = turned.findIndex((t) => t * way >= third * way);
  const leave = turned.findIndex((t) => t * way >= 2 * third * way);
  const bottom = Math.round((enter + leave + HEADING_SPAN) / 2);
  const legs = [dist(ink[0], ink[bottom]), dist(ink[bottom], ink[SAMPLES])];
  const ratio = Math.min(...legs) / Math.max(...legs);

  const parabola = fitCurve(ink, false);
  const sure =
    !!parabola && parabola.rms <= SURE_PARABOLA_RMS * diag && ratio >= SURE_MIN_LEG_RATIO;
  if (!sure && !isBow(ink, turned, ratio, bottom)) return null;
  if (crosses(ink)) return null;
  const fit = parabola && parabola.rms <= PARABOLA_MAX_RMS * diag ? parabola : fitCurve(ink, true);
  if (!fit) return null;
  const low = bottomOf(fit.controls);
  const points: Pt[] = [];
  for (let i = 0; i <= 2 * PER_SIDE; i++) {
    const t = i <= PER_SIDE ? (low * i) / PER_SIDE : low + ((1 - low) * (i - PER_SIDE)) / PER_SIDE;
    points.push(bezier(fit.controls, t));
  }
  const drawnLength = lengthOf(ink);
  if (Math.abs(lengthOf(points) - drawnLength) > LENGTH_TOLERANCE * drawnLength) return null;
  return { points: tidied(points, diag), rms: fit.rms };
}
