/**
 * Hidden pens, as the hand sees them (`model/pen-put-away.ts`).
 *
 * The ghost of a held pen turns into a crossed-out eye while letting go
 * would hide it (`penGhost`, `ghostHides`), in the row's drag and in this
 * one. And a pen under Hidden pens in the pen menu can be held and dragged
 * back onto the row (`bindPutAwayDrag`): over the pill the eye goes, a
 * dimmed stand-in shows the gap it will land in, and letting go there brings
 * it back. Let go anywhere else, it stays hidden.
 *
 * The held button stays in the menu until the drag ends: on Android a touch
 * ends when the element it began on leaves the page (ipad-input.md,
 * 2026-11-27).
 */

import { setIcon } from "obsidian";
import { hasStylusTouch } from "../input/stylus-touch";
import { HOLD_MS, POINTER_SLOP_PX, TOUCH_SLOP_PX } from "./page-drag-model";
import { gapAt } from "../model/pen-type-order";
import { onWindowMoved, winOf } from "./host-window";
import { toolbarLocked } from "./toolbar-lock";
import { moveGhost, pointInBox } from "./bar-direct-gestures";

/** The floating chip a held pen leaves the row as: its glyph, and a hidden eye for later. */
export function penGhost(pen: HTMLElement): HTMLElement {
  const ghost = pen.ownerDocument.body.createDiv({ cls: "goodobsidian-edit-ghost" });
  const svg = pen.querySelector("svg");
  if (svg) ghost.appendChild(svg.cloneNode(true));
  setIcon(ghost.createSpan({ cls: "goodobsidian-ghost-hide" }), "eye-off");
  return ghost;
}

/** Shows on the ghost whether letting go now hides the pen: the eye, or the pen's own glyph. */
export function ghostHides(ghost: HTMLElement, hides: boolean): void {
  ghost.toggleClass("is-putting-away", hides);
}

/**
 * The pen menu's ⌄ as the place to hide a held pen: it shows a crossed-out
 * eye until the drag ends (`is-hide-target`; `is-armed` while the pen is on
 * it). Returns what puts the ⌄ back.
 */
export function showHideTarget(button: HTMLElement): () => void {
  const was = Array.from(button.childNodes);
  button.empty();
  setIcon(button, "eye-off");
  button.addClass("is-hide-target");
  return () => {
    button.removeClass("is-hide-target", "is-armed");
    button.replaceChildren(...was);
  };
}

export interface PutAwayDragOptions {
  /** The pill the row stands in: a pen let go over it comes back. */
  pill: () => HTMLElement;
  /** The pen's row, if it shows. */
  row: () => HTMLElement | null;
  /** Whether the pill shows, so there is somewhere to bring the pen back to. */
  canDrop: () => boolean;
  /** Whether the row runs down (an upright pill) rather than across. */
  upright: () => boolean;
  /** Let go over the pill, in `gap` among the pens the row shows. */
  onDrop: (gap: number) => void;
}

/** How long after a hold ends its click is swallowed, ms. */
const SWALLOW_CLICK_MS = 700;

/** How far around the pill, CSS px, still counts as over it. */
const OVER_PILL_PX = 12;

export function bindPutAwayDrag(pen: HTMLElement, options: PutAwayDragOptions): () => void {
  let timer = 0;
  let startX = 0;
  let startY = 0;
  let touchId: number | null = null;
  let ghost: HTMLElement | null = null;
  let standIn: HTMLElement | null = null;
  let over = false;
  let gap = 0;
  let swallowUntil = 0;
  let passClick = false;
  let stylusTouchCancelled = false;
  let stopPointer: (() => void) | null = null;
  let stopWindow: (() => void) | null = null;

  const place = (x: number, y: number): void => {
    if (!ghost) return;
    moveGhost(ghost, x, y);
    over = pointInBox(x, y, options.pill().getBoundingClientRect(), OVER_PILL_PX);
    ghostHides(ghost, !over);
    const row = options.row();
    if (!over || !row) {
      standIn?.remove();
      standIn = null;
      return;
    }
    const upright = options.upright();
    const pens = Array.from(row.querySelectorAll<HTMLElement>(".goodobsidian-pentype")).filter(
      (el) => el !== standIn,
    );
    const centres = pens.map((each) => {
      const box = each.getBoundingClientRect();
      return upright ? (box.top + box.bottom) / 2 : (box.left + box.right) / 2;
    });
    gap = gapAt(centres, upright ? y : x);
    if (!standIn) {
      standIn = pen.cloneNode(true) as HTMLElement;
      standIn.addClass("is-lifted");
      standIn.setAttribute("aria-hidden", "true");
    }
    const before = pens[gap] ?? null;
    if (before) {
      if (standIn.nextElementSibling !== before) row.insertBefore(standIn, before);
    } else if (row.lastElementChild !== standIn) row.appendChild(standIn);
  };

  const end = (cancelled: boolean): void => {
    window.clearTimeout(timer);
    timer = 0;
    touchId = null;
    touchPointer = null;
    stylusTouchCancelled = false;
    stopPointer?.();
    stopPointer = null;
    stopWindow?.();
    stopWindow = null;
    if (!ghost) return;
    const dropped = over && !cancelled;
    ghost.remove();
    ghost = null;
    standIn?.remove();
    standIn = null;
    over = false;
    pen.removeClass("is-lifted");
    swallowUntil = Date.now() + SWALLOW_CLICK_MS;
    if (dropped) options.onDrop(gap);
  };

  /** Escape, leaving the window, and (for a finger) the window's own end of the touch. */
  const watchWindow = (win: Window, isTouch: boolean, pointerId: number | null): void => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      end(true);
    };
    const onBlur = (): void => end(true);
    const done = (e: PointerEvent): void => {
      if (e.pointerType !== "touch") return;
      if (pointerId !== null && e.pointerId !== pointerId) return;
      const cancelled = e.type === "pointercancel";
      win.setTimeout(() => {
        if (ghost) end(cancelled);
      }, 0);
    };
    win.addEventListener("keydown", onKey, true);
    win.addEventListener("blur", onBlur);
    if (isTouch) {
      win.addEventListener("pointerup", done, true);
      win.addEventListener("pointercancel", done, true);
    }
    stopWindow = () => {
      win.removeEventListener("keydown", onKey, true);
      win.removeEventListener("blur", onBlur);
      if (isTouch) {
        win.removeEventListener("pointerup", done, true);
        win.removeEventListener("pointercancel", done, true);
      }
    };
  };

  let touchPointer: number | null = null;

  const lift = (): void => {
    timer = 0;
    if (!pen.isConnected) return;
    ghost = penGhost(pen);
    pen.addClass("is-lifted");
    watchWindow(winOf(pen), touchId !== null, touchId !== null ? touchPointer : null);
    place(startX, startY);
  };

  const press = (x: number, y: number): void => {
    window.clearTimeout(timer);
    // Locked toolbar: a held pen is a tap (toolbar-lock.ts). No pill on
    // show (the menu opened from the bar): nowhere to bring it back to.
    if (toolbarLocked() || !options.canDrop()) return;
    startX = x;
    startY = y;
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
        if (!toolbarLocked() && options.canDrop()) {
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
    if (toolbarLocked() || !options.canDrop()) return;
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
