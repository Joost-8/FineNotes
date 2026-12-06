import { describe, expect, it } from "vitest";
import { foldedOf, foldRuns, toggleFold } from "../../src/model/home-folds";

describe("foldedOf", () => {
  it("reads a stored list, in Home's order, dropping what it does not know", () => {
    expect(foldedOf('["recent","continue","all"]')).toEqual(["continue", "recent"]);
    expect(foldedOf(["recent"])).toEqual(["recent"]);
  });

  it("reads nothing folded from nothing, or from what is not a list", () => {
    expect(foldedOf(null)).toEqual([]);
    expect(foldedOf("not json")).toEqual([]);
    expect(foldedOf('{"continue":true}')).toEqual([]);
  });
});

describe("toggleFold", () => {
  it("folds and opens one section, keeping Home's order", () => {
    expect(toggleFold([], "recent")).toEqual(["recent"]);
    expect(toggleFold(["recent"], "continue")).toEqual(["continue", "recent"]);
    expect(toggleFold(["continue", "recent"], "continue")).toEqual(["recent"]);
  });
});

describe("foldRuns", () => {
  const folded = (set: string[]) => (s: string) => set.includes(s);

  it("puts both headings on one row when both are folded", () => {
    expect(foldRuns(["continue", "recent"], folded(["continue", "recent"]))).toEqual([
      { sections: ["continue", "recent"], folded: true },
    ]);
  });

  it("keeps each on its own row when only one is folded", () => {
    expect(foldRuns(["continue", "recent"], folded(["continue"]))).toEqual([
      { sections: ["continue"], folded: true },
      { sections: ["recent"], folded: false },
    ]);
    expect(foldRuns(["continue", "recent"], folded(["recent"]))).toEqual([
      { sections: ["continue"], folded: false },
      { sections: ["recent"], folded: true },
    ]);
  });

  it("never joins open sections, and shows only the sections on the page", () => {
    expect(foldRuns(["continue", "recent"], folded([]))).toEqual([
      { sections: ["continue"], folded: false },
      { sections: ["recent"], folded: false },
    ]);
    expect(foldRuns(["recent"], folded(["continue", "recent"]))).toEqual([
      { sections: ["recent"], folded: true },
    ]);
    expect(foldRuns([], folded(["continue"]))).toEqual([]);
  });
});
