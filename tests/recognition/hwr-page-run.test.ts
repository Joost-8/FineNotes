/**
 * A page's reading stops between two lines when the pen lands (FineNotes#275),
 * and one that is not stopped reads as before.
 */

import { describe, expect, it } from "vitest";
import { ReadingStoppedError, pageRun, wasStopped } from "../../src/recognition/hwr/page-run";

/** A reading of `lines` lines that counts the steps it took. */
function reading(lines: number): {
  steps: Generator<undefined, string, unknown>;
  taken: () => number;
} {
  let taken = 0;
  function* steps(): Generator<undefined, string, unknown> {
    for (let i = 0; i < lines; i++) {
      yield;
      taken++;
    }
    return "read";
  }
  return { steps: steps(), taken: () => taken };
}

const turn = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

describe("a page's reading, a line at a time", () => {
  it("lets the event loop in before each step, and reads it all", async () => {
    const { steps, taken } = reading(4);
    let pauses = 0;
    const run = pageRun(steps, async () => void pauses++);
    await expect(run.done).resolves.toBe("read");
    expect(taken()).toBe(4);
    expect(pauses).toBe(5);
  });

  it("stops at the next line when told to, taking no step after", async () => {
    const { steps, taken } = reading(100);
    const run = pageRun(steps, turn);
    setTimeout(() => run.stop(), 0);
    const error = await run.done.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReadingStoppedError);
    const at = taken();
    expect(at).toBeLessThan(5);
    await turn();
    expect(taken()).toBe(at);
  });

  it("tells a stopped reading from one that failed, across the worker too", () => {
    expect(wasStopped(new ReadingStoppedError())).toBe(true);
    // The worker sends the message alone (client.ts makes an Error of it).
    expect(wasStopped(new Error(ReadingStoppedError.text))).toBe(true);
    expect(wasStopped(new Error("the recogniser did not answer within 180 s"))).toBe(false);
  });
});
