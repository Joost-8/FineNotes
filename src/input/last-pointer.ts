/**
 * Where the mouse or the hovering pen last was over the page, for a keyboard
 * paste (FineNotes#624): Ctrl+V lands there.
 *
 * It only listens. It sets no cursor, prevents nothing, and an event costs a
 * few comparisons and two numbers: no layout, no frame. The spot is kept in
 * client px and turned into a page point when the paste comes, so a page
 * scrolled or zoomed under a still pointer is the page that is there now.
 *
 * What counts as a pointer resting over the page:
 *
 * - A mouse, and a tablet's pen that the system reports as one (Wayland, some
 *   drivers), wherever it was last seen.
 * - A pen on a computer, in the air or writing. Lifted out of range it sends
 *   nothing more, or a leave that goes nowhere: the hand went to the keyboard,
 *   and the spot stays.
 * - A pen on a phone or tablet only while it hovers. Once it touches or goes
 *   away nothing on screen marks a spot.
 * - Never a finger, which also takes the place of whatever was there before.
 *
 * Moving on to something else (the tool bar, a panel, the file list) ends it.
 */

/** The parts of a `PointerEvent` read here. */
export interface PointerNote {
  type: string;
  pointerType: string;
  clientX: number;
  clientY: number;
  buttons: number;
  relatedTarget: unknown;
}

export interface ClientPoint {
  x: number;
  y: number;
}

/** The last spot after `event`, given the one before it. `tablet`: a phone or tablet. */
export function nextPointerSpot(
  spot: ClientPoint | null,
  event: PointerNote,
  tablet: boolean,
): ClientPoint | null {
  const { type, pointerType } = event;
  if (pointerType === "touch") return type === "pointerleave" ? spot : null;
  // Off to another element. With nowhere named, the pointer left the window
  // or the pen its range: the event says where that was.
  if (type === "pointerleave" && event.relatedTarget) return null;
  if (pointerType === "pen" && tablet && !(type === "pointermove" && event.buttons === 0)) {
    return null;
  }
  return { x: event.clientX, y: event.clientY };
}

const EVENTS = [
  "pointerenter",
  "pointermove",
  "pointerdown",
  "pointerup",
  "pointercancel",
  "pointerleave",
] as const;

export class LastPointer {
  private spot: ClientPoint | null = null;
  private readonly hear = (event: PointerEvent): void => {
    // A capture listener also hears each child's own enter and leave.
    const crossing = event.type === "pointerenter" || event.type === "pointerleave";
    if (crossing && event.target !== this.page) return;
    this.spot = nextPointerSpot(this.spot, event, this.tablet);
  };

  constructor(
    private readonly page: HTMLElement,
    private readonly tablet: boolean,
  ) {
    for (const type of EVENTS) {
      page.addEventListener(type, this.hear, { capture: true, passive: true });
    }
  }

  /**
   * The last spot, in client px, while the page is what shows there; `null`
   * with no pointer, or with a panel, a menu or a dialog over the spot. One
   * hit test, so for a paste, not for a move.
   */
  overPage(): ClientPoint | null {
    const { spot } = this;
    if (!spot) return null;
    const top = this.page.ownerDocument.elementFromPoint(spot.x, spot.y);
    return top && this.page.contains(top) ? spot : null;
  }

  destroy(): void {
    for (const type of EVENTS) this.page.removeEventListener(type, this.hear, { capture: true });
  }
}
