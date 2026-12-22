/**
 * The touch events the page must cancel for a pen to keep its own stream on
 * iPadOS: the stylus's, and a resting hand's while the page is the pen's.
 *
 * WebKit runs its own long-press recogniser on the raw touch stream, and a
 * pen held still is claimed by it and ended in `pointercancel`; with Scribble
 * on, the system watches every Pencil stroke for handwriting and swallows
 * the pointer events it claims (WebKit bug 217430). Neither `touch-action`
 * nor `stopPropagation` reaches either one; cancelling the stylus's
 * `touchstart` and `touchmove` does, and pointer events are dispatched first,
 * so drawing is unaffected (CLAUDE.md, the 2026-09-21 entries).
 *
 * A finger's touch is also the resting hand's when Stylus-only mode ignores
 * fingers, or when a pen is already down. On iPadOS the first uncancelled
 * `touchmove` starts the system's own pan or pinch (WebKit bug 243250), which
 * can end the pen's pointer mid-stroke until the hand lifts.
 *
 * Every element the Pencil writes or drags on cancels them: the page, the
 * Zoom box's window and its first-drag catcher.
 */

/** What this module reads of a `Touch`: Safari's `touchType` ("stylus" or "direct"). */
export interface TouchKind {
  touchType?: string;
}

/** Whether any of a touch event's changed touches is the stylus. */
export function hasStylusTouch(changed: ArrayLike<TouchKind | undefined>): boolean {
  for (let i = 0; i < changed.length; i++) {
    if (changed[i]?.touchType === "stylus") return true;
  }
  return false;
}

/** Whether a touch event of `type` is one to cancel: the stylus landing or moving. */
export function cancelsStylusTouch(
  type: string,
  changed: ArrayLike<TouchKind | undefined>,
): boolean {
  return (type === "touchstart" || type === "touchmove") && hasStylusTouch(changed);
}

/** What the page is doing when a finger touches it. */
export interface PalmTouchContext {
  /** Stylus-only mode: every pointer but the pen is ignored on the page. */
  onlyStylus?: boolean;
  /** A pen pointer is down, so a finger is the writing hand on the glass. */
  penDown?: boolean;
}

/** Whether a non-stylus touch of `type` is the resting hand's, to cancel. */
export function cancelsPalmTouch(type: string, context: PalmTouchContext = {}): boolean {
  if (type === "touchmove") return true;
  return type === "touchstart" && (context.onlyStylus === true || context.penDown === true);
}
