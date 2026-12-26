import { setIcon } from "obsidian";

/** Lucide's `icon` into `el`; where this Obsidian has none by that name, the first letters of `label`. */
export function iconOrText(el: HTMLElement, icon: string, label: string): void {
  setIcon(el, icon);
  const svg = el.querySelector("svg");
  if (!svg || svg.childElementCount === 0) {
    el.empty();
    el.setText(label.slice(0, 2));
    el.addClass("goodobsidian-icon-fallback");
  }
}
