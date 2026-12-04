import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTLE_MS, type Timers, WordCheckTimer } from "../../src/view/word-check-timer";
import { CHECK_QUIET_MS, WriteHold } from "../../src/view/write-hold";

describe("WordCheckTimer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("checks once the wait is over", () => {
    const run = vi.fn();
    const timer = new WordCheckTimer(run, () => globalThis as unknown as Timers);
    timer.in(3000);
    expect(timer.waiting).toBe(true);
    vi.advanceTimersByTime(2999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(timer.waiting).toBe(false);
  });

  it("writing on restarts the wait: a landing cancels it, the next lift sets it again", () => {
    const run = vi.fn();
    const timer = new WordCheckTimer(run, () => globalThis as unknown as Timers);
    const hold = new WriteHold();
    // A word, a pause of 2 s inside it, then the rest of the word.
    hold.penDown(0);
    timer.cancel();
    hold.penUp(200);
    timer.in(hold.checkQuietIn(200));
    vi.advanceTimersByTime(2000);
    hold.penDown(2200);
    timer.cancel();
    vi.advanceTimersByTime(500);
    hold.penUp(2700);
    timer.in(hold.checkQuietIn(2700));
    vi.advanceTimersByTime(CHECK_QUIET_MS - 1);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("a page settled on is checked after the settle wait, a landing cancels it", () => {
    const run = vi.fn();
    const timer = new WordCheckTimer(run, () => globalThis as unknown as Timers);
    timer.settle();
    vi.advanceTimersByTime(SETTLE_MS);
    expect(run).toHaveBeenCalledTimes(1);
    timer.settle();
    timer.cancel();
    vi.advanceTimersByTime(SETTLE_MS * 2);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("setting it again replaces the check waiting, never adds one", () => {
    const run = vi.fn();
    const timer = new WordCheckTimer(run, () => globalThis as unknown as Timers);
    timer.in(1000);
    timer.in(3000);
    vi.advanceTimersByTime(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
