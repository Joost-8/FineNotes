/**
 * MathJax, which sets typed equations in print quality, as a file
 * downloaded on the first equation instead of bundled: it is 1.8 MB, most
 * of it the TeX font's outlines. The file is a whole Web Worker
 * (`canvas/mathjax-worker.ts`, built by `scripts/mathjax-runtime.mjs`) and
 * is used only when it is exactly the one pinned here.
 *
 * It lives in the vault's plugin folder, so vault sync brings it to the
 * other devices. Until it is there, and wherever it is not wanted, the
 * built-in layout sets every formula.
 *
 * PURE: no DOM, no Obsidian.
 */

import type { ModelAsset } from "../downloads/model-manifest";
import { t } from "../i18n/translate";

/** Where the file is published: the `mathjax-1` release of the templates repository. */
const RELEASE = "https://github.com/Joost-8/FineNotes-templates/releases/download/mathjax-1";

export const MATHJAX_RUNTIME: ModelAsset = {
  id: "mathjax",
  get label() {
    return t("surface.equation.typesetterLabel");
  },
  get purpose() {
    return t("surface.equation.typesetterPurpose");
  },
  version: "1",
  format: 1,
  folder: "equations",
  files: [
    {
      name: "fn-mathjax-1.js",
      url: `${RELEASE}/fn-mathjax-1.js`,
      bytes: 1_826_459,
      sha256: "0ce0ad23a518d43af8c1c3d849bc8d2b389dca89adff32bffb4ac50f7d76a1c7",
    },
  ],
};
