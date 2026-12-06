import { describe, expect, it } from "vitest";
import { SiblingWrites } from "../../src/model/sibling-writes";

describe("writes by this device's views of one notebook (#426)", () => {
  it("keeps a view in step with its own writes, and not with another's", () => {
    const writes = new SiblingWrites();
    let left = writes.count("P/a");
    let right = writes.count("P/a");
    left = writes.wrote("P/a", left);
    expect(left).toBe(writes.count("P/a"));
    expect(right).not.toBe(writes.count("P/a"));
    // A view behind stays behind when it writes, until it reads.
    right = writes.wrote("P/a", right);
    expect(right).not.toBe(writes.count("P/a"));
    expect(left).not.toBe(writes.count("P/a"));
  });

  it("runs one folder's steps one at a time, in order, a failed one included", async () => {
    const writes = new SiblingWrites();
    const log: string[] = [];
    const step =
      (name: string, fail = false) =>
      async () => {
        log.push(`${name} begins`);
        await new Promise((r) => setTimeout(r, 2));
        log.push(`${name} ends`);
        if (fail) throw new Error(name);
      };
    const a = writes.queue("P/a", step("a", true));
    const b = writes.queue("P/a", step("b"));
    const other = writes.queue("P/b", step("c"));
    await expect(a).rejects.toThrow("a");
    await Promise.all([b, other, writes.settled("P/a")]);
    expect(log.indexOf("a ends")).toBeLessThan(log.indexOf("b begins"));
    // Another notebook's steps do not wait.
    expect(log.indexOf("c begins")).toBeLessThan(log.indexOf("a ends"));
  });

  it("counts each notebook's folder apart", () => {
    const writes = new SiblingWrites();
    writes.wrote("P/a", 0);
    expect(writes.count("P/b")).toBe(0);
  });

  it("hands every view of a notebook one clock, per device", () => {
    const writes = new SiblingWrites();
    const clock = writes.clock("P/a", "laptop-1");
    expect(writes.clock("P/a", "laptop-1")).toBe(clock);
    expect(writes.clock("P/b", "laptop-1")).not.toBe(clock);
    expect(writes.clock("P/a", "ipad-2")).not.toBe(clock);
    expect(clock.next()).not.toBe(writes.clock("P/a", "laptop-1").next());
  });
});
