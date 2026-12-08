/**
 * Who wears the cursor over the page where the page draws the pen's cursor
 * itself (`drawsPenHoverCursor`: Linux computers, the iPad).
 *
 * Before FineNotes#427 the page asked the system for a new cursor three
 * times a stroke on Linux: none while the pen hovered, the 2 px dot at pen
 * down, the ink dot at the lift, none again at the next hover. A pen tablet
 * under Wayland (Hyprland) then delivered each stroke only after the pen
 * lifted, smooth again with the cursor set to Arrow. That a cursor change
 * holds the pen's events back is not proven; that it no longer happens is.
 *
 * Now the system cursor changes only when the device in hand changes: a pen
 * over the page makes it `none` (`penIsPointer`) until a mouse moves, and
 * the page's own element shows the pen's cursor, in the air and, where it
 * follows the press (Linux), as the 2 px dot while the pen writes.
 *
 * PURE: no DOM, no Obsidian.
 */

/** What the page's own cursor element shows: nothing, the pen in the air, or the pen writing. */
export type PenOverlay = "hidden" | "air" | "press";

export interface PenHoverState {
  /** A pen was the last pointer over the page: the system cursor there is `none`. */
  penIsPointer: boolean;
  overlay: PenOverlay;
}

export const PEN_HOVER_START: PenHoverState = { penIsPointer: false, overlay: "hidden" };

/** The parts of a pointer event the pen cursor reads. */
export interface HoverEventLike {
  type: string;
  pointerType: string;
  buttons: number;
}

/**
 * The state after one pointer event over the page. A pen hovering (its tip
 * up; a side button may be held) shows the air cursor; touching down shows
 * the press cursor where `followsPress` (else nothing, as under the iPad's
 * Pencil, whose nib is on the glass); leaving or cancelling hides it. A
 * mouse moving hands the page back to the CSS cursor. A finger changes
 * nothing: on the iPad the writing hand rests on the glass under a hovering
 * Pencil (a scroll or pinch hides it on its own).
 */
export function nextPenHoverState(
  state: PenHoverState,
  event: HoverEventLike,
  followsPress: boolean,
): PenHoverState {
  if (event.pointerType !== "pen") {
    return event.type === "pointermove" && event.pointerType === "mouse"
      ? PEN_HOVER_START
      : state;
  }
  const pressed: PenOverlay = followsPress ? "press" : "hidden";
  switch (event.type) {
    case "pointermove":
      return pen((event.buttons & 1) === 0 ? "air" : pressed);
    case "pointerdown":
      return pen(pressed);
    case "pointerup":
      return pen(followsPress ? "air" : "hidden");
    case "pointercancel":
    case "pointerleave":
      return pen("hidden");
    default:
      return state;
  }
}

function pen(overlay: PenOverlay): PenHoverState {
  return { penIsPointer: true, overlay };
}
