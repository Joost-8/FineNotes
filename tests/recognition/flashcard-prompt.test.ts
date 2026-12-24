import { describe, expect, it } from "vitest";
import {
  CARDS_SYSTEM,
  cardsFromGuide,
  cardsQuestion,
  freshCards,
  readCards,
} from "../../src/recognition/flashcard-prompt";

const card = (front: string, back: string, page?: number) => ({
  front,
  back,
  ...(page === undefined ? {} : { page }),
});

describe("cards from the AI service", () => {
  it("reads a list with words and a code block round it", () => {
    const reply =
      'Here are cards for pages [3, 4]:\n```json\n[{"question": "What is {a}?", "answer": "A \\"set\\" ]", "page": 4},\n {"question":"Why?","answer":"So","page":"3"}]\n```';
    expect(readCards(reply, [3, 4], [])).toEqual([
      card("What is {a}?", 'A "set" ]', 4),
      card("Why?", "So", 3),
    ]);
    expect(readCards('{"cards": [{"question":"Q","answer":"A"}]}', [3, 4], [])).toEqual([
      card("Q", "A"),
    ]);
  });

  it("keeps the whole cards of a list cut off", () => {
    const reply = '[{"question":"Q1","answer":"A1","page":1},{"question":"Q2","answer":"A';
    expect(readCards(reply, [1, 2], [])).toEqual([card("Q1", "A1", 1)]);
  });

  it("tells nothing to make from an unreadable reply", () => {
    expect(readCards("[]", [1], [])).toEqual([]);
    expect(readCards("```json\n[ ]\n```", [1], [])).toEqual([]);
    expect(readCards("I cannot read this page.", [1], [])).toBeNull();
    expect(readCards("", [1], [])).toBeNull();
  });

  it("leaves out pages not sent, empty sides and repeats", () => {
    const reply = `[{"question":"What is a tree?","answer":"x","page":1},
      {"question":"What is a path?","answer":"y","page":9},
      {"question":"what is a **path**","answer":"z","page":1},
      {"question":" ","answer":"z"},{"question":"No answer"}]`;
    expect(readCards(reply, [1, 2], ["What is a tree"])).toEqual([card("What is a path?", "y")]);
    expect(
      readCards('[{"question":"What is a tree?","answer":"x"}]', [1], ["What is a tree"]),
    ).toEqual([]);
    const signs = [card("What is a+b?", "1"), card("What is a-b?", "2")];
    expect(freshCards(signs, [])).toEqual(signs);
  });

  it("names pages, instructions and known questions in the request", () => {
    const known = Array.from({ length: 200 }, (_, i) => `Q${i}\nmore`);
    const text = cardsQuestion([2, 5], " only definitions ", known);
    expect(text).toContain("pages 2, 5 of the notebook");
    expect(text).toContain("JSON list: only definitions\n");
    expect(text.endsWith("- Q199 more")).toBe(true);
    expect(text).not.toContain("- Q49 more");
    const plain = cardsQuestion([2], "", []);
    expect(plain).toContain("page 2 of");
    expect(plain).not.toMatch(/already|instructions/);
    expect(CARDS_SYSTEM).toContain("JSON only");
    const made = cardsFromGuide("## A\nx (p. 3)\n", "ten cards", ["Q"]);
    expect(made).toContain("<guide>\n## A\nx (p. 3)\n</guide>");
    expect(made).toContain("JSON list: ten cards");
    expect(made.endsWith("- Q")).toBe(true);
  });
});
