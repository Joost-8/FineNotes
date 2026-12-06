/**
 * A typesetter that loads the real one on the first formula (PURE).
 *
 * MathJax takes about half a second to set up, so it is not loaded when the
 * plugin starts, only when a formula is first drawn. Until it is there this
 * typesetter declines (the built-in layout draws the formula); once it is,
 * `install` puts it in place, which redraws the formulas already shown. A
 * load that fails leaves the built-in layout for good.
 */

import type { EquationTypesetter } from "./equation-paint";

export function lazyTypesetter(
  load: () => Promise<EquationTypesetter>,
  install: (typesetter: EquationTypesetter) => void,
  failed: (error: unknown) => void = () => {},
): EquationTypesetter {
  let started = false;
  return () => {
    if (!started) {
      started = true;
      load().then(install, failed);
    }
    return null;
  };
}
