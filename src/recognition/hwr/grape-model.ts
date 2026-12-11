/**
 * Grape (the handwriting recognizer model) as this build expects it: the
 * file published at Joost-8/Grape, pinned by size and SHA-256, and the model
 * format this build reads (bundle.ts). Downloaded on first use
 * (downloads/model-store.ts) into the plugin's `handwriting/grape-3/`
 * folder, or written there from the copy built into main.js
 * (view/grape-bundle.ts).
 *
 * PURE: data only.
 */

import type { ModelAsset } from "../../downloads/model-manifest";
import { t } from "../../i18n/translate";
import { BUNDLE_FORMAT_INPUT } from "./bundle";

/**
 * Grape 3.0, as published at Joost-8/Grape (Apache 2.0): Grape 2's 5x192
 * network on Bezier curves (curves.ts), trained again with donated
 * handwriting and six maths signs (∑∫≤≥√π). A new id and folder: a model
 * learned from Grape 2 cannot read with it, so it stays in Grape 2's folder
 * and the writer is offered to learn again (`newGrapeOfferDue`).
 */
export const GRAPE_MODEL: ModelAsset = {
  id: "grape-3",
  get label() {
    return t("ai.grape.label");
  },
  get purpose() {
    return t("ai.grape.purpose");
  },
  version: "3.0",
  format: BUNDLE_FORMAT_INPUT,
  folder: "handwriting/grape-3",
  files: [
    {
      name: "grape-3.0.bin",
      url: "https://github.com/Joost-8/Grape/releases/download/v3.0/grape-3.0.bin",
      bytes: 5_689_783,
      sha256: "0c741ecfb27158702c5656d2ca28d48d3ecc29865690c72c8ef6cd400472bc59",
    },
  ],
  prefix: "grape-",
  suffix: ".bin",
};
