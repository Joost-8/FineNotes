/**
 * Typeset formulas: LaTeX set by MathJax into an SVG, read into a
 * {@link MathLayout} (`canvas/svg-layout`) that the equation painter draws
 * like any other. MathJax comes with the plugin and runs without a DOM
 * (its own lite tree), so a formula is set the same way on a desktop, an iPad
 * and a phone, from the same TeX outlines, whatever fonts the device has;
 * Obsidian's own MathJax, which draws with web fonts in the page, is not
 * used.
 *
 * Loaded on demand (`main.ts` imports this module with `import()`), and
 * MathJax itself is set up on the first formula, not at start.
 *
 * Not pure (it holds MathJax), and so not under test: the reading of the SVG
 * it writes is, in `svg-layout`.
 */

import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { AllPackages } from "mathjax-full/js/input/tex/AllPackages.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import type { LiteElement } from "mathjax-full/js/adaptors/lite/Element.js";
import { unwrapMath } from "../model/latex";
import type { EquationTypesetter } from "./equation-paint";
import type { MathLayout } from "./math-layout";
import { type SvgReader, svgToLayout } from "./svg-layout";

/**
 * The em and ex MathJax is told: only their ratio matters here, as the
 * outlines are scaled to the formula's size from the SVG's own units.
 */
const EM = 16;
const EX = 8;
/**
 * Packages left out: the first five need a page or a loader that a lite tree
 * does not have; the rest define macros or options that would outlive their
 * formula and change every equation set after it, in any notebook.
 */
const LEFT_OUT = new Set([
  "bussproofs",
  "autoload",
  "require",
  "noerrors",
  "noundefined",
  "newcommand",
  "configmacros",
  "begingroup",
  "setoptions",
]);

/** `source` as a layout at `size`, or `null` when MathJax or the reading of its SVG declines. */
type Engine = (source: string, size: number) => MathLayout | null;

function makeEngine(): Engine {
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const input = new TeX({ packages: AllPackages.filter((name) => !LEFT_OUT.has(name)) });
  // Each SVG carries the outlines it uses, so it stands alone.
  const output = new SVG({ fontCache: "local" });
  const doc = mathjax.document("", { InputJax: input, OutputJax: output });
  // Text between elements is read as `#text` and passed over before any attribute is asked of it.
  const reader: SvgReader<LiteElement> = {
    kind: (node) => adaptor.kind(node),
    attr: (node, name) => {
      const value: unknown = adaptor.getAttribute(node, name);
      return typeof value === "string" ? value : undefined;
    },
    children: (node) => adaptor.childNodes(node) as LiteElement[],
  };
  return (source, size) => {
    const container = doc.convert(source, {
      display: true,
      em: EM,
      ex: EX,
      containerWidth: 80 * EM,
    }) as LiteElement;
    const svg = reader.children(container).find((node) => reader.kind(node) === "svg");
    return svg ? svgToLayout(svg, reader, size, EM / EX) : null;
  };
}

/**
 * A typesetter for `setEquationTypesetter`. A formula MathJax cannot read
 * (an unknown command, a brace left open) or that comes out as something the
 * reading does not draw gives `null`, and the built-in layout sets it.
 */
export function createMathJaxTypesetter(): EquationTypesetter {
  // undefined: not made yet; null: MathJax could not be set up on this device.
  let engine: Engine | null | undefined;
  return (tex, size) => {
    const source = unwrapMath(tex);
    if (source.trim() === "" || !(size > 0)) return null;
    if (engine === undefined) {
      try {
        engine = makeEngine();
      } catch {
        engine = null;
      }
    }
    if (engine === null) return null;
    try {
      return engine(source, size);
    } catch {
      return null;
    }
  };
}
