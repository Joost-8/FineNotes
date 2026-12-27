/** A run through some cards. A card answered Again comes back a few cards later. */

import { AGAIN, type Grade } from "./schedule";

interface Step {
  card: string;
  /** When it was answered, to take the answer back by. */
  at: number;
  /** As they were before it. */
  queue: string[];
  done: number;
}

export class StudyRun {
  /** The answer shows. */
  shown = false;
  /** Cards answered for today: Hard, Good or Easy. */
  done = 0;
  private queue: string[];
  private steps: Step[] = [];

  constructor(cards: readonly string[]) {
    this.queue = [...cards];
  }

  /** The card asked now. */
  get current(): string | undefined {
    return this.queue[0];
  }

  get total(): number {
    return this.done + this.queue.length;
  }

  get canUndo(): boolean {
    return this.steps.length > 0;
  }

  /** The current card was answered at `at`. */
  answered(grade: Grade, at: number): void {
    const [card, ...rest] = this.queue;
    if (card === undefined) return;
    this.steps.push({ card, at, queue: this.queue, done: this.done });
    if (grade === AGAIN) rest.splice(4, 0, card);
    else this.done++;
    this.queue = rest;
    this.shown = false;
  }

  /** Back to before the last answer, which is returned. */
  undo(): { card: string; at: number } | null {
    const last = this.steps.pop();
    if (!last) return null;
    this.queue = last.queue;
    this.done = last.done;
    this.shown = true;
    return last;
  }

  /** A card deleted while studying is asked no more. */
  drop(card: string): void {
    const without = (queue: string[]): string[] => queue.filter((one) => one !== card);
    this.queue = without(this.queue);
    this.steps = this.steps
      .filter((step) => step.card !== card)
      .map((step) => ({ ...step, queue: without(step.queue) }));
    this.shown = false;
  }
}

/** A number of days as a person says it: days, months from 45, years from 365. */
export function spanOf(days: number): { count: number; unit: "days" | "months" | "years" } {
  if (days < 45) return { count: days, unit: "days" };
  if (days < 365) return { count: Math.round(days / 30.4), unit: "months" };
  return { count: Math.round(days / 36.5) / 10, unit: "years" };
}
