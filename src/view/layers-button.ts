/**
 * The Layers button on a board's bar (FineNotes#440): Lucide's `layers`
 * with the active layer's number as a badge, a lock while that layer is
 * locked. It shows only on a board with two layers or more; on any other
 * page it is hidden and ⋯ keeps the way in.
 *
 * Its own module: `toolbar.ts` is capped, and gains only the wiring.
 */

import { setIcon } from "obsidian";
import { t } from "../i18n/translate";
import type { LayersMark } from "./layer-actions";

export class LayersButton {
  readonly el: HTMLButtonElement;
  private icon = "";
  private mark: LayersMark | null = null;

  constructor(parent: HTMLElement, open: (anchor: HTMLElement) => void) {
    this.el = parent.createEl("button", { cls: "goodobsidian-tool goodobsidian-layers-button" });
    this.el.addEventListener("click", () => open(this.el));
    this.set(null);
  }

  /** Whether the button is on the bar now. */
  get shown(): boolean {
    return this.mark !== null;
  }

  /** Show the active layer's mark, or hide the button (`null`: not a board with layers). */
  set(mark: LayersMark | null): void {
    this.mark = mark;
    this.el.toggle(mark !== null);
    if (!mark) {
      this.el.removeAttribute("data-layer-number");
      return;
    }
    const icon = mark.locked ? "lock" : "layers";
    if (icon !== this.icon) {
      this.el.empty();
      setIcon(this.el, icon);
      this.icon = icon;
    }
    this.el.setAttribute("data-layer-number", String(mark.number));
    this.el.toggleClass("is-locked", mark.locked);
    this.el.setAttribute("aria-label", `${t("toolbar.layers.button")}: ${mark.name}`);
  }

  /** The pen was refused on a locked layer: shake once. */
  refuse(): void {
    this.replay("is-refusing");
  }

  /** A hidden layer came back into view because it was drawn on: ring once. */
  ring(): void {
    this.replay("is-ringing");
  }

  private replay(cls: string): void {
    const el = this.el;
    el.removeClass(cls);
    // Restart the animation when it is asked for again before it ended.
    void el.offsetWidth;
    el.addClass(cls);
    el.addEventListener("animationend", () => el.removeClass(cls), { once: true });
  }
}
