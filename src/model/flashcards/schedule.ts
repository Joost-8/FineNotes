/**
 * FSRS-6, the published spaced repetition formula, with its default weights
 * (the reference: open-spaced-repetition/py-fsrs, MIT). A card's memory is
 * how hard it is and how many days until it is 90 % remembered; that number
 * of days is the next interval.
 *
 * Pure. Every reader of the review logs must come to the same days, so a
 * change here is a change of the format.
 */

/** The default weights, w0 to w20. */
const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
  0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
] as const;
const STABILITY_MIN = 0.001;
/** No card is put off longer than this (a hundred years, as the reference). */
const MAX_INTERVAL = 36_500;

/** How a card was answered: 1 Again, 2 Hard, 3 Good, 4 Easy. */
export type Grade = 1 | 2 | 3 | 4;
export const GRADES: readonly Grade[] = [1, 2, 3, 4];
export const AGAIN: Grade = 1;

/** What is remembered of a card after an answer. */
export interface Memory {
  /** Days until the card is 90 % remembered. */
  stability: number;
  /** 1 (easy) to 10 (hard). */
  difficulty: number;
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/** After a card's first answer. */
export function firstMemory(grade: Grade): Memory {
  return {
    stability: Math.max(W[(grade - 1) as 0 | 1 | 2 | 3], STABILITY_MIN),
    difficulty: clamp(firstDifficulty(grade), 1, 10),
  };
}

/** After another answer, `days` days later (0: the same day). */
export function nextMemory(memory: Memory, grade: Grade, days: number): Memory {
  const stability =
    days < 1
      ? sameDay(memory, grade)
      : grade === AGAIN
        ? forgotten(memory, recall(memory, days))
        : remembered(memory, grade, recall(memory, days));
  return {
    stability: Math.max(stability, STABILITY_MIN),
    difficulty: nextDifficulty(memory, grade),
  };
}

/** The chance it is still remembered `days` days later, 0 to 1. */
export function recall(memory: Memory, days: number): number {
  const decay = -W[20];
  const factor = Math.pow(0.9, 1 / decay) - 1;
  return Math.pow(1 + (factor * Math.max(days, 0)) / memory.stability, decay);
}

/** Whole days until it should be asked again, at least one. */
export function intervalOf(memory: Memory): number {
  // At 90 % wanted, the interval is the stability itself.
  return clamp(roundTiesEven(memory.stability), 1, MAX_INTERVAL);
}

function roundTiesEven(value: number): number {
  const down = Math.floor(value);
  if (value - down !== 0.5) return Math.round(value);
  return down % 2 === 0 ? down : down + 1;
}

function sameDay({ stability }: Memory, grade: Grade): number {
  const grow = Math.exp(W[17] * (grade - 3 + W[18])) * Math.pow(stability, -W[19]);
  return stability * (grade === AGAIN ? grow : Math.max(grow, 1));
}

function remembered({ stability, difficulty }: Memory, grade: Grade, chance: number): number {
  const bonus = grade === 2 ? W[15] : grade === 4 ? W[16] : 1;
  return (
    stability *
    (1 +
      Math.exp(W[8]) *
        (11 - difficulty) *
        Math.pow(stability, -W[9]) *
        (Math.exp(W[10] * (1 - chance)) - 1) *
        bonus)
  );
}

function forgotten({ stability, difficulty }: Memory, chance: number): number {
  const long =
    W[11] *
    Math.pow(difficulty, -W[12]) *
    (Math.pow(stability + 1, W[13]) - 1) *
    Math.exp(W[14] * (1 - chance));
  return Math.min(long, stability / Math.exp(W[17] * W[18]));
}

function nextDifficulty({ difficulty }: Memory, grade: Grade): number {
  const change = -W[6] * (grade - 3);
  const damped = difficulty + ((10 - difficulty) * change) / 9;
  return clamp(W[7] * firstDifficulty(4) + (1 - W[7]) * damped, 1, 10);
}

function firstDifficulty(grade: Grade): number {
  return W[4] - Math.exp(W[5] * (grade - 1)) + 1;
}
