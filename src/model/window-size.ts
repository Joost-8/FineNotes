/**
 * How a window is sized by its corner: under the hand it follows, and gives
 * way a little past its limits; let go of, it comes to rest within them, and
 * takes its automatic width or height when it is near it. Its top left stays.
 *
 * PURE: no DOM. `view/corner-grip.ts` is the line at the corner,
 * `view/floating-window.ts` the windows that have it.
 */

import { type WindowPlace, WINDOW_MARGIN, clampPlace } from "./calculator-store";

export interface WindowExtent {
  w: number;
  h: number;
}

/** Past a limit a size follows the hand by this share. */
export const RUBBER = 0.25;
/** This near the automatic size, px, a size given by hand is that one. */
export const NEAR = 14;

/** `v`, giving way a little past `least` and `most`. */
export function rubber(v: number, least: number, most: number): number {
  if (v < least) return least - (least - v) * RUBBER;
  if (v > most) return most + (v - most) * RUBBER;
  return v;
}

/** The most a window standing at `place` may be sized to: as far as the view's edge. */
function mostAt(place: WindowPlace, bounds: WindowExtent, least: WindowExtent): WindowExtent {
  return {
    w: Math.max(least.w, bounds.w - place.x - WINDOW_MARGIN),
    h: Math.max(least.h, bounds.h - place.y - WINDOW_MARGIN),
  };
}

/** The place while a hand has the corner; `start` is the place it began from, (`dx`, `dy`) its travel since. */
export function sizingPlace(
  start: WindowPlace,
  dx: number,
  dy: number,
  bounds: WindowExtent,
  min: WindowExtent,
): WindowPlace {
  // A view smaller than the least size may show the window smaller than that.
  const least = { w: Math.min(min.w, start.w), h: Math.min(min.h, start.h) };
  const most = mostAt(start, bounds, least);
  return {
    ...start,
    w: rubber(start.w + dx, least.w, most.w),
    h: rubber(start.h + dy, least.h, most.h),
  };
}

/** Where a window let go of by its corner comes to rest; `auto` is its automatic size. */
export function settledPlace(
  place: WindowPlace,
  auto: WindowExtent,
  bounds: WindowExtent,
  min: WindowExtent,
): WindowPlace {
  const most = mostAt(place, bounds, min);
  const near = (v: number, to: number): number => (Math.abs(v - to) < NEAR ? to : v);
  const next = {
    ...place,
    w: Math.min(near(place.w, auto.w), most.w),
    h: Math.min(near(place.h, auto.h), most.h),
  };
  return clampPlace(next, bounds, min);
}
