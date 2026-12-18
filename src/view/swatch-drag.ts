/**
 * Holding a colour in the pen pill and dragging it along the row puts it
 * elsewhere there; dragging it off the pill removes it, as an app leaves the
 * Dock. The geometry is `swatch-drag-model.ts`; this is the input and the
 * drawing.
 *
 * - **Finger and Pencil:** touch events, as `page-drag.ts` reorders pages
 *   (CLAUDE.md ledger, "Finger drags in a scrolling panel"): rest on the
 *   colour for {@link HOLD_MS}, then move. A touch that moves sooner swipes
 *   the row, which scrolls natively, so `touchstart` is never cancelled;
 *   once the colour has lifted, `touchmove` is, and the long-press
 *   `contextmenu` is swallowed. Whether a held Pencil gets through WebKit's
 *   long press this way is unproven on the iPad.
 * - **Mouse:** the same hold, on pointer events.
 *
 * While held, a copy of the disc follows the pointer and the colour fades
 * where it stands, the others making room as it moves past them; the copy
 * shrinks once it is clear of the pill, and the row is as it was. Let go
 * there and `onRemove` runs; on the pill, `onMove` with the order shown. The
 * click a hold ends in is swallowed, so it does not also pick the colour.
 *
 * The others move round the held swatch, which never leaves the page itself:
 * on Android a touch ends when the element it began on does.
 */

import { HOLD_MS, POINTER_SLOP_PX, TOUCH_SLOP_PX } from "./page-drag-model";
import { type SlotPoint, edgeScroll, nearestSlot, offBar } from "./swatch-drag-model";
import { docOf, winOf } from "./host-window";

/** How far a held swatch moves before it counts as carried, CSS px. */
const CARRIED_PX = 12;

export interface SwatchDragOptions {
  /** The pill: a colour let go clear of it leaves the row. */
  bar: () => HTMLElement;
  onRemove: () => void;
  /** The swatches that can change places, this one among them, in the order shown. */
  movable: () => HTMLElement[];
  /** The row they stand in, scrolled when the colour is held at an end of it. */
  row: () => HTMLElement;
  /** Let go in another place: the same swatches, in their new order. */
  onMove: (order: HTMLElement[]) => void;
}

/** How long after a hold ends its click is swallowed, ms. */
const SWALLOW_CLICK_MS = 700;

export function bindSwatchDrag(swatch: HTMLElement, options: SwatchDragOptions): void {
  let timer = 0;
  let startX = 0;
  let startY = 0;
  let touchId: number | null = null;
  let ghost: HTMLElement | null = null;
  let swallowUntil = 0;
  /** The pill's box, measured once at the lift: it stays put while a colour is held. */
  let barBox: DOMRect | null = null;
  let off = false;
  let row: HTMLElement | null = null;
  let rowBox: DOMRect | null = null;
  /** The swatches as they stood at the lift, and as they stand now. */
  let before: HTMLElement[] = [];
  let order: HTMLElement[] = [];
  /** Where each place is, less the row's scroll: measured at the lift, as the places stay put. */
  let slots: SlotPoint[] = [];
  let at = { x: 0, y: 0 };
  let frame = 0;
  /** Where it was lifted, until it is carried: a swatch held still at an end of the row scrolls nothing. */
  let liftedAt: { x: number; y: number } | null = null;

  /** Put this swatch at place `to`, the others round it. */
  const stand = (to: number): void => {
    if (order.indexOf(swatch) === to) return;
    const others = before.filter((each) => each !== swatch);
    for (const each of others.slice(0, to)) swatch.before(each);
    for (const each of others.slice(to).reverse()) swatch.after(each);
    order = [...others.slice(0, to), swatch, ...others.slice(to)];
  };

  // Only the place is written per move, and nothing is measured: a layout
  // read between style writes on every move made the drag stutter.
  const place = (x: number, y: number): void => {
    if (!ghost) return;
    at = { x, y };
    ghost.setCssStyles({ translate: `${x}px ${y}px` });
    const nowOff = barBox !== null && offBar(barBox, x, y);
    if (nowOff !== off) ghost.toggleClass("is-off", (off = nowOff));
    if (off) stand(before.indexOf(swatch));
    else if (slots.length > 1) {
      stand(nearestSlot(slots, x + (row?.scrollLeft ?? 0), y + (row?.scrollTop ?? 0)));
    }
  };

  /** While held at an end of a row that hides more, the row goes on that way. */
  const scrollOn = (): void => {
    frame = 0;
    if (!ghost || !row || !rowBox || !swatch.isConnected) return;
    if (liftedAt && Math.hypot(at.x - liftedAt.x, at.y - liftedAt.y) > CARRIED_PX) liftedAt = null;
    if (!off && !liftedAt) {
      const left = row.scrollLeft;
      const top = row.scrollTop;
      if (row.scrollWidth > row.clientWidth) {
        row.scrollLeft = left + edgeScroll(at.x, rowBox.left, rowBox.right);
      }
      if (row.scrollHeight > row.clientHeight) {
        row.scrollTop = top + edgeScroll(at.y, rowBox.top, rowBox.bottom);
      }
      if (row.scrollLeft !== left || row.scrollTop !== top) place(at.x, at.y);
    }
    frame = winOf(swatch).requestAnimationFrame(scrollOn);
  };

  const lift = (x: number, y: number): void => {
    timer = 0;
    if (!swatch.isConnected) return;
    barBox = options.bar().getBoundingClientRect();
    off = false;
    row = options.row();
    rowBox = row.getBoundingClientRect();
    before = options.movable();
    order = [...before];
    const { scrollLeft, scrollTop } = row;
    slots = before.map((each) => {
      const box = each.getBoundingClientRect();
      return {
        x: (box.left + box.right) / 2 + scrollLeft,
        y: (box.top + box.bottom) / 2 + scrollTop,
      };
    });
    ghost = docOf(swatch).body.createDiv({ cls: "goodobsidian-swatch-ghost" });
    // The disc's own colour: the one inline style, as the swatch has.
    ghost.setCssStyles({ backgroundColor: getComputedStyle(swatch).backgroundColor });
    swatch.addClass("is-lifted");
    liftedAt = { x, y };
    place(x, y);
    frame = winOf(swatch).requestAnimationFrame(scrollOn);
  };

  const end = (x: number, y: number, cancelled: boolean): void => {
    window.clearTimeout(timer);
    timer = 0;
    touchId = null;
    if (!ghost) return;
    ghost.remove();
    ghost = null;
    swatch.removeClass("is-lifted");
    swallowUntil = Date.now() + SWALLOW_CLICK_MS;
    if (frame) winOf(swatch).cancelAnimationFrame(frame);
    frame = 0;
    const box = barBox;
    barBox = null;
    if (cancelled) stand(before.indexOf(swatch));
    else if (box && offBar(box, x, y)) options.onRemove();
    else if (order.some((each, i) => each !== before[i])) options.onMove(order);
  };

  const press = (x: number, y: number): void => {
    window.clearTimeout(timer);
    startX = x;
    startY = y;
    timer = window.setTimeout(() => lift(startX, startY), HOLD_MS);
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

  swatch.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length !== 1) {
        const last = event.changedTouches[0];
        end(last?.clientX ?? 0, last?.clientY ?? 0, true);
        return;
      }
      const touch = event.changedTouches[0];
      if (!touch) return;
      touchId = touch.identifier;
      press(touch.clientX, touch.clientY);
    },
    { passive: true },
  );
  swatch.addEventListener(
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
  swatch.addEventListener("touchend", (event) => {
    const touch = touchOf(event);
    if (!touch) return;
    if (ghost) event.preventDefault();
    end(touch.clientX, touch.clientY, false);
  });
  swatch.addEventListener("touchcancel", (event) => {
    const touch = touchOf(event);
    end(touch?.clientX ?? 0, touch?.clientY ?? 0, true);
  });

  swatch.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    press(event.clientX, event.clientY);
    const move = (e: PointerEvent): void => {
      if (!ghost) early(e.clientX, e.clientY, POINTER_SLOP_PX);
      else place(e.clientX, e.clientY);
    };
    const up = (e: PointerEvent): void => {
      winOf(swatch).removeEventListener("pointermove", move);
      winOf(swatch).removeEventListener("pointerup", up);
      winOf(swatch).removeEventListener("pointercancel", up);
      end(e.clientX, e.clientY, e.type === "pointercancel");
    };
    winOf(swatch).addEventListener("pointermove", move);
    winOf(swatch).addEventListener("pointerup", up);
    winOf(swatch).addEventListener("pointercancel", up);
  });

  // The long press's menu, and the click a hold ends in.
  swatch.addEventListener("contextmenu", (event) => {
    if (timer || ghost) event.preventDefault();
  });
  swatch.addEventListener(
    "click",
    (event) => {
      if (Date.now() < swallowUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    { capture: true },
  );
}
