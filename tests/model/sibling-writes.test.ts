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
