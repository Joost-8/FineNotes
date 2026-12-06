/** What the plugin and the MathJax worker say to each other (PURE: types and a tag). */

import type { MathLayout } from "./math-layout";

/** Marks the worker's messages, as the other workers' tags do. */
export const MATHJAX_TAG = "__finenotesMathJax";

export interface MathJaxRequest {
  id: number;
  tex: string;
  size: number;
}

export interface MathJaxReply {
  id: number;
  layout: MathLayout | null;
}
