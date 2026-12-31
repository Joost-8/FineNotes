/** A pen writes on paper that a finger scrolls: the listeners (the why is in `input/pen-scroll.ts`). */

import { PenContact, type TouchSpot } from "../input/pen-scroll";
import { isButtonLike, isEditable, onSelectionMenu, onTextBox } from "./page-targets";

/** A text box of a set height with more in it than fits. */
function overflows(field: HTMLElement): boolean {
  return field.scrollHeight > field.clientHeight + 1;
}

function spotOf(target: EventTarget | null): TouchSpot {
  if (onSelectionMenu(target) || (isEditable(target) && overflows(target as HTMLElement))) {
    return "scroller";
  }
  return onTextBox(target) || isButtonLike(target) || isEditable(target) ? "control" : "paper";
}

/** Keep a pen on `el` from scrolling what `el` lies in, while `active` says a finger does. */
export function guardPenScroll(el: HTMLElement, active: () => boolean): () => void {
  const contact = new PenContact();
  const win = el.ownerDocument.defaultView ?? window;
  const onDown = (event: PointerEvent): void => {
    if (el.contains(event.target as Node | null)) contact.down(event.pointerId, event.pointerType);
  };
  const onEnd = (event: PointerEvent): void => contact.end(event.pointerId);
  const onTouch = (event: TouchEvent): void => {
    const cancel = contact.cancels(event.type, event.touches.length, spotOf(event.target));
    if (cancel && active() && event.cancelable) event.preventDefault();
  };
  // At the window: a press that closes the bar's popover is stopped above `el`, and still pans.
  const touch = { capture: true, passive: false };
  win.addEventListener("pointerdown", onDown, true);
  win.addEventListener("pointerup", onEnd, true);
  win.addEventListener("pointercancel", onEnd, true);
  el.addEventListener("touchstart", onTouch, touch);
  el.addEventListener("touchmove", onTouch, touch);
  return () => {
    win.removeEventListener("pointerdown", onDown, true);
    win.removeEventListener("pointerup", onEnd, true);
    win.removeEventListener("pointercancel", onEnd, true);
    el.removeEventListener("touchstart", onTouch, touch);
    el.removeEventListener("touchmove", onTouch, touch);
  };
}
