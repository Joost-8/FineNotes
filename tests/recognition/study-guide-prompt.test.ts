import { describe, expect, it } from "vitest";
import { guidePieces, guideQuestion, joinGuide } from "../../src/recognition/study-guide-prompt";

describe("a study guide", () => {
  it("is asked of all pages, and notes for it of some", () => {
    const whole = guideQuestion([3], true, "");
    expect(whole).toContain("are page 3 of");
    expect(whole).toContain("Check yourself");
    expect(whole).not.toContain("own instructions");
    const part = guideQuestion([1, 2], false, " chapter 3 ");
    expect(part).toContain("pages 1, 2");
    expect(part).not.toContain("Check yourself");
    expect(part.endsWith("subject: chapter 3")).toBe(true);
    const joined = joinGuide(["a\n", "b"], "");
    expect(joined).toContain('<part number="1">\na\n</part>\n\n<part number="2">\nb\n</part>');
    expect(joined).toContain("Check yourself");
  });

  it("keeps a heading with what follows, and divides a list", () => {
    const guide =
      "## In short\n\nTrees are\ngraphs.\n\n## What to know\n### Edges\n- one\n  more\n  - inside\n- two\n1. a\n\n```\nlet x\n\n- no\n```\nafter";
    const got = guidePieces(guide);
    expect(got).toEqual([
      "## In short\n\nTrees are\ngraphs.\n",
      "## What to know\n### Edges\n- one\n  more\n  - inside",
      "- two",
      "1. a\n",
      "```\nlet x\n\n- no\n```\nafter",
    ]);
    expect(got.join("\n")).toBe(guide);
    expect(guidePieces("")).toEqual([]);
  });
});
