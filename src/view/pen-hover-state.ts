/**
 * Who wears the cursor over the page where the page draws the pen's cursor
 * itself (`drawsPenHoverCursor`: the iPad).
 *
 * The system cursor changes only when the device in hand changes (#427): a
 * pen over the page makes it `none` (`penIsPointer`) until a mouse moves,
 * and the page's own element shows the pen's cursor while it is in the air.
 *
 * PURE: no DOM, no Obsidian.
 */

/** What the page's own cursor element shows: nothing, or the pen in the air. */
export type PenOverlay = "hidden" | "air";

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
 * up; a side button may be held) shows it; touching down hides it, the nib
 * being on the glass, as do leaving and cancelling. A
 * mouse moving hands the page back to the CSS cursor. A finger changes
 * nothing: on the iPad the writing hand rests on the glass under a hovering
 * Pencil (a scroll or pinch hides it on its own).
 */
export function nextPenHoverState(state: PenHoverState, event: HoverEventLike): PenHoverState {
  if (event.pointerType !== "pen") {
    return event.type === "pointermove" && event.pointerType === "mouse" ? PEN_HOVER_START : state;
  }
  switch (event.type) {
    case "pointermove":
      return pen((event.buttons & 1) === 0 ? "air" : "hidden");
    case "pointerdown":
    case "pointerup":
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
