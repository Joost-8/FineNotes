import { describe, expect, it } from "vitest";
import {
  type Flashcard,
  addCard,
  editCard,
  isCardFile,
  readDeck,
  removeCard,
  setPaused,
} from "../../../src/model/flashcards/deck";
import { emptyDocument } from "../../../src/model/document";
import { DotClock, attachDotClock } from "../../../src/model/dot-ids";
import { nextPageId } from "../../../src/model/page-commands";

const card = (id: string, front: string, back: string, page?: string): Flashcard => ({
  id,
  front,
  back,
  ...(page === undefined ? {} : { page }),
});

/**
 * The cards the Spaced Repetition plugin finds, by the rules of its
 * `parser.ts` (default settings, cloze cards left out). What we write must
 * read the same there.
 */
function spacedRepetition(text: string): string[] {
  const lines = text.split("\n");
  const cards: string[] = [];
  let current = "";
  let multi = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("<!--") && !line.startsWith("<!--SR:")) {
      i++; // its comment and the line after it: the trap
      continue;
    }
    if (line.trim() === "") {
      if (multi) cards.push(current.trimEnd());
      multi = false;
      current = "";
      continue;
    }
    if (current !== "") current += "\n";
    current += line.trimEnd();
    const fence = /^(`{3,}|~{3,})/.exec(line)?.[0];
    if (line.trim() === "?") {
      multi ||= current.length > 1;
    } else if (fence) {
      while (i + 1 < lines.length && !lines[i + 1].startsWith(fence)) current += `\n${lines[++i]}`;
      current += `\n${fence}`;
      i++;
    }
  }
  if (multi) cards.push(current.trimEnd());
  return cards;
}

describe("a card file", () => {
  it("reads back what was written, here and in the Spaced Repetition plugin", () => {
    const a = card("aaaa1111", "What is force?", "Mass times acceleration", "k3j2h1g0");
    const b = card("bbbb2222", "Two\nlines", "An\nanswer");
    const one = addCard("", "Physics 1: forces", a);
    expect(one).toBe(
      "#flashcards/Physics-1-forces\n\nWhat is force?\n?\nMass times acceleration <!--card:aaaa1111 page:k3j2h1g0-->\n",
    );
    const two = addCard(one, "Physics 1: forces", b);
    expect(readDeck(two).cards).toEqual([a, b]);
    expect(spacedRepetition(two)).toHaveLength(2);
  });

  it.each([
    "a\n\n\nb",
    "?\n??\nx",
    "<!--card:zzzz9999-->\ny",
    "<!-- a comment -->\nz",
    "```rust\nlet a = 1;\n\nlet b = a?;\n?\n```",
    "```\nnever closed\n\n",
    "~~~\n```\n~~~",
    "std::vector",
    "---",
    "# heading\r\nnext",
    "$$\nx^2\n$$",
    "<!--SR:!2026-01-01,1,230-->",
  ])("keeps awkward words one card: %j", (words) => {
    for (const [front, back] of [
      [words, "answer"],
      ["question", words],
      [words, words],
    ]) {
      const next = card("bbbb2222", "next", "one");
      const text = addCard(addCard("", "N", card("aaaa1111", front, back)), "N", next);
      const got = readDeck(text).cards;
      expect(got).toHaveLength(2);
      expect(got[0].id).toBe("aaaa1111");
      expect(got[1]).toEqual(next);
      expect(spacedRepetition(text)).toHaveLength(2);
      // Saved again as it was read, nothing moves.
      expect(editCard(text, "aaaa1111", got[0].front, got[0].back)).toBe(text);
    }
  });

  it("gives escaped lines back as they were typed", () => {
    const text = addCard("", "N", card("a", "q", "<!-- a comment -->\n?\nz"));
    expect(readDeck(text).cards[0].back).toBe("<!-- a comment -->\n?\nz");
  });

  it("reads cards written by hand and keeps the rest", () => {
    const text =
      "---\ntags: [x]\n---\n# My notes\n\nSome text.\n\nWhat?\n?\nThat\n<!--SR:!2026-12-20,3,250-->\n\n" +
      "One::1\nTwo:::2\n<!--SR:!2026-12-21,3,250!2026-12-21,3,250-->\n\nUse `a::b` here\n";
    const { cards } = readDeck(text);
    expect(cards.map((c) => [c.front, c.back])).toEqual([
      ["What?", "That"],
      ["One", "1"],
      ["Two", "2"],
    ]);
    const first = cards[0].id;
    const edited = editCard(text, first, "What?", "This");
    expect(edited).toBe(text.replace("\nThat\n", `\nThis <!--card:${first}-->\n`));
    expect(readDeck(edited ?? "").cards[0].id).toBe(first);

    // A card on one line becomes one with lines of its own, its neighbour untouched.
    const two = editCard(text, cards[2].id, "Two", "II") ?? "";
    expect(two).toContain("One::1\n\nTwo\n??\nII <!--card:");
    expect(two).toContain("-->\n<!--SR:!2026-12-21,3,250!2026-12-21,3,250-->\n\nUse `a::b` here\n");
    expect(readDeck(two).cards).toHaveLength(3);
  });

  it("takes out only the card removed", () => {
    const one = addCard("", "N", card("a1", "A", "1"));
    const both = addCard(one, "N", card("b2", "B", "2"));
    expect(removeCard(both, "b2")).toBe(one);
    expect(readDeck(removeCard(both, "a1") ?? "").cards).toEqual([card("b2", "B", "2")]);
    expect(removeCard(both, "gone")).toBeNull();
    expect(editCard(both, "gone", "x", "y")).toBeNull();
  });

  it("tells a copied card from its original", () => {
    const text = "Q\n?\nA <!--card:a1-->\n\nQ\n?\nA <!--card:a1-->\n";
    expect(readDeck(text).cards.map((c) => c.id)).toEqual(["a1", "a1-2"]);
    const edited = editCard(text, "a1-2", "Q2", "A2") ?? "";
    expect(readDeck(edited).cards).toEqual([card("a1", "Q", "A"), card("a1-2", "Q2", "A2")]);
  });

  it("pauses without touching the other properties", () => {
    const plain = addCard("", "N", card("a1", "A", "1"));
    const paused = setPaused(plain, true);
    expect(readDeck(paused)).toEqual({ cards: [card("a1", "A", "1")], paused: true });
    expect(setPaused(paused, true)).toBe(paused);
    expect(setPaused(paused, false)).toBe(plain);
    const own = `---\nexam: 2027-01-20\n---\n${plain}`;
    expect(setPaused(setPaused(own, true), false)).toBe(own);
    expect(readDeck(addCard(paused, "N", card("b2", "B", "2"))).paused).toBe(true);
  });

  it("is told from a note of the user's own by what it holds", () => {
    const made = addCard("", "N", card("a1", "Q", "A"));
    expect(isCardFile(made, false)).toBe(true);
    const emptied = removeCard(made, "a1") ?? "";
    expect(isCardFile(emptied, true)).toBe(true);
    expect(isCardFile(emptied, false)).toBe(false);
    const forCards = [
      "---\ntags: [exam, flashcards]\n---\nQ::A",
      "---\ntags:\n  - exam\n- flashcards/Physics\n---\n",
      "---\nflashcards-paused: true\n---\n",
      "Q::A #flashcards",
      "Q::A\n<!--SR:!2026-12-21,3,250-->",
    ];
    for (const text of forCards) expect(isCardFile(text, true), text).toBe(true);
    const own = [
      "",
      "tags:: #x\nTime:: 10:30\nstd::vector",
      "---\ntags: [exam]\ntitle: flashcards\n---\nWhat I think of flashcards",
      "#flashcards-shop",
    ];
    for (const text of own) expect(isCardFile(text, true), text).toBe(false);
  });

  it("keeps Windows line ends", () => {
    const text = "#flashcards\r\n\r\nQ\r\n?\r\nA\r\n";
    const { id } = readDeck(text).cards[0];
    const out = editCard(text, id, "Q", "B\nC") ?? "";
    expect(out).toBe(`#flashcards\r\n\r\nQ\r\n?\r\nB\r\nC <!--card:${id}-->\r\n`);
    expect(readDeck(out).cards[0].back).toBe("B\nC");
  });

  it("keeps the page of a notebook kept as page files", () => {
    const doc = emptyDocument();
    attachDotClock(doc, new DotClock("ab12cd34"));
    const page = nextPageId(doc);
    expect(page).toBe("ab12cd34.1");
    const made = card("a1", "Q", "A", page);
    const text = addCard("", "N", made);
    expect(readDeck(text).cards).toEqual([made]);
    expect(readDeck(editCard(text, "a1", "Q", "B") ?? "").cards[0].page).toBe(page);
  });

  it.each([
    ["Q\n??\nA\n<!--SR:!2026-12-21,3,250!2026-12-21,3,250-->\n", "??"],
    ["Q:::A\n", "??"],
    ["Q\n?\nA\n", "?"],
    ["Q::A\n", "?"],
  ])("keeps the ways a card is asked when it is edited: %j", (text, separator) => {
    const [{ id }] = readDeck(text).cards;
    const edited = editCard(text, id, "Q", "B") ?? "";
    expect(edited).toContain(`Q\n${separator}\nB <!--card:${id}-->`);
    expect(readDeck(edited).cards).toHaveLength(1);
  });

  it("closes a code block left open before a new card", () => {
    const text = addCard("My notes\n```\ncode\n", "N", card("a1", "Q", "A"));
    expect(text.startsWith("My notes\n```\ncode\n```\n\nQ")).toBe(true);
    expect(readDeck(text).cards).toEqual([card("a1", "Q", "A")]);
  });
});
