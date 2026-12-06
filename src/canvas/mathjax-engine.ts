/**
 * Typeset formulas: LaTeX set by MathJax into an SVG, read into a
 * {@link MathLayout} (`canvas/svg-layout`) that the equation painter draws
 * like any other. MathJax runs without a DOM (its own lite tree), so a
 * formula is set the same way on a desktop, an iPad and a phone, from the
 * same TeX outlines, whatever fonts the device has.
 *
 * Never part of main.js: MathJax is 1.8 MB. This module is built with its
 * worker (`mathjax-worker.ts`) into a file of its own
 * (`scripts/mathjax-runtime.mjs`), downloaded on the first equation
 * (`canvas/mathjax-asset.ts`, `view/mathjax-client.ts`). The build fails if
 * main.js reaches it (esbuild.config.mjs).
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
    // Labels and equation numbers are the document's: forget the last formula's.
    input.reset();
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
/**
 * Commands that define commands, in packages that stay in (ams, mathtools,
 * extpfeil, and the core's own): a definition would outlive its formula and
 * change every formula set after it. Such a formula goes to the built-in
 * layout.
 */
const DEFINES =
  /\\(?:(?:re)?newcommand|providecommand|(?:re)?newenvironment|[gexl]?def|let|DeclareMathOperator|DeclarePairedDelimiter\w*|Newextarrow|(?:re)?newtagform)(?![a-zA-Z])/;

export function createMathJaxTypesetter(): EquationTypesetter {
  // undefined: not made yet; null: MathJax could not be set up on this device.
  let engine: Engine | null | undefined;
  return (tex, size) => {
    const source = unwrapMath(tex);
    if (source.trim() === "" || !(size > 0) || DEFINES.test(source)) return null;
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
