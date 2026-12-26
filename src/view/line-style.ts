/**
 * Solid, dashed or dotted, as the pen's bar shows it: the three tiles the
 * line is chosen with (the Shape tool's line panel and the pen's width
 * popover share them), and the mark on a pen's button.
 */

import type { ShapeDash } from "../model/document";
import { t } from "../i18n/translate";
import { iconOrText } from "./icon-or-text";
import { widthMarkThickness } from "./pen-glyphs";

/** One tile of a row of line styles: its icon over its name, the chosen one in the accent. */
export function lineTile(
  tiles: HTMLElement,
  icon: string,
  label: string,
  on: boolean,
  onPick: () => void,
  enabled = true,
): void {
  const button = tiles.createEl("button", {
    cls: "goodobsidian-shape-tile clickable-icon",
    attr: { "aria-label": label, "aria-pressed": String(on), title: label },
  });
  iconOrText(button.createSpan({ cls: "goodobsidian-shape-tile-icon" }), icon, label);
  button.createSpan({ cls: "goodobsidian-shape-tile-label", text: label });
  button.toggleClass("is-active", on);
  button.disabled = !enabled;
  button.addEventListener("click", onPick);
}

/** The Solid, Dashed and Dotted tiles; `current` null marks none of them. */
export function dashTiles(
  tiles: HTMLElement,
  current: ShapeDash | "solid" | null,
  pick: (dash: ShapeDash | undefined) => void,
  dashedIcon = "square-dashed",
): void {
  const tile = (icon: string, label: string, dash: ShapeDash | undefined): void =>
    lineTile(tiles, icon, label, current === (dash ?? "solid"), () => pick(dash));
  tile("minus", t("surface.shapeStyle.solidLine"), undefined);
  tile(dashedIcon, t("surface.shapeStyle.dashedLine"), "dash");
  tile("ellipsis", t("surface.shapeStyle.dottedLine"), "dot");
}

/** The pen's own row of tiles at the foot of its width popover; a pick redraws it. */
export function penDashTiles(
  parent: HTMLElement,
  current: () => ShapeDash | undefined,
  pick: (dash: ShapeDash | undefined) => void,
): void {
  const tiles = parent.createDiv({ cls: "goodobsidian-shape-tiles" });
  const draw = (): void => {
    tiles.empty();
    const choose = (dash: ShapeDash | undefined): void => {
      pick(dash);
      draw();
    };
    // A shape's dashed line is a dashed square; a pen's is the solid line, cut.
    dashTiles(tiles, current() ?? "solid", choose, "minus");
    tiles.querySelectorAll("svg")[1]?.setAttribute("stroke-dasharray", "4.5 5");
  };
  draw();
}

/** The pen button's width mark cut into dashes or dots: 16 px wide, so whole ones fit it. */
const MARK_MASKS: Readonly<Record<ShapeDash, string>> = {
  dash: "repeating-linear-gradient(90deg, #000 0 4px, transparent 4px 6px)",
  dot: "repeating-linear-gradient(90deg, #000 0 2px, transparent 2px 3.5px)",
};

/** The mark under a pen button's glyph: its ink, as thick as its line, dashed as it is. */
export function penWidthMark(
  button: HTMLElement,
  pen: { color: string; width: number; highlighter: boolean; rimmed: boolean; dash?: ShapeDash },
): void {
  const mark = button.createSpan({ cls: "goodobsidian-tool-pen-width" });
  mark.toggleClass("is-highlighter", pen.highlighter);
  mark.toggleClass("is-rimmed", pen.rimmed);
  mark.setCssProps({
    "--gob-ink": pen.color,
    "--gob-ink-width": `${widthMarkThickness(pen.width)}px`,
    ...(pen.dash
      ? { "mask-image": MARK_MASKS[pen.dash], "-webkit-mask-image": MARK_MASKS[pen.dash] }
      : {}),
  });
}
