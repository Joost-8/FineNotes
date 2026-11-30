import { PEN_ICON_BOX, inkNeedsRim, penIconParts, sampleStroke } from "./pen-glyphs";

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

/** The tilted pen and its split-facet tip, shared by the toolbar and saved pens. */
export function penGlyph(pen: string, color: string, doc: Document = activeDocument): SVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${PEN_ICON_BOX} ${PEN_ICON_BOX}`);
  svg.setAttribute("width", String(PEN_ICON_BOX));
  svg.setAttribute("height", String(PEN_ICON_BOX));
  svg.setAttribute("aria-hidden", "true");
  const darkInk = inkNeedsRim(color, true);
  const lightInk = !darkInk && inkNeedsRim(color, false);
  const rim = darkInk ? "goodobsidian-pen-rim-dark" : lightInk ? "goodobsidian-pen-rim-light" : "";
  const facet = pen === "highlighter" ? " is-highlighter" : darkInk ? " is-dark-ink" : "";
  for (const part of penIconParts(pen)) {
    const path = doc.createElementNS(SVG_NS, "path");
    for (const [name, value] of Object.entries(part.attrs)) path.setAttribute(name, value);
    if (part.ink) path.setAttribute("fill", color);
    if (part.ink === "base" && rim) path.setAttribute("class", rim);
    if (part.ink === "facet") {
      path.setAttribute("class", `goodobsidian-pen-ink-facet${facet}`);
      path.setAttribute("color", color);
    }
    svg.append(path);
  }
  return svg;
}
