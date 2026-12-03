/**
 * Long work a slice at a time (FineNotes#275): the work that ran after the
 * pen rested held the main thread in one block, the notebook's move hash
 * for 550 ms and the reading's page hashes for 240 ms in the rig (CPU 6x
 * slower, a 69-page notebook).
 */

import { describe, expect, it } from "vitest";
import { blankPage, type Page } from "../../src/model/document";
import { payloadHash, payloadHashSteps } from "../../src/model/device-pages";
import { movedNotebook, movedNotebookSteps } from "../../src/model/device-pages-writer";
import { finish, runSliced } from "../../src/model/steps";
import { deviceStepSteps, nextDeviceStep } from "../../src/recognition/device-reading";

/** How many times `steps` yields before it is done, and its result. */
function count<T>(steps: Generator<unknown, T, unknown>): { yields: number; value: T } {
  let yields = 0;
  for (;;) {
    const step = steps.next();
    if (step.done) return { yields, value: step.value };
    yields++;
  }
}

describe("runSliced", () => {
  function* work(n: number): Generator<undefined, number, unknown> {
    for (let i = 0; i < n; i++) yield;
    return n;
  }

  it("gives the event loop back once a slice's time is up, and finishes", async () => {
    let t = 0;
    let pauses = 0;
    const done = await runSliced(
      (function* () {
        for (let i = 0; i < 10; i++) {
          t += 4;
          yield;
        }
        return "done";
      })(),
      { now: () => t, sliceMs: 6, pause: async () => void pauses++ },
    );
    expect(done).toEqual({ value: "done" });
    // 40 ms of work in slices of 6: a pause every second step.
    expect(pauses).toBe(5);
  });

  it("gives up at a pause when told to", async () => {
    let t = 0;
    let stop = false;
    const done = await runSliced(
      (function* () {
        for (;;) {
          t += 10;
          stop = t > 30;
          yield;
        }
      })(),
      { now: () => t, sliceMs: 6, pause: async () => {}, stop: () => stop },
    );
    expect(done).toBeNull();
  });

  it("is the same work as finish", () => {
    expect(finish(work(7))).toBe(7);
  });
});

describe("the move hash, a slice at a time", () => {
  it("yields every 16 KB, and gives the hash it always gave", () => {
    const text = "x".repeat(300_000);
    const { yields, value } = count(payloadHashSteps(text));
    expect(yields).toBe(18);
    expect(value).toBe(payloadHash(text));
    expect(value).toBe("129f31d18fb4c8a5");
    // Pinned to main's hash: two devices moving one notebook make the same id (#274).
    expect(payloadHash("v2:abc")).toBe("6b36a652bf38713f");
  });

  it("moves a notebook as movedNotebook does", () => {
    const loaded = `v2:${"A".repeat(200_000)}`;
    const { yields, value } = count(movedNotebookSteps("a.notebook.md", loaded));
    expect(yields).toBeGreaterThan(2);
    expect(value).toEqual(movedNotebook("a.notebook.md", loaded));
  });
});

describe("the next page to read, a page at a time", () => {
  const ink = (page: Page, id: string): Page => {
    page.strokes = [{ id, color: "#000", size: 2, tool: "pen", pts: [0, 0, 0.5, 9, 9, 0.5] }];
    return page;
  };

  it("yields before each page's hash and finds what nextDeviceStep finds", () => {
    const pages = Array.from({ length: 12 }, (_, i) => ink(blankPage(`p${i}`), `s${i}`));
    const read = new Map<string, string>();
    const hashOf = (page: Page): string => `h-${page.id}`;
    // Every page read but the last: all twelve are hashed to find it.
    for (const page of pages.slice(0, 11)) read.set(page.id, hashOf(page));
    const state = {
      pages,
      keys: pages.map((p) => p.id),
      entries: new Map(),
      hashOf,
      read,
      current: 0,
    };
    const { yields, value } = count(deviceStepSteps(state));
    expect(yields).toBe(12);
    expect(value).toEqual(nextDeviceStep(state));
    expect(value).toMatchObject({ kind: "read", key: "p11" });
  });
});
