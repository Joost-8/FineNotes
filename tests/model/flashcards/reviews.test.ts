import { describe, expect, it } from "vitest";
import {
  type Now,
  Reviews,
  nowOf,
  reviewLine,
  tomorrowOf,
  undoLine,
} from "../../../src/model/flashcards/reviews";
import {
  GRADES,
  type Grade,
  type Memory,
  firstMemory,
  intervalOf,
  nextMemory,
} from "../../../src/model/flashcards/schedule";

const DAY = 86_400_000;
/** Noon UTC on day `d`. */
const noon = (d: number): Now => ({ at: d * DAY + DAY / 2, utcOffsetMs: 0 });

describe("the schedule", () => {
  it("matches the reference's memory (py-fsrs test_memo_state)", () => {
    const last = [0, 1, 3, 8, 21].reduce((m, days) => nextMemory(m, 3, days), firstMemory(1));
    expect(last.stability).toBeCloseTo(53.62691, 4);
    expect(last.difficulty).toBeCloseTo(6.3574867, 4);
  });

  it("matches the reference's intervals (py-fsrs test_review_card)", () => {
    let memory = nextMemory(firstMemory(3), 3, 0);
    const got = [intervalOf(memory)];
    const good = (): void => {
      memory = nextMemory(memory, 3, intervalOf(memory));
      got.push(intervalOf(memory));
    };
    for (let i = 0; i < 4; i++) good();
    memory = nextMemory(memory, 1, intervalOf(memory));
    memory = nextMemory(nextMemory(memory, 1, 0), 3, 0);
    got.push(intervalOf(memory));
    for (let i = 0; i < 4; i++) good();
    expect(got).toEqual([2, 11, 46, 163, 498, 2, 4, 7, 12, 21]);
  });

  it("never brings a card back sooner for a better answer", () => {
    for (const start of GRADES) {
      for (const days of [0, 1, 5, 40, 900]) {
        const after = GRADES.map((g) => intervalOf(nextMemory(firstMemory(start), g, days)));
        expect(after).toEqual([...after].sort((a, b) => a - b));
      }
    }
  });

  it("makes a card always Easy the easiest there is", () => {
    let memory: Memory = firstMemory(4);
    for (let i = 0; i < 9; i++) memory = nextMemory(memory, 4, 0);
    expect(memory.difficulty).toBe(1);
  });
});

describe("the answers", () => {
  it("read back from a log, bad lines passed over and a synced copy counted once", () => {
    const log =
      reviewLine("a", noon(10).at, 3) +
      '{"card":"a","at":12\n\nnonsense\nnull\n{"card":"b","at":5,"grade":9}\r\n' +
      reviewLine("c", noon(10).at, 1);
    const reviews = Reviews.read([log, log]);
    expect(reviews.daysLeft("a", noon(10))).toBe(2);
    expect(reviews.daysLeft("a", noon(12))).toBe(0);
    expect(reviews.daysLeft("b", noon(10))).toBeNull();
    expect(reviews.daysLeft("c", noon(10))).toBe(0);
  });

  it("are written as the format says", () => {
    expect(reviewLine("ab12cd34", 1797654362000, 3)).toBe(
      '{"card":"ab12cd34","at":1797654362000,"grade":3}\n',
    );
    expect(undoLine("ab12cd34", 1797654362000)).toBe(
      '{"card":"ab12cd34","at":1797654362000,"undo":true}\n',
    );
  });

  it("of two devices add up in order of time", () => {
    const line = (day: number, grade: Grade = 3): string => reviewLine("a", noon(day).at, grade);
    const both = Reviews.read([line(10) + line(20), line(12)]);
    const one = Reviews.read([line(10) + line(12) + line(20)]);
    expect(both.choices("a", noon(25))).toEqual(one.choices("a", noon(25)));
    expect(both.daysLeft("a", noon(20))).toBe(one.daysLeft("a", noon(20)));
  });

  it("taken back never happened", () => {
    const { at } = noon(10);
    const read = Reviews.read([undoLine("a", at) + reviewLine("a", at, 4)]);
    expect(read.daysLeft("a", noon(10))).toBeNull();
    const reviews = new Reviews();
    reviews.add("a", at, 4);
    reviews.undo("a", at);
    expect(reviews.daysLeft("a", noon(10))).toBeNull();
  });

  it("count for the evening before until four in the morning", () => {
    const hour = 3_600_000;
    const reviews = new Reviews();
    reviews.add("a", 11 * DAY, 2); // 1:00 at night in Amsterdam: still day 10, back on day 11
    expect(reviews.daysLeft("a", { at: 11 * DAY, utcOffsetMs: hour })).toBe(1);
    expect(reviews.daysLeft("a", { at: 11 * DAY + 3 * hour, utcOffsetMs: hour })).toBe(0);
    const evening = new Date(2026, 11, 24, 23, 30);
    expect(new Date(tomorrowOf(evening))).toEqual(new Date(2026, 11, 25, 4));
    expect(new Date(tomorrowOf(new Date(2026, 11, 25, 1)))).toEqual(new Date(2026, 11, 25, 4));
    expect(nowOf(evening).utcOffsetMs).toBe(-evening.getTimezoneOffset() * 60_000);
  });

  it("put due cards before new ones, within the daily limit", () => {
    const reviews = new Reviews();
    reviews.add("later", noon(9).at, 4);
    reviews.add("shaky", noon(1).at, 2);
    reviews.add("firm", noon(1).at, 4);
    const cards = ["n1", "later", "firm", "n2", "shaky"];
    expect(reviews.queue(cards, noon(10))).toEqual({
      cards: ["shaky", "firm", "n1", "n2"],
      waiting: 4,
    });
    expect(reviews.queue(cards, noon(10), 3)).toEqual({
      cards: ["shaky", "firm", "n1"],
      waiting: 4,
    });
    // One answered today takes one of the three.
    reviews.add("shaky", noon(10).at, 3);
    expect(reviews.queue(cards, noon(10), 3).cards).toEqual(["firm", "n1"]);
    // Answered Again, it was counted already and still comes back.
    reviews.add("firm", noon(10).at, 1);
    expect(reviews.queue(cards, noon(10), 2).cards).toEqual(["firm"]);
  });

  it("say on the buttons when the card comes back", () => {
    const reviews = new Reviews();
    expect(reviews.choices("a", noon(10))).toEqual([0, 1, 2, 8]);
    reviews.add("a", noon(10).at, 3);
    const said = reviews.choices("a", noon(12));
    reviews.add("a", noon(12).at, 3);
    expect(reviews.daysLeft("a", noon(12))).toBe(said[2]);
  });
});
