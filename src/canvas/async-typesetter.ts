/**
 * A typesetter that sets formulas elsewhere (PURE): MathJax runs in a
 * worker (`view/mathjax-client.ts`), so a layout comes back later, while
 * the painter asks for it now and synchronously.
 *
 * The first time a formula is asked for, it is sent off and declined (the
 * built-in layout draws it meanwhile); when its layout comes back it is kept,
 * and `arrived` is called so the formulas are drawn again, now from here. A
 * formula the typesetter declined is kept as declined, so it is not sent
 * again. Kept answers are bounded: the oldest go first.
 */

import type { EquationTypesetter } from "./equation-paint";
import type { MathLayout } from "./math-layout";

/** Answers kept; a page of formulas is a few dozen. */
export const KEPT_ANSWERS = 512;

export function asyncTypesetter(
  request: (tex: string, size: number) => Promise<MathLayout | null>,
  arrived: () => void,
  kept = KEPT_ANSWERS,
): EquationTypesetter {
  const answers = new Map<string, MathLayout | null>();
  const asked = new Set<string>();
  return (tex, size) => {
    const key = `${size}|${tex}`;
    const answer = answers.get(key);
    if (answer !== undefined) return answer;
    if (asked.has(key)) return null;
    asked.add(key);
    const keep = (layout: MathLayout | null): void => {
      asked.delete(key);
      answers.set(key, layout);
      if (answers.size > kept) answers.delete(answers.keys().next().value as string);
      if (layout) arrived();
    };
    request(tex, size).then(keep, () => keep(null));
    return null;
  };
}
