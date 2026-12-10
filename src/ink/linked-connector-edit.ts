/**
 * Interactive midpoint pill handles and collinear/parallel-run snapping for
 * linked block-diagram connectors (`ShapeConnector`).
 *
 * Reuses FineNotes' standalone elbow sliding (`slideRun` + `tidyElbow` from
 * `connector-edit.ts`) while strictly preserving each shape's outward exit
 * and inward entry normals so connectors never run sideways along a box edge.
 *
 * PURE: no DOM, no Obsidian.
 */

import type { ConnectorSide } from "../model/document";
import { type Pt, slideRun, tidyElbow } from "./connector-edit";
import { CONNECTOR_STUB, sideNormal } from "./connector-route";

const SAME = 0.05;
/** Minimum outward stub length (page px) kept when sliding a run adjacent to a shape anchor. */
const MIN_SLIDE_STUB = 4;
/** Minimum screen length (px) for a run to show a slide pill clear of stubs and arrowheads. */
const MIN_PILL_RUN_PX = 28;
/** Maximum persisted bend coordinates (matches `readConnectorBends` in `model/connectors.ts`). */
const MAX_BEND_COORDS = 24;

export interface LinkedConnectorPill {
  /** Segment index `0..knots.length - 2`. */
  run: number;
  /** Segment midpoint, page px. */
  at: Pt;
  /** True for a vertical run (upright pill, slides left/right); false for horizontal (slides up/down). */
  upright: boolean;
}

export interface ParallelSnapTargets {
  xs: number[];
  ys: number[];
}

export interface LinkedConnectorSlideResult {
  /** Full routed polyline `[x, y, …]` including both anchors. */
  route: number[];
  /** Interior bends `[x, y, …]` to persist on `ShapeConnector.bends`, or `undefined` if straight. */
  bends: number[] | undefined;
  /** Active snap guide if the dragged run snapped to a collinear or parallel run. */
  snapped: { axis: "x" | "y"; at: number } | null;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function toKnots(route: readonly number[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < route.length; i += 2) {
    out.push({ x: route[i], y: route[i + 1] });
  }
  return out;
}

function isHorizontal(a: Pt, b: Pt): boolean {
  return Math.abs(a.y - b.y) <= Math.abs(a.x - b.x);
}

/**
 * Midpoint pills for draggable runs of a linked connector route:
 * every run long enough on screen (`>= 28px`, or the sole run of a straight
 * 1-run connector) gets a pill, while short outward stubs stay uncluttered.
 */
export function linkedConnectorPills(
  route: readonly number[],
  unitScale = 1,
): LinkedConnectorPill[] {
  const knots = toKnots(route);
  const runs = knots.length - 1;
  if (runs < 1) return [];

  const out: LinkedConnectorPill[] = [];
  for (let r = 0; r < runs; r++) {
    const a = knots[r];
    const b = knots[r + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1) continue;
    if (runs > 1 && len * unitScale < MIN_PILL_RUN_PX) continue;
    const horiz = isHorizontal(a, b);
    out.push({
      run: r,
      at: { x: round2((a.x + b.x) / 2), y: round2((a.y + b.y) / 2) },
      upright: !horiz,
    });
  }
  return out;
}

/** Collect `x` (vertical runs) and `y` (horizontal runs) from other connectors on the page. */
export function collectParallelSnapTargets(
  routes: readonly (readonly number[])[],
): ParallelSnapTargets {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const route of routes) {
    const knots = toKnots(route);
    for (let r = 0; r + 1 < knots.length; r++) {
      const a = knots[r];
      const b = knots[r + 1];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1) continue;
      if (Math.abs(a.y - b.y) <= SAME) ys.push(a.y);
      else if (Math.abs(a.x - b.x) <= SAME) xs.push(a.x);
    }
  }
  return { xs, ys };
}

/**
 * Slide segment `run` of a linked connector orthogonally towards `to`,
 * preserving outward exit / inward entry normals on both shapes and snapping
 * within `snapThreshold` page px to:
 * 1. Collinear runs / anchors on the same connector (collapsing a slight bend into one straight line),
 * 2. Parallel runs on other connectors on the same page.
 */
export function slideLinkedConnectorRun(
  route: readonly number[],
  run: number,
  to: Pt,
  snapTargets: ParallelSnapTargets,
  snapThreshold: number,
  fromSide: ConnectorSide,
  toSide: ConnectorSide,
  stub = CONNECTOR_STUB,
): LinkedConnectorSlideResult | null {
  const knots = toKnots(route);
  const runs = knots.length - 1;
  if (run < 0 || run >= runs || !Number.isFinite(to.x + to.y)) return null;

  const a = knots[run];
  const b = knots[run + 1];
  const horiz = isHorizontal(a, b);
  const startPt = knots[0];
  const endPt = knots[knots.length - 1];
  const nA = sideNormal(fromSide);
  const nB = sideNormal(toSide);

  // Can this connector collapse cleanly into a valid straight 2-knot line along `horiz`?
  const straightAxis: number | null = horiz
    ? Math.abs(startPt.y - endPt.y) <= SAME &&
      (endPt.x - startPt.x) * nA.x > 0 &&
      (startPt.x - endPt.x) * nB.x > 0
      ? startPt.y
      : null
    : Math.abs(startPt.x - endPt.x) <= SAME &&
        (endPt.y - startPt.y) * nA.y > 0 &&
        (startPt.y - endPt.y) * nB.y > 0
      ? startPt.x
      : null;

  // Clamp coordinates so adjacent exit/entry segments stay >= MIN_SLIDE_STUB outward along shape normals.
  let minCoord = -Infinity;
  let maxCoord = Infinity;
  const touchesStartStub = (runs >= 3 && run === 1) || (runs === 2 && run === 1);
  const touchesEndStub = (runs >= 3 && run === runs - 2) || (runs === 2 && run === 0);
  if (touchesStartStub) {
    const n = horiz ? nA.y : nA.x;
    const anchor = horiz ? startPt.y : startPt.x;
    if (n > 0) minCoord = Math.max(minCoord, anchor + MIN_SLIDE_STUB);
    else if (n < 0) maxCoord = Math.min(maxCoord, anchor - MIN_SLIDE_STUB);
  }
  if (touchesEndStub) {
    const n = horiz ? nB.y : nB.x;
    const anchor = horiz ? endPt.y : endPt.x;
    if (n > 0) minCoord = Math.max(minCoord, anchor + MIN_SLIDE_STUB);
    else if (n < 0) maxCoord = Math.min(maxCoord, anchor - MIN_SLIDE_STUB);
  }
  const inBounds = (c: number): boolean =>
    (minCoord <= maxCoord ? c >= minCoord && c <= maxCoord : true) ||
    (straightAxis !== null && Math.abs(c - straightAxis) <= SAME);

  const candidates: number[] = [];
  for (let i = 0; i < knots.length; i++) {
    if (i === run || i === run + 1) continue;
    const c = horiz ? knots[i].y : knots[i].x;
    if (inBounds(c)) candidates.push(c);
  }
  // Allow an end run (or straight 1-run) to snap cleanly back onto its own anchor's axis.
  if (run === 0) candidates.push(horiz ? startPt.y : startPt.x);
  if (run === runs - 1) candidates.push(horiz ? endPt.y : endPt.x);
  if (straightAxis !== null) candidates.push(straightAxis);
  for (const v of horiz ? snapTargets.ys : snapTargets.xs) {
    if (inBounds(v)) candidates.push(v);
  }

  let targetCoord = horiz ? to.y : to.x;
  let snapped: { axis: "x" | "y"; at: number } | null = null;
  let bestDist = snapThreshold;
  for (const c of candidates) {
    const d = Math.abs(targetCoord - c);
    if (d <= bestDist) {
      bestDist = d;
      targetCoord = c;
      snapped = { axis: horiz ? "y" : "x", at: c };
    }
  }
  const snappedStraight =
    snapped !== null && straightAxis !== null && Math.abs(snapped.at - straightAxis) <= SAME;
  if (!snappedStraight && minCoord <= maxCoord) {
    targetCoord = Math.max(minCoord, Math.min(maxCoord, targetCoord));
  }

  const p: Pt = horiz
    ? { x: round2(to.x), y: round2(targetCoord) }
    : { x: round2(targetCoord), y: round2(to.y) };

  let next: Pt[];
  if (runs >= 3 && run > 0 && run < runs - 1) {
    // Interior run: pure orthogonal slide without touching either shape's exit/entry segment.
    next = slideRun(knots, run, p);
  } else if (runs === 1) {
    // Straight 1-run connector: if slid off-axis, insert clean outward stubs at both ends.
    const offAxis = horiz ? Math.abs(p.y - startPt.y) : Math.abs(p.x - startPt.x);
    if (offAxis <= SAME) {
      next = [startPt, endPt];
    } else {
      const halfSpan = Math.max(
        MIN_SLIDE_STUB,
        Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y) / 3,
      );
      const s = Math.min(stub, halfSpan);
      const sA = { x: startPt.x + nA.x * s, y: startPt.y + nA.y * s };
      const sB = { x: endPt.x + nB.x * s, y: endPt.y + nB.y * s };
      next = horiz
        ? [startPt, sA, { x: sA.x, y: p.y }, { x: sB.x, y: p.y }, sB, endPt]
        : [startPt, sA, { x: p.x, y: sA.y }, { x: p.x, y: sB.y }, sB, endPt];
    }
  } else if (run === 0) {
    // Start end run (on 2+ run route): keep a clean outward stub from `startPt` before turning sideways.
    const k1 = knots[1];
    const offAxis = horiz ? Math.abs(p.y - startPt.y) : Math.abs(p.x - startPt.x);
    if (offAxis <= SAME) {
      next = knots.slice();
    } else {
      const s = Math.min(
        stub,
        Math.max(MIN_SLIDE_STUB, Math.hypot(k1.x - startPt.x, k1.y - startPt.y) / 2),
      );
      const sA = { x: startPt.x + nA.x * s, y: startPt.y + nA.y * s };
      const movedK1 = horiz ? { x: k1.x, y: p.y } : { x: p.x, y: k1.y };
      const turnA = horiz ? { x: sA.x, y: p.y } : { x: p.x, y: sA.y };
      next = [startPt, sA, turnA, movedK1, ...knots.slice(2)];
    }
  } else {
    // End run into `endPt` (on 2+ run route): keep a clean outward stub into `endPt` so arrowhead stays perpendicular.
    const prev = knots[runs - 1];
    const offAxis = horiz ? Math.abs(p.y - endPt.y) : Math.abs(p.x - endPt.x);
    if (offAxis <= SAME) {
      next = knots.slice();
    } else {
      const s = Math.min(
        stub,
        Math.max(MIN_SLIDE_STUB, Math.hypot(endPt.x - prev.x, endPt.y - prev.y) / 2),
      );
      const sB = { x: endPt.x + nB.x * s, y: endPt.y + nB.y * s };
      const movedPrev = horiz ? { x: prev.x, y: p.y } : { x: p.x, y: prev.y };
      const turnB = horiz ? { x: sB.x, y: p.y } : { x: p.x, y: sB.y };
      next = [...knots.slice(0, runs - 1), movedPrev, turnB, sB, endPt];
    }
  }

  const slid = tidyElbow(next);
  if (slid.length < 2) return null;
  // Match `routeWithBends` normal check so wet preview and committed route never diverge.
  const first = slid[1];
  const prevLast = slid[slid.length - 2];
  if ((first.x - slid[0].x) * nA.x + (first.y - slid[0].y) * nA.y <= 0) return null;
  if (
    (prevLast.x - slid[slid.length - 1].x) * nB.x + (prevLast.y - slid[slid.length - 1].y) * nB.y <=
    0
  ) {
    return null;
  }

  const outRoute: number[] = [];
  for (const pt of slid) outRoute.push(round2(pt.x), round2(pt.y));

  const bends: number[] = [];
  for (let i = 1; i + 1 < slid.length; i++) bends.push(round2(slid[i].x), round2(slid[i].y));
  if (bends.length > MAX_BEND_COORDS) return null;

  return {
    route: outRoute,
    bends: bends.length >= 2 ? bends : undefined,
    snapped,
  };
}
