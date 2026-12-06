/**
 * The worker the MathJax runtime file is (scripts/mathjax-runtime.mjs builds
 * it; never part of main.js). It sets one formula per message and answers
 * with its layout, or `null` where the built-in layout should set it.
 */

import { createMathJaxTypesetter } from "./mathjax-engine";
import { MATHJAX_TAG, type MathJaxReply, type MathJaxRequest } from "./mathjax-protocol";

interface WorkerScope {
  onmessage: ((event: MessageEvent<{ [MATHJAX_TAG]?: true } & MathJaxRequest>) => void) | null;
  postMessage(message: unknown): void;
}

const scope = self as unknown as WorkerScope;
const typeset = createMathJaxTypesetter();

scope.onmessage = (event) => {
  const request = event.data;
  if (!request || request[MATHJAX_TAG] !== true) return;
  const reply: MathJaxReply = { id: request.id, layout: typeset(request.tex, request.size) };
  scope.postMessage({ [MATHJAX_TAG]: true, ...reply });
};
