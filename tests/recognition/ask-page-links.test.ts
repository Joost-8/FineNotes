import { describe, expect, it } from "vitest";
import {
  MAX_PAGE_CARDS,
  linkInChat,
  linksForChat,
  pageCards,
  pageTarget,
  withoutPageLinks,
} from "../../src/recognition/ask-page-links";

describe("page links", () => {
  it("reads a page, a spot and another notebook", () => {
    expect(pageTarget("<page:3#V = IR>")).toEqual({ page: 3, spot: "V = IR", notebook: null });
    expect(pageTarget("page:4#5 V @ 2 A@Physics/Week 2.notebook.md")).toEqual({
      page: 4,
      spot: "5 V @ 2 A",
      notebook: "Physics/Week 2.notebook.md",
    });
    expect(pageTarget("page:1@Physics%2FWeek%202.notebook.md")?.notebook).toBe(
      "Physics/Week 2.notebook.md",
    );
    expect(pageTarget("page:1@Physics/Week 2")?.notebook).toBe("Physics/Week 2.notebook.md");
    expect(pageTarget("page:2#5 @ 3")).toEqual({ page: 2, spot: "5 @ 3", notebook: null });
  });

  it.each([
    "page:0",
    "page:x",
    "page:1@a\\b.notebook.md",
    "page:1@../x.notebook.md",
    "page:1@.obsidian/x.page.md",
    "page:1@Plain.md",
    "page:2x",
  ])("leads nowhere: %s", (link) => expect(pageTarget(link)).toBeNull());

  const answer =
    "By [Ohm's **law**](<page:3#V = IR>) and [a [b] c](page:2#f(x)), see [three](page:3), [web](https://x.y) and [no](page:0).";

  it("makes one card for each place, and none for a page alone beside a spot on it", () => {
    expect(pageCards(answer)).toEqual([
      { label: "Ohm's law", page: 3, spot: "V = IR", notebook: null },
      { label: "a [b] c", page: 2, spot: "f(x)", notebook: null },
    ]);
    const many = Array.from({ length: 20 }, (_, i) => `[p](page:${i + 1})`).join(" ");
    expect(pageCards(many)).toHaveLength(MAX_PAGE_CARDS);
  });

  it("copies as words, and shows links the chat finds again", () => {
    expect(withoutPageLinks(answer)).toBe(
      "By Ohm's **law** and a [b] c, see three, [web](https://x.y) and no.",
    );
    const { markdown, links } = linksForChat(answer);
    expect(markdown).toContain("[Ohm's **law**](#finenotes-page-0)");
    expect(markdown).toContain("and no.");
    expect(links[linkInChat("#finenotes-page-2")]).toMatchObject({ page: 3, spot: null });
    expect(linkInChat("https://x.y")).toBe(-1);
    expect(linkInChat("")).toBe(-1);
  });
});
