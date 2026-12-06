import { describe, expect, it } from "vitest";
import { SettledWords } from "../../src/view/settled-words";

const word = (...strokeIds: string[]) => ({ strokeIds });

describe("SettledWords", () => {
  it("keeps every word until something is settled", () => {
    const settled = new SettledWords();
    const words = [word("s1"), word("s2", "s3")];
    expect(settled.keep("a.md", "p1", words)).toEqual(words);
  });

  it("drops a word holding any settled stroke: a rewrite read as part of a longer word", () => {
    const settled = new SettledWords();
    settled.settle("a.md", "p1", ["s9", "s10"]);
    const kept = settled.keep("a.md", "p1", [word("s1"), word("s8", "s9"), word("s10")]);
    expect(kept).toEqual([word("s1")]);
  });

  it("is per note and page", () => {
    const settled = new SettledWords();
    settled.settle("a.md", "p1", ["s1"]);
    expect(settled.keep("a.md", "p2", [word("s1")])).toHaveLength(1);
    expect(settled.keep("b.md", "p1", [word("s1")])).toHaveLength(1);
  });

  it("adds to what a page already settled", () => {
    const settled = new SettledWords();
    settled.settle("a.md", "p1", ["s1"]);
    settled.settle("a.md", "p1", ["s2"]);
    settled.settle("a.md", "p1", []);
    expect(settled.keep("a.md", "p1", [word("s1"), word("s2"), word("s3")])).toEqual([word("s3")]);
  });
});
