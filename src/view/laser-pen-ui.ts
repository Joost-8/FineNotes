/**
 * How a saved laser pointer looks where a saved pen shows (FineNotes#374):
 * its glyph (the laser's own pointer, with a dot of its colour at the tip)
 * for the bar, the saved pens' popover and the pen dialog; its sample (a
 * glowing line with a white core, as the page draws it) for the dialog's
 * preview and the settings' list; and the Hold switch the dialog shows for
 * a laser.
 */

import { setIcon } from "obsidian";
import { t } from "../i18n/translate";
import { LASER_DEFAULT_WIDTH, isLaserPen } from "../model/saved-laser";
import { type SavedPen, sampleThickness } from "../model/saved-pens";
import { penGlyph, penSample } from "./pen-glyph-svg";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The laser's own icon, as the pen menu's laser row has it. */
export const LASER_ICON = "pointer";

/**
 * The laser's glyph: the pointer icon, with a dot of `color` at its tip,
 * the colour the trail is drawn in (the icon itself stays the theme's).
 */
export function laserGlyph(color: string): HTMLElement {
  const glyph = createSpan({
    cls: "goodobsidian-laser-glyph",
    attr: { "aria-hidden": "true" },
  });
  setIcon(glyph, LASER_ICON);
  glyph
    .createSpan({ cls: "goodobsidian-laser-glyph-dot" })
    .setCssStyles({ backgroundColor: color });
  return glyph;
}

/**
 * A laser's sample: one wave across the strip, a soft glow of `color` and a
 * white core `width` px wide, as the page draws a laser's trail. The glow
 * grows with the core, as on the page.
 */
export function laserSample(
  color: string,
  width: number,
  boxW: number,
  boxH: number,
  doc: Document = activeDocument,
): SVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${boxW} ${boxH}`);
  svg.setAttribute("width", String(boxW));
  svg.setAttribute("height", String(boxH));
  svg.setAttribute("aria-hidden", "true");
  const pad = Math.min(24, boxW / 8);
  const mid = boxH / 2;
  const amp = boxH / 5;
  const d =
    `M ${pad} ${mid} C ${boxW * 0.3} ${mid - amp * 2}, ${boxW * 0.4} ${mid + amp * 2}, ` +
    `${boxW / 2} ${mid} S ${boxW * 0.7} ${mid - amp * 2}, ${boxW - pad} ${mid}`;
  const scale = width / LASER_DEFAULT_WIDTH;
  const strokes: Array<{ stroke: string; width: number; opacity: number }> = [
    { stroke: color, width: 12 * scale, opacity: 0.22 },
    { stroke: color, width: 5 * scale, opacity: 0.75 },
    { stroke: "#ffffff", width, opacity: 1 },
  ];
  for (const s of strokes) {
    const path = doc.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", s.stroke);
    path.setAttribute("stroke-width", s.width.toFixed(2));
    path.setAttribute("stroke-opacity", String(s.opacity));
    path.setAttribute("stroke-linecap", "round");
    svg.append(path);
  }
  return svg;
}

/** A saved pen's glyph, a laser's included; `color` is the ink as shown (a pen's may be night-mapped). */
export function savedPenGlyph(
  pen: SavedPen,
  color = pen.color,
  doc: Document = activeDocument,
): Element {
  return isLaserPen(pen) ? laserGlyph(pen.color) : penGlyph(pen.type, color, doc);
}

/** A saved pen's sample stroke on a `boxW` × `boxH` strip, a laser's glowing trail included. */
export function savedPenSample(
  pen: SavedPen,
  boxW: number,
  boxH: number,
  highlighterAlpha: number,
  doc: Document = activeDocument,
): SVGElement {
  if (isLaserPen(pen)) return laserSample(pen.color, pen.size, boxW, boxH, doc);
  return penSample(pen.type, pen.color, sampleThickness(pen), boxW, boxH, highlighterAlpha, doc);
}

/**
 * The dialog's Hold switch for a laser: the laser pill's own timer button
 * (one symbol for one meaning), on while the trail holds before fading.
 * It sits in the width row, where a pen's mm field is.
 */
export function laserHoldSwitch(
  parent: HTMLElement,
  onToggle: () => void,
): (hold: boolean) => void {
  const button = parent.createEl("button", {
    cls: "clickable-icon goodobsidian-pen-modal-hold",
  });
  setIcon(button, "timer");
  const name = t("toolbar.laser.sustain");
  button.setAttribute("aria-label", name);
  button.setAttribute("title", name);
  button.addEventListener("click", onToggle);
  return (hold: boolean): void => {
    button.toggleClass("is-active", hold);
    button.setAttribute("aria-pressed", String(hold));
  };
}
