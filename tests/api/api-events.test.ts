import { describe, expect, it } from "vitest";
import { ApiEvents, deepFreeze } from "../../src/api/api-events";
import type { ApiEvent } from "../../src/api/extension-api";

function bus() {
  const queue: (() => void)[] = [];
  const errors: [ApiEvent, unknown][] = [];
  const events = new ApiEvents({
    later: (deliver) => queue.push(deliver),
    onError: (event, error) => errors.push([event, error]),
  });
  const flush = () => {
    while (queue.length > 0) queue.shift()!();
  };
  return { events, queue, errors, flush };
}

describe("extension API events", () => {
  it("are delivered later, never inside the call that emits them", () => {
    const { events, flush } = bus();
    const heard: string[] = [];
    events.on("pen-down", (p) => heard.push(p.notebook));
    events.emit("pen-down", { notebook: "a.md" });
    expect(heard).toEqual([]);
    flush();
    expect(heard).toEqual(["a.md"]);
  });

  it("schedule nothing where nobody listens", () => {
    const { events, queue } = bus();
    events.emit("pen-up", { notebook: "a.md" });
    events.emitLatest("view-changed", { notebook: null });
    expect(queue).toHaveLength(0);
  });

  it("hand out frozen payloads, deeply", () => {
    const { events, flush } = bus();
    let got: unknown = null;
    events.on("stroke-saved", (p) => (got = p));
    events.emit("stroke-saved", {
      notebook: "a.md",
      page: 0,
      rect: { left: 1, top: 2, width: 3, height: 4 },
    });
    flush();
    const payload = got as { rect: object };
    expect(Object.isFrozen(payload)).toBe(true);
    expect(Object.isFrozen(payload.rect)).toBe(true);
  });

  it("keep going past a listener that throws, and report it once", () => {
    const { events, errors, flush } = bus();
    const heard: number[] = [];
    events.on("pen-down", () => {
      throw new Error("boom");
    });
    events.on("pen-down", () => heard.push(1));
    events.emit("pen-down", { notebook: "a.md" });
    events.emit("pen-down", { notebook: "a.md" });
    flush();
    expect(heard).toEqual([1, 1]);
    expect(errors).toHaveLength(1);
    expect(errors[0][0]).toBe("pen-down");
  });

  it("skip a listener removed before delivery, and removing twice is harmless", () => {
    const { events, flush } = bus();
    const heard: number[] = [];
    const off = events.on("pen-down", () => heard.push(1));
    events.emit("pen-down", { notebook: "a.md" });
    off();
    off();
    flush();
    expect(heard).toEqual([]);
    expect(events.count("pen-down")).toBe(0);
  });

  it("merge view changes until delivered, with the latest payload", () => {
    const { events, queue, flush } = bus();
    const heard: (string | null)[] = [];
    events.on("view-changed", (p) => heard.push(p.notebook));
    for (const notebook of ["a.md", "b.md", "c.md"])
      events.emitLatest("view-changed", { notebook });
    expect(queue).toHaveLength(1);
    flush();
    expect(heard).toEqual(["c.md"]);
    events.emitLatest("view-changed", { notebook: null });
    flush();
    expect(heard).toEqual(["c.md", null]);
  });

  it("deliver unload at once, then nothing more, queued events included", () => {
    const { events, flush } = bus();
    const heard: string[] = [];
    events.on("pen-down", () => heard.push("pen"));
    events.on("view-changed", () => heard.push("view"));
    events.on("unload", () => heard.push("unload"));
    events.emit("pen-down", { notebook: "a.md" });
    events.emitLatest("view-changed", { notebook: "a.md" });
    events.emitNowAndStop("unload", {});
    expect(heard).toEqual(["unload"]);
    flush();
    events.emit("pen-down", { notebook: "a.md" });
    events.on("pen-down", () => heard.push("late"));
    flush();
    expect(heard).toEqual(["unload"]);
  });
});

describe("deepFreeze", () => {
  it("freezes nested objects and arrays and returns its argument", () => {
    const value = { a: [{ b: 1 }], c: { d: 2 } };
    expect(deepFreeze(value)).toBe(value);
    expect(Object.isFrozen(value.a)).toBe(true);
    expect(Object.isFrozen(value.a[0])).toBe(true);
    expect(Object.isFrozen(value.c)).toBe(true);
    expect(deepFreeze(null)).toBeNull();
    expect(deepFreeze(3)).toBe(3);
  });
});
