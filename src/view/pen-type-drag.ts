/**
 * Holding a pen type in the pen's row and dragging it puts it elsewhere in
 * the row — or onto the main toolbar to pin it there (`barDrop`).
 *
 * Unified with direct toolbar dragging (`bar-direct-gestures.ts`): once held
 * for {@link HOLD_MS}, a floating `.goodobsidian-edit-ghost` chip follows the
 * pointer while the dimmed button moves live between its siblings (shifting
 * other pens out of the way). Dragging onto the main toolbar keeps the same
 * ghost chip and live-previews pinning the pen into any bar slot. Dragged
 * well off the pill instead, it is put away (`putAway`).
 */

import { hasStylusTouch } from "../input/stylus-touch";
import { HOLD_MS, POINTER_SLOP_PX, TOUCH_SLOP_PX } from "./page-drag-model";
import { gapAt } from "../model/pen-type-order";
import { onWindowMoved, winOf } from "./host-window";
import { moveGhost, pointInBox } from "./bar-direct-gestures";
import { toolbarLocked } from "./toolbar-lock";
import { ghostHides, penGhost, showHideTarget } from "./put-away-drag";

export interface PenTypeDragOptions {
  /** The row the pens stand in. */
  row: () => HTMLElement;
  /** Whether the row runs down (an upright pill) rather than across. */
  upright: () => boolean;
  /** The pen was let go in `gap` (`movePenType`). */
  onMove: (gap: number) => void;
  /** Optional drag-to-toolbar pinning: returns true while the pointer is over the main bar. */
  barDrop?: {
    onHover: (x: number, y: number) => boolean;
    onDrop: () => void;
    onCancel: () => void;
  };
  /**
   * Optional putting away (`model/pen-put-away.ts`): `off` says the pen has
   * left the pill far enough; let go there, `onDrop` takes it out of the row.
   */
  putAway?: {
    off: (x: number, y: number) => boolean;
    onDrop: () => void;
    /** The pen menu's ⌄, shown as a crossed-out eye while held: let go on it to hide. `null` when it cannot go. */
    target?: () => HTMLElement | null;
  };
}

/** How long after a hold ends its click is swallowed, ms. */
const SWALLOW_CLICK_MS = 700;

/** How far around the ⌄, CSS px, a held pen counts as on it: it is narrower than a finger. */
const HIDE_TARGET_PAD = 6;

export function bindPenTypeDrag(pen: HTMLElement, options: PenTypeDragOptions): () => void {
  let timer = 0;
  let startX = 0;
  let startY = 0;
  let touchId: number | null = null;
  let ghost: HTMLElement | null = null;
  let activeWin: Window | null = null;
  let stopPointer: (() => void) | null = null;
  /** Other pen buttons in the row and their original order, for live reorder + cancel restore. */
  let startOrder: HTMLElement[] = [];
  let gap = 0;
  let overBar = false;
  let away = false;
  /** The ⌄ standing in as the hide target, and how to put it back. */
  let hideTarget: HTMLElement | null = null;
  let restoreTarget: (() => void) | null = null;
  let swallowUntil = 0;
  let passClick = false;
  let stylusTouchCancelled = false;
  /** The pointer id of the finger on the pen, so the window fallback hears only that finger. */
  let touchPointer: number | null = null;
  /** Ends a finger's drag from the window too, should the pen's own touch events stop. */
  let stopFallback: (() => void) | null = null;

  const along = (x: number, y: number): number => (options.upright() ? y : x);

  const restoreRowOrder = (): void => {
    const rowEl = options.row();
    for (const el of startOrder) rowEl.appendChild(el);
  };

  const place = (x: number, y: number): void => {
    if (!ghost) return;
    moveGhost(ghost, x, y);
    if (options.barDrop) {
      const hit = options.barDrop.onHover(x, y);
      if (hit) {
        // Over the bar it pins, even after crossing the page off the pill.
        hideTarget?.removeClass("is-armed");
        if (away) {
          away = false;
          ghostHides(ghost, false);
        }
        if (!overBar) {
          overBar = true;
          restoreRowOrder();
        }
        return;
      }
      if (overBar) {
        overBar = false;
        options.barDrop.onCancel();
      }
    }
    // Off the pill: the ghost shows it will be put away. The pen stays in
    // the row, dimmed, until the lift: on Android a touch ends when the
    // element it began on leaves the page (ipad-input.md, 2026-11-27).
    const overTarget =
      hideTarget !== null && pointInBox(x, y, hideTarget.getBoundingClientRect(), HIDE_TARGET_PAD);
    hideTarget?.toggleClass("is-armed", overTarget);
    const off = overTarget || options.putAway?.off(x, y) === true;
    if (off !== away) {
      away = off;
      ghostHides(ghost, off);
      if (off) restoreRowOrder();
    }
    if (off) return;

    const rowEl = options.row();
    const upright = options.upright();
    const others = Array.from(rowEl.querySelectorAll<HTMLElement>(".goodobsidian-pentype")).filter(
      (el) => el !== pen,
    );
    const centres = others.map((each) => {
      const box = each.getBoundingClientRect();
      return upright ? (box.top + box.bottom) / 2 : (box.left + box.right) / 2;
    });
    const otherGap = gapAt(centres, along(x, y));
    // Move `pen` live in the row so other pens slide out of the way.
    const before = others[otherGap] ?? null;
    if (before) {
      if (pen.nextElementSibling !== before) rowEl.insertBefore(pen, before);
    } else if (rowEl.lastElementChild !== pen) {
      rowEl.appendChild(pen);
    }
    // Convert index among `others` back to `movePenType`'s gap in the full `startOrder`.
    const origIdx = startOrder.indexOf(pen);
    gap = otherGap >= origIdx ? otherGap + 1 : otherGap;
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    end(true);
  };

  const onBlur = (): void => {
    end(true);
  };

  const lift = (): void => {
    timer = 0;
    const row = options.row();
    if (!pen.isConnected || !row.isConnected) {
      end(true);
      return;
    }
    startOrder = Array.from(row.querySelectorAll<HTMLElement>(".goodobsidian-pentype"));
    gap = startOrder.indexOf(pen);
    ghost = penGhost(pen);
    pen.addClass("is-lifted");
    hideTarget = options.putAway?.target?.() ?? null;
    if (hideTarget) restoreTarget = showHideTarget(hideTarget);
    if (touchId !== null) watchTouchEnd(winOf(pen));
    place(startX, startY);
  };

  /**
   * The touch pointer's end, heard on the window: the pen's own touchend
   * normally comes after it and ends the drag first; when it never comes, this
   * does, a tick later. On Android a pen dragged onto the bar stayed lifted
   * until Escape (Oskar, 2026-11-27); why its touchend never came is not proven.
   */
  const watchTouchEnd = (win: Window): void => {
    const done = (e: PointerEvent): void => {
      if (e.pointerType !== "touch") return;
      if (touchPointer !== null && e.pointerId !== touchPointer) return;
      const cancelled = e.type === "pointercancel";
      win.setTimeout(() => {
        if (ghost) end(cancelled);
      }, 0);
    };
    win.addEventListener("pointerup", done, true);
    win.addEventListener("pointercancel", done, true);
    stopFallback = () => {
      win.removeEventListener("pointerup", done, true);
      win.removeEventListener("pointercancel", done, true);
    };
  };

  const end = (cancelled: boolean): void => {
    window.clearTimeout(timer);
    timer = 0;
    touchId = null;
    touchPointer = null;
    stylusTouchCancelled = false;
    stopPointer?.();
    stopPointer = null;
    stopFallback?.();
    stopFallback = null;
    if (activeWin) {
      activeWin.removeEventListener("keydown", onKeyDown, true);
      activeWin.removeEventListener("blur", onBlur);
      activeWin = null;
    }
    if (!ghost) return;
    const droppedOnBar = overBar;
    const droppedAway = away;
    overBar = false;
    away = false;
    ghost.remove();
    ghost = null;
    pen.removeClass("is-lifted");
    restoreTarget?.();
    restoreTarget = null;
    hideTarget = null;
    swallowUntil = Date.now() + SWALLOW_CLICK_MS;
    // The bar first: a pen let go over it is pinned, whatever it crossed.
    if (droppedOnBar) {
      if (cancelled) options.barDrop?.onCancel();
      else options.barDrop?.onDrop();
      return;
    }
    if (droppedAway) {
      if (cancelled) restoreRowOrder();
      else options.putAway?.onDrop();
      return;
    }
    if (cancelled) {
      restoreRowOrder();
      return;
    }
    options.onMove(gap);
  };

  const press = (x: number, y: number): void => {
    window.clearTimeout(timer);
    // Lock toolbar: a held pen is a pen, not a drag (toolbar-lock.ts).
    if (toolbarLocked()) return;
    startX = x;
    startY = y;
    const win = winOf(pen);
    if (activeWin !== win) {
      activeWin?.removeEventListener("keydown", onKeyDown, true);
      activeWin?.removeEventListener("blur", onBlur);
      activeWin = win;
      win.addEventListener("keydown", onKeyDown, true);
      win.addEventListener("blur", onBlur);
    }
    timer = window.setTimeout(lift, HOLD_MS);
  };

  /** A move before the hold: past the slop it is a swipe, and the hold is off. */
  const early = (x: number, y: number, slop: number): void => {
    if (timer && Math.hypot(x - startX, y - startY) > slop) {
      window.clearTimeout(timer);
      timer = 0;
    }
  };

  const touchOf = (event: TouchEvent): Touch | null => {
    for (const touch of Array.from(event.changedTouches)) {
      if (touch.identifier === touchId) return touch;
    }
    return null;
  };

  pen.addEventListener(
    "touchstart",
    (event) => {
      if (hasStylusTouch(event.changedTouches)) {
        // A stylus: no long press; the pointer path drags it.
        if (!toolbarLocked()) {
          event.preventDefault();
          stylusTouchCancelled = true;
        }
        return;
      }
      if (stopPointer) return;
      if (event.touches.length !== 1) {
        end(true);
        return;
      }
      const touch = event.changedTouches[0];
      if (!touch) return;
      touchId = touch.identifier;
      press(touch.clientX, touch.clientY);
    },
    { passive: false },
  );
  pen.addEventListener(
    "touchmove",
    (event) => {
      const touch = touchOf(event);
      if (!touch) return;
      if (!ghost) {
        early(touch.clientX, touch.clientY, TOUCH_SLOP_PX);
        return;
      }
      event.preventDefault();
      place(touch.clientX, touch.clientY);
    },
    { passive: false },
  );
  pen.addEventListener("touchend", (event) => {
    const touch = touchOf(event);
    if (!touch) return;
    if (ghost) {
      event.preventDefault();
      place(touch.clientX, touch.clientY);
    }
    end(false);
  });
  pen.addEventListener("touchcancel", (event) => {
    if (touchOf(event)) end(true);
  });

  pen.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") {
      touchPointer = event.pointerId;
      return;
    }
    if (
      (event.pointerType !== "mouse" && event.pointerType !== "pen") ||
      event.button !== 0 ||
      event.isPrimary === false
    ) {
      return;
    }
    if (toolbarLocked()) return;
    stylusTouchCancelled = false;
    press(event.clientX, event.clientY);
    const win = winOf(pen);
    const pointerId = event.pointerId;
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return;
      if (!ghost) early(e.clientX, e.clientY, POINTER_SLOP_PX);
      else place(e.clientX, e.clientY);
    };
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return;
      const tap =
        e.type === "pointerup" && !ghost && timer !== 0 && stylusTouchCancelled && pen.isConnected;
      if (ghost && e.type !== "pointercancel") place(e.clientX, e.clientY);
      end(e.type === "pointercancel");
      if (tap) {
        swallowUntil = Date.now() + SWALLOW_CLICK_MS;
        passClick = true;
        try {
          pen.click();
        } finally {
          passClick = false;
        }
      }
    };
    stopPointer?.();
    stopPointer = () => {
      win.removeEventListener("pointermove", move);
      win.removeEventListener("pointerup", up);
      win.removeEventListener("pointercancel", up);
    };
    win.addEventListener("pointermove", move);
    win.addEventListener("pointerup", up);
    win.addEventListener("pointercancel", up);
  });

  // The long press's menu, and the click a hold ends in.
  pen.addEventListener("contextmenu", (event) => {
    if (timer || ghost) event.preventDefault();
  });
  pen.addEventListener(
    "click",
    (event) => {
      if (!passClick && Date.now() < swallowUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    { capture: true },
  );

  const stopMove = onWindowMoved(pen, () => end(true));
  return () => {
    stopMove();
    end(true);
  };
}
