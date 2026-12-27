import type { Workspace } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import { newHomeLeaf } from "../../src/view/home-leaf";

const fake = (parts: Record<string, unknown>) =>
  ({ getLeaf: vi.fn(() => "a tab"), ...parts }) as unknown as Workspace;

describe("newHomeLeaf", () => {
  it("is the first tab of the row the user is in", () => {
    const row = {};
    const createLeafInParent = vi.fn(() => "first");
    const rootSplit = {};
    const getMostRecentLeaf = () => ({ parent: row });
    expect(newHomeLeaf(fake({ rootSplit, getMostRecentLeaf, createLeafInParent }))).toBe("first");
    expect(createLeafInParent).toHaveBeenCalledWith(row, 0);
  });

  it("is a tab as usual without a row, or in a host that has none", () => {
    const rootSplit = {};
    const createLeafInParent = vi.fn();
    const none = fake({ rootSplit, getMostRecentLeaf: () => null, createLeafInParent });
    const split = {
      rootSplit,
      getMostRecentLeaf: () => ({ parent: rootSplit }),
      createLeafInParent,
    };
    for (const one of [none, fake(split), fake({})]) expect(newHomeLeaf(one)).toBe("a tab");
    expect(createLeafInParent).not.toHaveBeenCalled();
  });
});
