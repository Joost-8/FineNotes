/**
 * The pen cursor drawn by the page while a pen is over it, for the iPad,
 * whose Pencil never wears the CSS cursor (discussion #353).
 *
 * One light element over the page holds the same image the CSS cursor uses
 * (`pen-cursor.ts`), at its true size. Pointer handlers only note where the
 * pen is; the element moves in the next frame.
 *
 * The system cursor changes only when the device in hand does (#427): while
 * a pen is the pointer the surface carries `is-pen-pointer` and the page's
 * cursor is `none` (styles.css), through every stroke, and this element
 * shows the pen in the air. Which cursor style and tool wear it is left to
 * the surface's classes.
 */

import { type PenCursor, hoverCursorOffset } from "./pen-cursor";
import { PEN_HOVER_START, type PenHoverState, nextPenHoverState } from "./pen-hover-state";

const EVENTS = [
  "pointermove",
  "pointerdown",
  "pointerup",
  "pointercancel",
  "pointerleave",
] as const;

export class PenHoverCursor {
  private readonly el: HTMLElement;
  private image: PenCursor | null = null;
  private state: PenHoverState = PEN_HOVER_START;
  /** The image the element holds now, so an unchanged one is not set again. */
  private shownImage: PenCursor | null = null;
  private clientX = 0;
  private clientY = 0;
  private frame = 0;
  private readonly onEvent = (event: PointerEvent): void => this.hear(event);

  /** `host` holds the drawn cursor (the surface); `target` is the page's scroll area. */
  constructor(
    private readonly host: HTMLElement,
    private readonly target: HTMLElement,
  ) {
    this.el = host.createDiv({ cls: "goodobsidian-pen-hover-cursor" });
    for (const type of EVENTS) {
      target.addEventListener(type, this.onEvent, { capture: true, passive: true });
    }
  }

  /** The image to draw: the pen's ink dot or the crosshair, or none. */
  setImage(image: PenCursor | null): void {
    this.image = image;
    this.show();
  }

  destroy(): void {
    for (const type of EVENTS) {
      this.target.removeEventListener(type, this.onEvent, { capture: true });
    }
    if (this.frame) this.host.win.cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.host.removeClass("is-pen-pointer");
    this.el.remove();
  }

  private hear(event: PointerEvent): void {
    // A capture listener also hears each child's own leave: only the page's counts.
    if (event.type === "pointerleave" && event.target !== this.target) return;
    const next = nextPenHoverState(this.state, event);
    if (next === this.state) return;
    const wasHidden = this.state.overlay === "hidden";
    if (next.penIsPointer !== this.state.penIsPointer) {
      this.host.toggleClass("is-pen-pointer", next.penIsPointer);
    }
    this.state = next;
    if (next.overlay === "hidden") {
      if (!wasHidden) this.show();
      return;
    }
    this.clientX = event.clientX;
    this.clientY = event.clientY;
    this.show();
  }

  /** Show the image the state asks for, or hide the element; move it in the next frame. */
  private show(): void {
    const image = this.imageNow();
    this.el.toggleClass("is-shown", image !== null);
    if (!image) return;
    if (image !== this.shownImage) {
      this.shownImage = image;
      this.el.setCssStyles({
        width: `${image.width}px`,
        height: `${image.height}px`,
        backgroundImage: `url("${image.url}")`,
      });
    }
    if (!this.frame) this.frame = this.host.win.requestAnimationFrame(() => this.place());
  }

  private imageNow(): PenCursor | null {
    return this.state.overlay === "air" ? this.image : null;
  }

  /** Move the element under the pen: one layout read, one transform. */
  private place(): void {
    this.frame = 0;
    const image = this.imageNow();
    if (!image) return;
    const at = hoverCursorOffset(
      this.clientX,
      this.clientY,
      this.host.getBoundingClientRect(),
      image,
      this.host.win.devicePixelRatio,
    );
    this.el.setCssStyles({ transform: `translate(${at.x}px, ${at.y}px)` });
  }
}
