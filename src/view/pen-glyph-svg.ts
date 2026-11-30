import { PEN_ICON_BOX, inkNeedsRim, sampleStroke } from "./pen-glyphs";
import { FINE_NOTES_PEN_SVGS } from "./icon-pack";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * A pen's sample stroke as an SVG element `width` × `height` px: a wave in
 * the pen's own character (`sampleStroke`, as the width popover's preview
 * draws it), `thickness` px at its fullest, in `color`. A highlighter is
 * drawn at `highlighterOpacity`. The paper under it is the caller's.
 */
export function penSample(
  pen: string,
  color: string,
  thickness: number,
  width: number,
  height: number,
  highlighterOpacity: number,
  doc: Document = activeDocument,
): SVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("aria-hidden", "true");
  const shape = sampleStroke(pen, thickness, width, height);
  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("d", shape.d);
  path.setAttribute("stroke-linejoin", "round");
  if (shape.strokeWidth === undefined) {
    path.setAttribute("fill", color);
  } else {
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", color);
    path.setAttribute("stroke-width", shape.strokeWidth.toFixed(2));
    path.setAttribute("stroke-linecap", shape.cap ?? "round");
  }
  if (pen === "highlighter") path.setAttribute("opacity", String(highlighterOpacity));
  svg.append(path);
  return svg;
}

/**
 * A pen type's icon as an SVG element: an outline of the pen, its tip in the
 * ink it writes with (pen-glyphs.ts). Ink that would vanish into the surface
 * gets a rim in the icon's colour; its lines are drawn in the icon's colour
 * outright. The toolbar and the settings' saved pens share it.
 */
export function penGlyph(pen: string, color: string, doc: Document = activeDocument): SVGElement {
  const raw = FINE_NOTES_PEN_SVGS[pen] ?? FINE_NOTES_PEN_SVGS.fountain;
  const host = doc.createElement("div");
  host.innerHTML = raw;
  const svg = host.firstElementChild as SVGElement | null;
  if (!svg) {
    const fallback = doc.createElementNS(SVG_NS, "svg");
    fallback.setAttribute("viewBox", `0 0 ${PEN_ICON_BOX} ${PEN_ICON_BOX}`);
    return fallback;
  }
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "24");
  svg.setAttribute("aria-hidden", "true");
  const dark = doc.body.hasClass("theme-dark");
  const rim = inkNeedsRim(color, dark);
  svg.style.setProperty("--ink", color);
  svg.style.setProperty("--hl", color);
  svg.style.setProperty(
    "--ink-facet",
    rim && dark
      ? `color-mix(in srgb, ${color}, #ffffff 14%)`
      : dark
        ? `color-mix(in srgb, ${color}, #181a20 12%)`
        : `color-mix(in srgb, ${color}, #241c1a 16%)`,
  );
  svg.style.setProperty(
    "--hl-facet",
    dark
      ? `color-mix(in srgb, ${color}, #181a20 12%)`
      : `color-mix(in srgb, ${color}, #241c1a 12%)`,
  );
  if (rim) {
    const tip = svg.querySelector<SVGElement>('[fill^="var(--ink"], [fill^="var(--hl"]');
    if (tip) {
      tip.setAttribute("stroke", "currentColor");
      tip.setAttribute("stroke-width", "1.1");
      tip.setAttribute("stroke-linejoin", "round");
      tip.style.paintOrder = "stroke fill";
    }
  }
  return svg;
}
