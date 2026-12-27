/** Which pages Make with AI sends. */

/** Most pages at once: they go as pictures. */
export const MOST_PAGES = 40;

/** Which of a notebook's pages go to the AI service. */
export interface PageChoice {
  kind: "current" | "some" | "all";
  /** Page numbers, from 1. */
  from: number;
  to: number;
}

/** The page numbers chosen, from 1, at most {@link MOST_PAGES}. `current`: the page in view, from 1. */
export function chosenPages(choice: PageChoice, current: number, count: number): number[] {
  if (count < 1) return [];
  const within = (n: number): number => Math.min(Math.max(Math.round(n) || 1, 1), count);
  if (choice.kind === "current") return [within(current)];
  const [a, b] = choice.kind === "all" ? [1, count] : [within(choice.from), within(choice.to)];
  const first = Math.min(a, b);
  return Array.from({ length: Math.min(Math.abs(b - a) + 1, MOST_PAGES) }, (_, i) => first + i);
}
