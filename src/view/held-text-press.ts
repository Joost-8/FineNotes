/**
 * Whose press it is that lands on a selected ("held") text box, and whether
 * it must be kept from the page under it (FineNotes#389).
 *
 * A held box moves when dragged and types when tapped (`pressHeldText` in
 * `ink-surface.ts`). Its field stops its own presses from reaching the page,
 * but until the tap that selected the box is over the field takes no
 * pointer events at all, so a press there lands on the box's frame. That
 * press used to go on to the page as well: a finger moved the box and
 * scrolled the page with it, and a Pencil drew a lasso loop under the
 * moving box. A press the box takes is the box's alone.
 *
 * PURE: the caller reads the DOM; `spotOf` needs only `closest`.
 */

/** Where on a box the press landed. */
export type HeldPressSpot =
  /** A side pill, a corner square or the turn knob: their own drags. */
  | "handle"
  /** A link or a task's checkbox in the text: their own taps. */
  | "link"
  /** The text field, which stops its own presses (after its own handler runs). */
  | "field"
  /** Anywhere else on the box: its frame, or a field that takes no presses yet. */
  | "frame";

export interface HeldPress {
  /** The box pressed is the one held. */
  held: boolean;
  /** The page is locked: nothing on it moves. */
  locked: boolean;
  /** A mouse's button; null for a finger or a pen. */
  mouseButton: number | null;
  spot: HeldPressSpot;
}

export interface HeldPressVerdict {
  /** The box takes the press: a drag moves it, a tap types in it. */
  takes: boolean;
  /**
   * Stop the press where the box first hears it, so the page never starts
   * a scroll or a stroke from it. Not on the field: its own handler must
   * still run, and it stops the press itself.
   */
  stop: boolean;
}

const LEFT_ALONE: HeldPressVerdict = { takes: false, stop: false };

/** Whose press it is, and whether it is stopped before the page hears it. */
export function heldPress(press: HeldPress): HeldPressVerdict {
  if (!press.held || press.locked) return LEFT_ALONE;
  // Only the main button drags; the right one opens the menu.
  if (press.mouseButton !== null && press.mouseButton !== 0) return LEFT_ALONE;
  if (press.spot === "handle" || press.spot === "link") return LEFT_ALONE;
  return { takes: true, stop: press.spot === "frame" };
}

/** The least of an element `spotOf` reads. */
export interface ClosestCapable {
  closest(selectors: string): unknown;
}

/** Where a press with `target` landed on a box whose text field is `field`. */
export function spotOf(target: ClosestCapable | null, field: unknown): HeldPressSpot {
  if (target?.closest(".goodobsidian-page-textbox-handle")) return "handle";
  if (target?.closest("a, .goodobsidian-textbox-check")) return "link";
  if (target !== null && target === field) return "field";
  return "frame";
}
