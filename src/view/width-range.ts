/**
 * A slider over a tool's width steps (`model/width-scale.ts`): the pens',
 * the eraser's, a shape's outline and a saved pen's. It rests exactly on a
 * width between two steps, so nothing changes until it is moved, and a
 * screen reader hears the number the readout shows.
 */

import { nearestStop } from "../model/pen-widths";
import { type WidthScale, stepsWith, widthNumber } from "../model/width-scale";
import { syncRangeFill } from "./range-fill";

export class WidthRange {
  private scale: WidthScale | null = null;
  private stops: number[] = [];

  constructor(readonly input: HTMLInputElement) {
    input.min = "0";
    input.step = "1";
  }

  /** Put the knob on `width`; returns its number, for the readout. */
  show(scale: WidthScale, width: number): string {
    // A width passed through stays a stop while the slider is open, so it can be gone back to.
    if (scale !== this.scale || !this.stops.includes(width)) {
      this.scale = scale;
      this.stops = stepsWith(scale, width);
    }
    this.input.max = String(this.stops.length - 1);
    this.input.value = String(nearestStop(this.stops, width));
    const number = widthNumber(scale, width);
    this.input.setAttribute("aria-valuetext", number);
    syncRangeFill(this.input);
    return number;
  }

  /** The width under the knob, page px. */
  width(): number {
    return this.stops[Number(this.input.value)] ?? this.stops[0] ?? 1;
  }
}
