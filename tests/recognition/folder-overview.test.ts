import { describe, expect, it } from "vitest";
import { OVERVIEW_NOTEBOOKS, overviewQuestion } from "../../src/recognition/folder-overview";

describe("What's in here?", () => {
  it("names each notebook by its file and stays short", () => {
    const long = "word ".repeat(400);
    const notebooks = Array.from({ length: OVERVIEW_NOTEBOOKS }, (_, i) => ({
      file: `Physics/Week ${i}/Week ${i}.notebook.md`,
      pages: ["", long, long, long],
    }));
    const q = overviewQuestion("Physics", "Wat zit er in “Physics”?", notebooks, 3);
    expect(q.startsWith("Wat zit er in “Physics”?\n")).toBe(true);
    expect(q).toContain("“Physics/Week 59/Week 59.notebook.md”, 4 pages:\np. 2: word");
    expect(q).toContain("(the rest is left out)");
    expect(q).toContain("3 more notebooks");
    expect(q.length).toBeLessThan(32_000);
  });

  it("says when there is nothing to read", () => {
    const q = overviewQuestion(
      "A",
      "What's in “A”?",
      [{ file: "A/B.notebook.md", pages: [" \n"] }],
      0,
    );
    expect(q.endsWith("(nothing in it that can be read)")).toBe(true);
    expect(q).not.toContain("more notebooks");
  });
});
