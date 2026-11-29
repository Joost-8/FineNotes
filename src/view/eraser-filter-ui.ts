/**
 * What the eraser erases, as the toolbar shows it: the button's name and
 * symbol for a filter, and the popover's switches, one per kind of ink, as
 * the lasso's "What to include" has them (discussion #342). The filter
 * itself is pure, in `ink/stroke-eraser.ts`.
 */

import {
  ERASER_FILTER_KEYS,
  type EraserFilter,
  type EraserFilterName,
  eraserFilterName,
  erasesSomething,
} from "../ink/stroke-eraser";
import { t } from "../i18n/translate";

/** The button's word for a filter. */
export function eraserFilterLabel(filter: EraserFilter): string {
  const names: Record<EraserFilterName, string> = {
    all: t("toolbar.eraser.filter.all"),
    highlighter: t("toolbar.eraser.filter.highlighter"),
    pen: t("toolbar.eraser.filter.pen"),
    some: t("toolbar.eraser.filter.some"),
  };
  return names[eraserFilterName(filter)];
}

/** The button's symbol for a filter: the one kind it keeps to, or layers. */
export function eraserFilterIcon(filter: EraserFilter): string {
  const name = eraserFilterName(filter);
  return name === "highlighter" ? "highlighter" : name === "pen" ? "pen-line" : "layers";
}

/** Each switch's name: the lasso's words, and the highlighter's own. */
function kindLabel(key: keyof EraserFilter): string {
  switch (key) {
    case "handwriting":
      return t("toolbar.lasso.filter.handwriting");
    case "highlighter":
      return t("toolbar.tool.highlighter");
    case "shapes":
      return t("toolbar.lasso.filter.shapes");
    default:
      return t("toolbar.lasso.filter.arrows");
  }
}

/**
 * Fill the eraser's filter popover: its heading, a switch for each kind
 * (made by the toolbar's own `switchRow`), and the line saying what it
 * never erases. `set` gets the whole new filter.
 */
export function renderEraserFilter(
  body: HTMLElement,
  filter: EraserFilter,
  switchRow: (
    parent: HTMLElement,
    label: string,
    on: boolean,
    change: (on: boolean) => void,
  ) => void,
  set: (filter: EraserFilter) => void,
): void {
  body.empty();
  body.createDiv({ cls: "goodobsidian-popover-label", text: t("toolbar.eraser.erasesHeading") });
  const list = body.createDiv({ cls: "goodobsidian-switch-list" });
  for (const key of ERASER_FILTER_KEYS) {
    switchRow(list, kindLabel(key), filter[key], (on) => {
      const next = { ...filter, [key]: on };
      // The last switch on stays on (it springs back): an eraser must erase something.
      set(erasesSomething(next) ? next : filter);
    });
  }
  body.createDiv({ cls: "goodobsidian-popover-hint", text: t("toolbar.eraser.neverErased") });
}
