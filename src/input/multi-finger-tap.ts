/**
 * Double taps with two or three fingers: undo and redo, as in GoodNotes.
 *
 * Every finger that touches the page is watched here, the third included
 * (the scroll gesture takes at most two, `finger-gesture.ts`). A touch group
 * runs from the first finger landing to the last lifting. It is a tap when it
 * was short and no finger slid; a pen landing voids it. Its size is the most
 * fingers that were down at once. Two taps of the same size, close in time
 * and place, make a double tap; the second tap then starts afresh, so a
 * triple tap is one double tap and a stray single, never two. Where a single
 * tap does something (discussion #522, `TapMode`) a sure tap is told by itself:
 * at once, or after the wait for a second when a double tap does something
 * else. A doubtful one (`sure`) counts only as half of a double tap, so a
 * resting hand, a small pinch or a gesture of the system's never acts by itself.
 *
 * A finger the browser cancels counts as lifted. On Android the system claims
 * three-finger touches for its own gestures (a three-finger screenshot swipe,
 * on Lenovo and others) and the page sees them cancelled at once, before any
 * lift; voiding the group on a cancel made the three-finger tap never work
 * there. A cancel still has to pass the tap's own checks: on the iPad,
 * WebKit's long press cancels a finger only after a hold far longer than a tap.
 *
 * PURE: no DOM. Positions are client px, times are event timestamps (ms).
 */

import { PALM_CONTACT_PX } from "./finger-hold";
import type { TapMode } from "./finger-tap-action";

/** A tap lasts at most this long, first finger down to last finger up. */
export const MULTI_TAP_MAX_MS = 300;

/** A finger that slides further than this (screen px) makes the group a scroll, not a tap. */
export const MULTI_TAP_SLOP_PX = 24;

/** With one tap enough: a finger that moved further than this (screen px) may be a small pinch or scroll. */
export const SURE_TAP_SLOP_PX = 8;

/** With one tap enough: fingers this soon after the pen (ms) may be the writing hand settling. */
export const SURE_TAP_PEN_QUIET_MS = 600;

/** The second tap must land within this long of the first one lifting. */
export const DOUBLE_TAP_GAP_MS = 350;

/** The second tap's centre must lie within this distance (screen px) of the first's. */
export const DOUBLE_TAP_DISTANCE_PX = 120;

/**
 * A group still open this long after it began is abandoned: a finger whose
 * lift never arrived must not hold every later touch in a group that can
 * never end.
 */
export const STALE_GROUP_MS = 2000;

/** Why a group of two or more fingers was, or was not, a tap. */
export type TapOutcome = "tap" | "double" | "slow" | "slid" | "pen" | "stale";

/** One finished group of two or more fingers, for the debug overlay. */
export interface TapReport {
  fingers: number;
  /** First finger down to last finger up (or to when it was abandoned), ms. */
  ms: number;
  outcome: TapOutcome;
  /** Some finger ended in a cancel rather than a lift. */
  cancelled: boolean;
}

interface Touch {
  x0: number;
  y0: number;
}

interface Group {
  start: number;
  /** The fingers still down. */
  down: Map<number, Touch>;
  /** Where each finger landed, for the group's centre. */
  landed: Touch[];
  /** The most fingers down at once. */
  peak: number;
  slid: boolean;
  pen: boolean;
  cancelled: boolean;
  /** The furthest any finger moved, screen px. */
  drift: number;
  /** The widest contact any finger reported, CSS px. */
  contact: number;
}

interface Tap {
  fingers: number;
  /** Meant as a tap beyond doubt, so with one tap enough it needs no second. */
  sure: boolean;
  start: number;
  end: number;
  x: number;
  y: number;
}

export class MultiFingerTap {
  private group: Group | null = null;
  /** The last finished tap, waiting for its partner. */
  private last: Tap | null = null;
  /** `last` is a single tap that counts unless a second follows: calls off its timer. */
  private waiting: (() => void) | null = null;

  constructor(
    /** A tap (`count` 1) or a double tap (2) with this many fingers (2 or more) was made. */
    private readonly onTap: (fingers: number, count: 1 | 2) => void,
    /** Every finished group of two or more fingers, and what it was. */
    private readonly onReport?: (report: TapReport) => void,
    /** Which taps count for this many fingers, read live (discussion #522). */
    private readonly mode: (fingers: number) => TapMode = () => "double",
    /** When a pen last touched the glass, on the fingers' clock; `null` before the first. */
    private readonly lastPenAt: () => number | null = () => null,
    /** Run `fn` after `ms`; the answer calls it off. */
    private readonly later: (fn: () => void, ms: number) => () => void = () => () => undefined,
  ) {}

  /** A finger landed, `contact` CSS px wide (0 unknown). */
  down(id: number, x: number, y: number, t: number, contact = 0): void {
    if (this.group && t - this.group.start > STALE_GROUP_MS) this.abandon(t);
    if (!this.group) {
      this.group = {
        start: t,
        down: new Map(),
        landed: [],
        peak: 0,
        slid: false,
        pen: false,
        cancelled: false,
        drift: 0,
        contact: 0,
      };
    }
    const group = this.group;
    const touch = { x0: x, y0: y };
    group.down.set(id, touch);
    group.landed.push(touch);
    group.peak = Math.max(group.peak, group.down.size);
    group.contact = Math.max(group.contact, contact);
  }

  /** A finger moved; a slide past the slop makes the group a scroll. */
  move(id: number, x: number, y: number): void {
    const group = this.group;
    const touch = group?.down.get(id);
    if (!group || !touch) return;
    group.drift = Math.max(group.drift, Math.hypot(x - touch.x0, y - touch.y0));
    if (group.drift > MULTI_TAP_SLOP_PX) {
      group.slid = true;
      this.release();
      this.last = null;
    }
  }

  /** A finger lifted. The last one to lift ends the group. */
  up(id: number, t: number): void {
    const group = this.group;
    if (!group?.down.delete(id) || group.down.size > 0) return;
    this.group = null;
    const ms = t - group.start;
    const outcome: TapOutcome = group.pen
      ? "pen"
      : group.slid
        ? "slid"
        : ms > MULTI_TAP_MAX_MS
          ? "slow"
          : "tap";
    const paired = this.settle(outcome === "tap" ? finish(group, t, this.sure(group)) : null);
    this.report(group, ms, paired ? "double" : outcome);
  }

  /** The browser cancelled a finger: it counts as lifted (see the top of the file). */
  cancel(id: number, t: number): void {
    if (this.group?.down.has(id)) this.group.cancelled = true;
    this.up(id, t);
  }

  /**
   * A pen landed: the group is void, and so is a doubtful tap waiting for its partner.
   * The group's fingers are still followed until they lift, so a late finger
   * cannot start a fresh group of its own.
   */
  penDown(): void {
    if (this.group) this.group.pen = true;
    // A sure tap that waited counts: the pen came to use the tool it took.
    this.release();
    this.stop();
  }

  /** Forget a tap still waiting for its partner. */
  stop(): void {
    this.waiting?.();
    this.waiting = null;
    this.last = null;
  }

  /** No second tap came: the waiting one was a single tap. */
  private release(): void {
    const tap = this.last;
    if (!this.waiting || !tap) return;
    this.stop();
    this.onTap(tap.fingers, 1);
  }

  /**
   * Whether a tap is one beyond doubt: two or three fingers that hardly
   * moved, none taken by the system, none as wide as a palm, and not just
   * after the pen.
   */
  private sure(group: Group): boolean {
    const pen = this.lastPenAt();
    return (
      group.peak <= 3 &&
      !group.cancelled &&
      group.drift <= SURE_TAP_SLOP_PX &&
      group.contact <= PALM_CONTACT_PX &&
      (pen === null || group.start - pen >= SURE_TAP_PEN_QUIET_MS)
    );
  }

  /** Drop a group whose last lift never came. */
  private abandon(t: number): void {
    const group = this.group;
    if (!group) return;
    this.group = null;
    this.stop();
    this.report(group, t - group.start, "stale");
  }

  private report(group: Group, ms: number, outcome: TapOutcome): void {
    if (group.peak < 2) return;
    this.onReport?.({ fingers: group.peak, ms, outcome, cancelled: group.cancelled });
  }

  /**
   * A tap ended (or a group that was not one): pair it with the last, or keep
   * it. Returns whether it completed a double tap.
   */
  private settle(tap: Tap | null): boolean {
    const last = this.last;
    const paired =
      tap !== null &&
      last !== null &&
      last.fingers === tap.fingers &&
      tap.start - last.end <= DOUBLE_TAP_GAP_MS &&
      Math.hypot(tap.x - last.x, tap.y - last.y) <= DOUBLE_TAP_DISTANCE_PX;
    if (!paired) this.release();
    this.stop();
    if (!tap || tap.fingers < 2) return false;
    const mode = this.mode(tap.fingers);
    if (tap.sure && mode === "single") {
      this.onTap(tap.fingers, 1);
      return false;
    }
    if (paired) {
      this.onTap(tap.fingers, mode === "single" ? 1 : 2);
      return true;
    }
    this.last = tap;
    if (tap.sure && mode === "both") {
      // Fingers down again by then may be the second tap: their lift settles it.
      this.waiting = this.later(() => {
        if (!this.group) this.release();
      }, DOUBLE_TAP_GAP_MS);
    }
    return false;
  }
}

/** A group that qualified as a tap, with its size and centre. */
function finish(group: Group, end: number, sure: boolean): Tap {
  let x = 0;
  let y = 0;
  for (const touch of group.landed) {
    x += touch.x0;
    y += touch.y0;
  }
  const n = group.landed.length;
  return { fingers: group.peak, sure, start: group.start, end, x: x / n, y: y / n };
}

/** A one-finger tap that did nothing on the page: where, and when it lifted. */
export interface PlainTap {
  x: number;
  y: number;
  t: number;
  /** The contact's larger side, CSS px; 0 or absent where unknown. */
  contact?: number;
}

/**
 * A one-finger double tap's second lift comes at most this long after the
 * first: both taps are timed by their lifts, so this is the gap between them
 * plus the second tap's own length.
 */
export const ONE_FINGER_DOUBLE_TAP_MS = 500;

/**
 * Whether `second` makes a one-finger double tap with `first`: soon enough
 * after it, and within the distance two- and three-finger taps are paired by.
 */
export function pairsAsDoubleTap(first: PlainTap | null | undefined, second: PlainTap): boolean {
  return (
    first != null &&
    second.t >= first.t &&
    second.t - first.t <= ONE_FINGER_DOUBLE_TAP_MS &&
    Math.hypot(second.x - first.x, second.y - first.y) <= DOUBLE_TAP_DISTANCE_PX
  );
}
