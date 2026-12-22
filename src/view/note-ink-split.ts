/**
 * The line that shows where a text note's drawing will be split: dragged up
 * or down, and taken with the tick on it. It is there until the drawing is
 * selected no longer.
 */

import { setIcon } from "obsidian";

export interface InkSplitOptions {
  /** The drawing's element, and its height in section units. */
  parent: HTMLElement;
  height: number;
  /** Where the line starts, section units. */
  y: number;
  /** The tick's name. */
  label: string;
  /** Whether there is ink on both sides of the line: else the tick is dimmed. */
  parts(y: number): boolean;
  done(y: number): void;
}

/** How near an edge the line can go, section units. */
const EDGE = 8;

export class InkSplit {
  private readonly el: HTMLElement;
  private readonly tick: HTMLButtonElement;
  private y: number;

  constructor(private readonly options: InkSplitOptions) {
    this.y = options.y;
    this.el = options.parent.createDiv({ cls: "finenotes-note-split" });
    this.el.createDiv({ cls: "finenotes-note-split-grip" });
    const tick = (this.tick = this.el.createEl("button", {
      cls: "clickable-icon finenotes-note-island-button finenotes-note-split-tick",
      attr: { type: "button", "aria-label": options.label },
    }));
    setIcon(tick, "check");
    // On pointerup: a Pencil's tap on a drawing makes no click.
    tick.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    tick.addEventListener("pointerup", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.options.done(this.y);
    });
    this.el.addEventListener("pointerdown", this.onDown);
    this.el.addEventListener("touchmove", (event) => {
      if (event.cancelable) event.preventDefault();
    });
    this.place();
  }

  destroy(): void {
    this.el.remove();
  }

  private place(): void {
    this.el.setCssProps({ "--fn-split": `${(this.y / this.options.height) * 100}%` });
    this.tick.disabled = !this.options.parts(this.y);
  }

  private readonly onDown = (down: PointerEvent): void => {
    down.preventDefault();
    down.stopPropagation();
    const from = this.y;
    const { parent, height } = this.options;
    const scale = parent.clientHeight / height || 1;
    try {
      this.el.setPointerCapture(down.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured.
    }
    const move = (event: PointerEvent): void => {
      if (event.pointerId !== down.pointerId) return;
      const y = from + (event.clientY - down.clientY) / scale;
      this.y = Math.max(EDGE, Math.min(height - EDGE, y));
      this.place();
    };
    const up = (event: PointerEvent): void => {
      if (event.pointerId !== down.pointerId) return;
      this.el.removeEventListener("pointermove", move);
      this.el.removeEventListener("pointerup", up);
      this.el.removeEventListener("pointercancel", up);
    };
    this.el.addEventListener("pointermove", move);
    this.el.addEventListener("pointerup", up);
    this.el.addEventListener("pointercancel", up);
  };
}
