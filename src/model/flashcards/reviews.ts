/**
 * What was answered, and so what is due. Each device adds lines to a file of
 * its own (`{"card":"ab12cd34","at":1797654362000,"grade":3}`); reading them
 * all, in order of time, gives every card's memory. A line that cannot be
 * read (a write cut short, a newer version's) is passed over. The file is
 * kept twice, as `.jsonl` and as `.md` ({@link withLines}).
 *
 * Nothing about the schedule is stored: it follows from the answers. Pure.
 */

import {
  AGAIN,
  GRADES,
  type Grade,
  type Memory,
  firstMemory,
  intervalOf,
  nextMemory,
  recall,
} from "./schedule";

const DAY_MS = 86_400_000;
/** A day of study ends at four in the morning, so studying past midnight still counts as the evening before. */
const DAY_STARTS_MS = 4 * 3_600_000;

/** The moment it is asked: ms since 1970, and how far local time is ahead of UTC. */
export interface Now {
  at: number;
  utcOffsetMs: number;
}

export function nowOf(date: Date): Now {
  return { at: date.getTime(), utcOffsetMs: -date.getTimezoneOffset() * 60_000 };
}

const dayOf = (now: Now, at: number): number =>
  Math.floor((at + now.utcOffsetMs - DAY_STARTS_MS) / DAY_MS);

/** The next time a day of study starts, ms since 1970. */
export function tomorrowOf(date: Date): number {
  const next = new Date(date);
  next.setHours(4, 0, 0, 0);
  if (next.getTime() <= date.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime();
}

/** The line that records an answer. */
export function reviewLine(card: string, at: number, grade: Grade): string {
  return `${JSON.stringify({ card, at, grade })}\n`;
}

/** The line that takes back the answer given to `card` at `at`. */
export function undoLine(card: string, at: number): string {
  return `${JSON.stringify({ card, at, undo: true })}\n`;
}

/** The lines of `logs` that say something, each once, in the order they are met. */
export function linesOf(logs: readonly string[]): string[] {
  const lines = logs.flatMap((log) => log.split("\n")).map((line) => line.trim());
  return [...new Set(lines)].filter((line) => parsed(line) !== null);
}

/** `log` with those of `lines` it lacks at its end; nothing in it goes. */
export function withLines(log: string, lines: readonly string[]): string {
  const there = new Set(log.split("\n").map((line) => line.trim()));
  const missing = lines.filter((line) => !there.has(line));
  if (missing.length === 0) return log;
  // A line cut short (the app was stopped in the middle): the next starts anew.
  const start = log === "" || log.endsWith("\n") ? log : `${log}\n`;
  return `${start}${missing.join("\n")}\n`;
}

interface Answer {
  at: number;
  grade: Grade;
}

/** A card's memory, the day it was last asked and the last answer. */
interface Remembered {
  memory: Memory;
  day: number;
  grade: Grade;
}

/** What to study, in order. */
export interface StudyQueue {
  cards: string[];
  /** How many are due or new before the daily limit. */
  waiting: number;
}

/** Every answer of every device, by card, oldest first. */
export class Reviews {
  private readonly byCard = new Map<string, Answer[]>();

  /** Reads the logs of all devices. */
  static read(logs: readonly string[]): Reviews {
    const undone = new Set<string>();
    const answers: Array<Answer & { card: string }> = [];
    for (const line of logs.flatMap((log) => log.split("\n"))) {
      const entry = parsed(line);
      if (!entry) continue;
      const { card, at, grade, undo } = entry;
      if (typeof card !== "string" || typeof at !== "number") continue;
      if (undo === true) undone.add(`${at} ${card}`);
      else if (GRADES.includes(grade as Grade)) answers.push({ card, at, grade: grade as Grade });
    }
    const reviews = new Reviews();
    for (const { card, at, grade } of answers) {
      if (!undone.has(`${at} ${card}`)) reviews.add(card, at, grade);
    }
    return reviews;
  }

  /** The same for the same answers, in whatever order they were read. */
  key(): string {
    return JSON.stringify([...this.byCard].sort(([a], [b]) => (a < b ? -1 : 1)));
  }

  /** An answer given now. The same one twice (a sync's copy of a log) counts once. */
  add(card: string, at: number, grade: Grade): void {
    const list = this.byCard.get(card) ?? [];
    if (list.some((answer) => answer.at === at)) return;
    const later = list.findIndex((answer) => answer.at > at);
    list.splice(later < 0 ? list.length : later, 0, { at, grade });
    this.byCard.set(card, list);
  }

  /** Takes an answer back. */
  undo(card: string, at: number): void {
    const left = (this.byCard.get(card) ?? []).filter((answer) => answer.at !== at);
    if (left.length > 0) this.byCard.set(card, left);
    else this.byCard.delete(card);
  }

  private remembered(card: string, now: Now): Remembered | null {
    let state: Remembered | null = null;
    for (const { at, grade } of this.byCard.get(card) ?? []) {
      const day = dayOf(now, at);
      const memory: Memory = state
        ? nextMemory(state.memory, grade, day - state.day)
        : firstMemory(grade);
      state = { memory, day, grade };
    }
    return state;
  }

  /** Whole days until the card is asked, 0 for today; null for one never answered. */
  daysLeft(card: string, now: Now): number | null {
    const state = this.remembered(card, now);
    return state ? Math.max(0, dueDay(state) - dayOf(now, now.at)) : null;
  }

  /** Days until the card comes back after Again, Hard, Good, Easy now (0: today). */
  choices(card: string, now: Now): number[] {
    const before = this.remembered(card, now);
    return GRADES.map((grade) => {
      if (grade === AGAIN) return 0;
      if (!before) return intervalOf(firstMemory(grade));
      return intervalOf(nextMemory(before.memory, grade, dayOf(now, now.at) - before.day));
    });
  }

  /**
   * What to study of `cards` (in the decks' order): first the due ones,
   * nearest to being forgotten first, then the new ones. `limit` is how many
   * cards a day, today's answered ones counted; a card answered Again today
   * was counted already and always comes back.
   */
  queue(cards: readonly string[], now: Now, limit = Infinity): StudyQueue {
    const today = dayOf(now, now.at);
    const again: string[] = [];
    const due: Array<{ card: string; chance: number }> = [];
    const fresh: string[] = [];
    for (const card of cards) {
      const state = this.remembered(card, now);
      if (!state) fresh.push(card);
      else if (dueDay(state) > today) continue;
      else if (state.grade === AGAIN && state.day === today) again.push(card);
      else due.push({ card, chance: recall(state.memory, today - state.day) });
    }
    due.sort((a, b) => a.chance - b.chance);
    const studied = cards.filter((card) =>
      this.byCard.get(card)?.some((answer) => dayOf(now, answer.at) === today),
    ).length;
    const asked = [...due.map((one) => one.card), ...fresh].slice(0, Math.max(0, limit - studied));
    return { cards: [...asked, ...again], waiting: again.length + due.length + fresh.length };
  }
}

/** The day it is due: the same day after Again, else the interval on. */
function dueDay({ memory, day, grade }: Remembered): number {
  return grade === AGAIN ? day : day + intervalOf(memory);
}

function parsed(line: string): Record<string, unknown> | null {
  if (line.trim() === "") return null;
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
