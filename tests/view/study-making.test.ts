import { describe, expect, it } from "vitest";
import { chosenPages } from "../../src/model/flashcards/page-choice";
import { takePage } from "../../src/view/study-guide-pages";

describe("the pages chosen for Make with AI", () => {
  it("are the page in view, some, or all, at most 40", () => {
    const from = (kind: "current" | "some" | "all", a = 1, b = 1) => ({ kind, from: a, to: b });
    expect(chosenPages(from("current"), 3, 5)).toEqual([3]);
    expect(chosenPages(from("some", 4, 2), 1, 5)).toEqual([2, 3, 4]);
    expect(chosenPages(from("some", NaN, 99), 1, 3)).toEqual([1, 2, 3]);
    expect(chosenPages(from("all"), 1, 90)).toHaveLength(40);
    expect(chosenPages(from("all"), 1, 0)).toEqual([]);
  });
});

describe("a study guide's page", () => {
  const lines = (most: number) => (text: string) => text.split("\n").length <= most;

  it("takes whole pieces while they fit", () => {
    const rest = ["a\nb\n", "c", "d"];
    expect(takePage(rest, ["# T", ""], lines(6))).toBe("# T\n\na\nb\n\nc");
    expect(rest).toEqual(["d"]);
  });

  it("divides a piece longer than a page by its lines, at least one", () => {
    const rest = ["a\nb\nc"];
    expect(takePage(rest, [], lines(2))).toBe("a\nb");
    expect(rest).toEqual(["c"]);
    expect(takePage(rest, [], () => false)).toBe("c");
    expect(rest).toEqual([]);
  });

  /** All pages of `piece`, at most `most` lines on each. */
  const pages = (piece: string, fits: (text: string) => boolean): string[] => {
    const rest = [piece];
    const out: string[] = [];
    while (rest.length > 0 && out.length < 20) out.push(takePage(rest, [], fits));
    return out;
  };

  it("closes a code block at the end of a page and opens it again on the next", () => {
    expect(pages("```js\na\nb\nc\nd\n```", lines(4))).toEqual([
      "```js\na\nb\n```",
      "```js\nc\nd\n```",
    ]);
    // Even where nothing fits, each page has a line of the code.
    expect(pages("```js\na\nb\n```", () => false)).toEqual(["```js\na\n```", "```js\nb\n```"]);
  });

  it("leaves no empty code block under a heading", () => {
    expect(pages("## T\nx\n```\na\nb\n```\n", lines(4))).toEqual(["## T\nx", "```\na\nb\n```"]);
  });
});
