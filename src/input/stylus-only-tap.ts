/**
 * The one finger gesture Stylus-only mode lets through: the one-finger double
 * tap, when it is set to switch that mode (discussion #522). Without it the
 * double tap could turn the mode on and never off.
 *
 * The mode is there for a hand that rests on the glass, so this is stricter
 * than the double tap of every other time. Both taps must be a lone finger's
 * (no other touch down anywhere on the screen, a resting hand included),
 * short, still, no wider than a fingertip and close together, and no pen may
 * have been on the page or hovering over it for a while before the first, nor
 * since. Anything else forgets the tap before it. What it hears never scrolls,
 * zooms or taps the page.
 *
 * PURE: no DOM. Positions are client px, times are event timestamps (ms).
 */

import { PALM_CONTACT_PX, PEN_QUIET_MS } from "./finger-hold";
import { DOUBLE_TAP_GAP_MS, MULTI_TAP_MAX_MS, SURE_TAP_SLOP_PX } from "./multi-finger-tap";

/** The second tap lands within this distance (screen px) of the first: a hand's bumps spread wider. */
export const STYLUS_TAP_DISTANCE_PX = 48;

/** A touch as it lands. */
export interface StylusOnlyTouch {
  id: number;
  x: number;
  y: number;
  t: number;
  /** The contact's larger side, CSS px (0 unknown). */
  contact: number;
  /** `PointerEvent.isPrimary`: no other touch is on the screen; undefined where unknown. */
  primary?: boolean;
  /** The double tap is set to switch the mode, and this touch is on the page, not on a control over it. */
  wanted: boolean;
}

interface Press {
  id: number;
  x: number;
  y: number;
  t: number;
}

export class StylusOnlyTap {
  /** Every touch down on the page. */
  private readonly touches = new Set<number>();
  /** The lone finger that may be making a tap. */
  private press: Press | null = null;
  /** The first tap, waiting for its partner: where and when it landed, and when it lifted. */
  private first: (Press & { end: number }) | null = null;

  constructor(
    /** The double tap was made, here. */
    private readonly onDoubleTap: (x: number, y: number) => void,
    /** When a pen was last on the page or over it; `null` before the first. */
    private readonly lastPenAt: () => number | null,
  ) {}

  /** A touch landed while Stylus only is on. */
  down(touch: StylusOnlyTouch): void {
    // The only touch on the screen: any still listed lifted unheard.
    if (touch.primary === true) this.touches.clear();
    const alone = this.touches.size === 0 && touch.primary !== false;
    this.touches.add(touch.id);
    if (!alone || !touch.wanted || touch.contact > PALM_CONTACT_PX) {
      this.forget();
      return;
    }
    const { id, x, y, t } = touch;
    this.press = { id, x, y, t };
  }

  /** A touch moved, or grew: a slide or a palm is no tap. */
  move(id: number, x: number, y: number, contact = 0): void {
    const press = this.press;
    if (press?.id !== id) return;
    const far = Math.hypot(x - press.x, y - press.y) > SURE_TAP_SLOP_PX;
    if (far || contact > PALM_CONTACT_PX) this.forget();
  }

  /** A touch lifted. */
  up(id: number, t: number): void {
    this.touches.delete(id);
    const press = this.press;
    if (press?.id !== id) return;
    this.press = null;
    const first = this.first;
    this.first = null;
    if (t - press.t > MULTI_TAP_MAX_MS) return;
    const paired =
      first !== null &&
      press.t - first.end <= DOUBLE_TAP_GAP_MS &&
      Math.hypot(press.x - first.x, press.y - first.y) <= STYLUS_TAP_DISTANCE_PX;
    if (!paired) {
      this.first = { ...press, end: t };
      return;
    }
    const pen = this.lastPenAt();
    if (pen === null || first.t - pen >= PEN_QUIET_MS) this.onDoubleTap(press.x, press.y);
  }

  /** The browser took a touch: whatever it was, it was no tap. */
  cancel(id: number): void {
    this.touches.delete(id);
    this.forget();
  }

  /** Forget the taps so far; the touches still down are remembered. */
  forget(): void {
    this.press = null;
    this.first = null;
  }
}
