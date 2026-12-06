import { describe, expect, it } from "vitest";

import type { CharReading } from "../../../src/recognition/hwr/char-readings";
import {
  ASK_BELOW,
  SURE_BARS,
  applyAnswers,
  isWrittenWord,
  joinPunctuation,
  keepWritten,
  pickQuestions,
  sureOfAnswered,
  questionBudget,
  sureWords,
  unsureCandidates,
  wordCore,
  wordSureness,
  wordsOf,
  writeUnasked,
} from "../../../src/recognition/writer/sure-words";

describe("applyAnswers when the card read a word otherwise than Beautify (the reviewer's case)", () => {
  // Beautify's own reading of the line says "testng"; the card showed the page's reading.
  const words = ["testng", "the", "new"];
  const ink = [["s1", "s2"], ["s3"], ["s4"]];

  it("writes what the writer answered, for every kind, not Beautify's own reading", () => {
    for (const kind of ["mistake", "ignore", "misread"] as const) {
      const got = applyAnswers(words, ink, [{ kind, text: "testing", ids: ["s1", "s2"] }]);
      expect(got.words[0]).toBe("testing");
      expect([...got.known]).toEqual([0]);
    }
  });

  it("knows a word only when an answer matched it: of several words, or other ink, none", () => {
    expect(
      applyAnswers(words, ink, [{ kind: "misread", text: "can not", ids: ["s1", "s2"] }]).known
        .size,
    ).toBe(0);
    expect(
      applyAnswers(words, ink, [{ kind: "mistake", text: "testing", ids: ["s1", "s9", "s8"] }])
        .known.size,
    ).toBe(0);
  });
});

describe("pickQuestions (Joost's iPad, 25 November: ten cards for two lines)", () => {
  const q = (line: number, word: number, sure: number) => ({ line, word, sure });

  it("asks on each line about its least sure word only (the reviewer's case: two on line 0, none on line 1)", () => {
    const got = pickQuestions([q(0, 1, 0.2), q(0, 3, 0.1), q(1, 0, 0.3), q(1, 2, 0.6)]);
    expect(got).toEqual([q(0, 3, 0.1), q(1, 0, 0.3)]);
  });

  it("never asks about a word read surely enough, nor with no room on a line", () => {
    expect(pickQuestions([q(0, 0, ASK_BELOW), q(0, 1, 0.97)])).toEqual([]);
    expect(pickQuestions([q(0, 0, 0.1)], 0)).toEqual([]);
  });
});

describe("unsureCandidates and writeUnasked: who is asked, who is written", () => {
  const line = {
    read: ["Meeting", "on", "Tusday", "-", "room"],
    words: [["a"], ["b"], ["c", "d"], ["e"], []],
    rewrite: [true, false, false, false, false],
    sure: [1, 0.95, 0.2, 0.1, 0.3],
  };

  it("offers the words not sure enough to write that have a letter or digit and ink", () => {
    expect(unsureCandidates([line])).toEqual([
      { line: 0, word: 1, sure: 0.95 },
      { line: 0, word: 2, sure: 0.2 },
    ]);
  });

  it("keeps a word asked and not answered as ink, writes an answered one, and every word not asked", () => {
    const asked = new Set(["c"]);
    // Not answered: still not sure after the question.
    expect(writeUnasked(line, asked)).toEqual({
      rewrite: [true, true, false, true, false],
      answered: [false, false, false, false, false],
    });
    // Answered: sure now, and marked answered.
    const after = { ...line, rewrite: [true, false, true, false, false] };
    expect(writeUnasked(after, asked)).toEqual({
      rewrite: [true, true, true, true, false],
      answered: [false, false, true, false, false],
    });
  });
});

describe("wordSureness", () => {
  it("is a word's least sure letter, halved when the list could hold it and does not", () => {
    const text = "Meeting on room xyzzy";
    const chars = readings(text, { 1: { confidence: 0.8 } });
    const list = (w: string) => ["meeting", "room"].includes(w.toLowerCase());
    const got = wordSureness(text, text, chars, list);
    expect(got[0]).toBeCloseTo(0.8, 6);
    // "on" is too short for the list (it keeps three letters or more): not halved.
    expect(got[1]).toBeCloseTo(0.99, 6);
    expect(got[2]).toBeCloseTo(0.99, 6);
    expect(got[3]).toBeCloseTo(0.495, 6);
  });

  it("is 0 where the text and the letters as written disagree", () => {
    const got = wordSureness(
      "Meeting on Tuesday",
      "Meeting en Tuesday",
      readings("Meeting en Tuesday"),
    );
    expect(got).toEqual([0.99, 0, 0.99]);
  });
});

/** Readings of `greedy`, letter by letter; `over` changes single letters by index. */
function readings(
  greedy: string,
  over: Record<number, Partial<CharReading>> = {},
  confidence = 0.99,
): CharReading[] {
  return Array.from(greedy, (char, i) => ({
    char,
    strokes: [],
    confidence,
    alternatives: [],
    ...over[i],
  }));
}

const writable = (ch: string): boolean => /[a-z,.\s0-9]/i.test(ch);

describe("applyAnswers", () => {
  const words = ["from", "the", "Bezout", "lemma"];
  const ink = [["s1", "s2"], ["s3"], ["s4", "s5", "s6"], ["s7", "s8"]];

  it("gives a misread word the writer's text and makes it known", () => {
    const got = applyAnswers(words, ink, [{ kind: "misread", text: "form", ids: ["s2", "s1"] }]);
    expect(got.words).toEqual(["form", "the", "Bezout", "lemma"]);
    expect([...got.known]).toEqual([0]);
  });

  it("lists a word the writer said is as written (mistake, ignore), and knows it: they said what it is", () => {
    const got = applyAnswers(words, ink, [
      { kind: "ignore", text: "Bezout", ids: ["s4", "s5", "s6"] },
      { kind: "mistake", text: "lemma", ids: ["s7", "s8"] },
    ]);
    expect(got.words).toEqual(words);
    expect([...got.listed].sort()).toEqual(["bezout", "lemma"]);
    expect([...got.known].sort()).toEqual([2, 3]);
  });

  it("needs most of the word's strokes to be the answered word's", () => {
    const got = applyAnswers(words, ink, [{ kind: "misread", text: "Bezout", ids: ["s4"] }]);
    expect(got.words).toEqual(words);
    expect(got.known.size).toBe(0);
  });

  it("ignores a misread answer of several words", () => {
    const got = applyAnswers(words, ink, [{ kind: "misread", text: "for m", ids: ["s1", "s2"] }]);
    expect(got.words[0]).toBe("from");
  });
});

describe("joinPunctuation", () => {
  it("joins a comma read apart to the word before it, rewritten only if both were", () => {
    const got = joinPunctuation({
      words: ["April", ",", "May", ",", "June"],
      ink: [["a"], ["c1"], ["m"], ["c2"], ["j"]],
      rewrite: [true, true, true, false, true],
    });
    expect(got).toEqual({
      words: ["April,", "May,", "June"],
      ink: [["a", "c1"], ["m", "c2"], ["j"]],
      rewrite: [true, false, true],
    });
  });

  it("joins leading punctuation to the first word, and keeps a line of punctuation alone", () => {
    expect(
      joinPunctuation({
        words: ["(", "one", ")"],
        ink: [["o"], ["w"], ["c"]],
        rewrite: [true, true, true],
      }).words,
    ).toEqual(["(one)"]);
    expect(
      joinPunctuation({ words: ["-", "-"], ink: [["a"], ["b"]], rewrite: [false, true] }),
    ).toEqual({
      words: ["--"],
      ink: [["a", "b"]],
      rewrite: [false],
    });
  });

  it("leaves words with letters or digits as they are", () => {
    const line = {
      words: ["x2", "is", "4."],
      ink: [["a"], ["b"], ["c"]],
      rewrite: [true, false, true],
    };
    expect(joinPunctuation(line)).toEqual(line);
  });
});

describe("wordCore", () => {
  it("strips the punctuation around a word, not inside it", () => {
    expect(wordCore("May,")).toBe("May");
    expect(wordCore("(don't)!")).toBe("don't");
    expect(wordCore("...")).toBe("");
    expect(wordCore("42")).toBe("42");
  });
});

describe("wordsOf", () => {
  it("splits on runs of white space", () => {
    expect(wordsOf("  a  b\tc ")).toEqual(["a", "b", "c"]);
    expect(wordsOf("")).toEqual([]);
  });
});

describe("sureWords", () => {
  const text = "the cat sat";

  it("is true for words the text and the greedy reading agree on, read with confidence", () => {
    expect(sureWords(text, text, readings(text), writable)).toEqual([true, true, true]);
  });

  it("is false where the text and the greedy reading differ", () => {
    const greedy = "the cot sat";
    expect(sureWords(text, greedy, readings(greedy), writable)).toEqual([true, false, true]);
  });

  it("is false for a word with a letter below the confidence bar", () => {
    const chars = readings(text, { 5: { confidence: 0.5 } });
    expect(sureWords(text, text, chars, writable)).toEqual([true, false, true]);
    // Exactly the bar passes.
    const edge = readings(text, { 5: { confidence: SURE_BARS.minConfidence } });
    expect(sureWords(text, text, edge, writable)).toEqual([true, true, true]);
  });

  it("is false for a word with a letter whose runner-up is over the rival bar", () => {
    const chars = readings(text, { 9: { alternatives: [{ char: "r", p: 0.5 }] } });
    const bars = { minConfidence: 0.9, maxRival: 0.3 };
    expect(sureWords(text, text, chars, writable, bars)).toEqual([true, true, false]);
    // The default bars do not look at runner-ups.
    expect(sureWords(text, text, chars, writable)).toEqual([true, true, true]);
    // A runner-up at the bar passes.
    const near = readings(text, { 9: { alternatives: [{ char: "r", p: 0.3 }] } });
    expect(sureWords(text, text, near, writable, bars)).toEqual([true, true, true]);
  });

  it("is false for a word with a letter the writer cannot write", () => {
    const only = (ch: string): boolean => ch !== "c";
    expect(sureWords(text, text, readings(text), only)).toEqual([true, false, true]);
  });

  it("checks the word list on the word's core when one is given", () => {
    const t = "the cat, sat 42";
    const seen: string[] = [];
    const inList = (w: string): boolean => {
      seen.push(w);
      return w !== "sat";
    };
    const out = sureWords(t, t, readings(t), writable, SURE_BARS, new Set(), inList);
    // "cat," is looked up as "cat"; "42" has no letter and is not looked up.
    expect(out).toEqual([true, true, false, true]);
    expect(seen).toEqual(["the", "cat", "sat"]);
  });

  it("does not look up words the list cannot hold: under three letters, or with digits (Joost's iPad)", () => {
    const t = "Meeting on Tuesday at 10:30 in room B-214.";
    const list = new Set(["meeting", "tuesday", "room"]);
    const inList = (w: string): boolean => list.has(w.toLowerCase());
    const any = (): boolean => true;
    expect(sureWords(t, t, readings(t), any, SURE_BARS, new Set(), inList)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it("does not need the list when none is given", () => {
    expect(sureWords("qzx", "qzx", readings("qzx"), writable, SURE_BARS, new Set(), null)).toEqual([
      true,
    ]);
  });

  it("counts known words as sure when the writer can write them, whatever the reading", () => {
    const greedy = "the cot sat";
    const chars = readings(greedy, { 5: { confidence: 0.1 } });
    expect(sureWords(text, greedy, chars, writable, SURE_BARS, new Set([1]))).toEqual([
      true,
      true,
      true,
    ]);
    const only = (ch: string): boolean => ch !== "c";
    expect(sureWords(text, greedy, chars, only, SURE_BARS, new Set([1]))).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("makes only known words sure when the readings do not line up with the greedy text", () => {
    const chars = readings("the ca");
    expect(sureWords(text, text, chars, writable)).toEqual([false, false, false]);
    expect(sureWords(text, text, chars, writable, SURE_BARS, new Set([0, 2]))).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("keeps an unreadable word unsure when words were added or lost in the greedy text", () => {
    const greedy = "the sat";
    expect(sureWords(text, greedy, readings(greedy), writable)).toEqual([true, false, true]);
  });

  it("is empty for no text", () => {
    expect(sureWords("", "", [], writable)).toEqual([]);
  });
});

describe("sureOfAnswered", () => {
  it("does not ask again about a word answered on another page", () => {
    const read = ["the", "coprime,", "Resit", "71"];
    const sure = [0.95, 0.4, 0.3, 0.2];
    const answered = new Set(["coprime", "resit"]);
    const after = sureOfAnswered(read, sure, answered);
    expect(after).toEqual([0.95, 1, 1, 0.2]);
    // Before: both answered words were the line's questions.
    const lines = [
      { read, words: read.map((_, i) => [`s${i}`]), rewrite: read.map(() => false), sure },
    ];
    expect(pickQuestions(unsureCandidates(lines), 4).map((q) => q.word)).toEqual([3, 2, 1]);
    const now = [{ ...lines[0], sure: after }];
    expect(pickQuestions(unsureCandidates(now), 4).map((q) => q.word)).toEqual([3]);
  });

  it("still asks about a word the reread turned into an answered word", () => {
    // Letters "lemna", text "lemma" after the reread: wordSureness gives it 0.
    expect(sureOfAnswered(["lemma"], [0], new Set(["lemma"]))).toEqual([0]);
  });
});

describe("unsureCandidates: a lone word takes no card", () => {
  it("asks about the real word, not the lone letter that is less sure", () => {
    const line = {
      read: ["a", "simple"],
      words: [["a"], ["b"]],
      rewrite: [false, false],
      sure: [0.2, 0.4],
    };
    expect(pickQuestions(unsureCandidates([line]))).toEqual([{ line: 0, word: 1, sure: 0.4 }]);
  });

  it("still offers the lone letter when the writer pointed at it (Beautify this word)", () => {
    const line = {
      read: ["a", "simple"],
      words: [["a"], ["b"]],
      rewrite: [false, false],
      sure: [0.2, 0.4],
    };
    const asked = unsureCandidates([line], { lone: true }).filter((q) => q.word === 0);
    expect(pickQuestions(asked)).toEqual([{ line: 0, word: 0, sure: 0.2 }]);
  });
});

describe("questionBudget: cards by the words being beautified", () => {
  it("is two for 8 words, grows with the square root, one for few words, eight at most", () => {
    expect([0, 1, 4, 5, 8, 16, 32, 50, 72, 128, 400].map(questionBudget)).toEqual([
      1, 1, 1, 2, 2, 3, 4, 5, 6, 8, 8,
    ]);
  });

  it("gives each line its own share: two on a line of 8 words, one on a line of 3", () => {
    const candidates = [
      { line: 0, word: 1, sure: 0.2 },
      { line: 0, word: 4, sure: 0.1 },
      { line: 0, word: 6, sure: 0.3 },
      { line: 1, word: 0, sure: 0.4 },
      { line: 1, word: 2, sure: 0.5 },
    ];
    const words = [8, 3];
    const asked = pickQuestions(
      candidates,
      (line) => questionBudget(words[line]),
      questionBudget(11),
    );
    expect(asked).toEqual([
      { line: 0, word: 4, sure: 0.1 },
      { line: 0, word: 1, sure: 0.2 },
    ]);
  });

  it("keeps the least sure words, in line order, when the lines offer more than the budget", () => {
    // Ten two-word lines, one unsure word each: one per line gave ten cards.
    const sure = [0.5, 0.1, 0.8, 0.3, 0.7, 0.2, 0.6, 0.4, 0.85, 0.45];
    const candidates = sure.map((s, line) => ({ line, word: 0, sure: s }));
    expect(pickQuestions(candidates)).toHaveLength(10);
    const asked = pickQuestions(candidates, 1, questionBudget(20));
    expect(asked.map((q) => q.line)).toEqual([1, 3, 5]);
  });

  it("changes nothing when the lines offer fewer than the budget", () => {
    const candidates = [
      { line: 0, word: 2, sure: 0.3 },
      { line: 1, word: 0, sure: 0.6 },
    ];
    expect(pickQuestions(candidates, 1, questionBudget(20))).toEqual(candidates);
  });
});

describe("keepWritten: a word a correction rewrote stays as written (Joost, 2026-12-04)", () => {
  const line = {
    words: ["Can", "hand", "writing", "now"],
    ink: [["a1"], ["w1", "w2"], ["w3"], ["b1", "b2"]],
    rewrite: [true, true, true, false],
    sure: [0.9, 0.4, 0.5, 0.2],
    known: [true, false, false, false],
  };
  const written = new Set(["w1", "w2", "w3"]);

  it("joins the parts Grape split the written word into, kept, sure and known", () => {
    const kept = keepWritten(line, written);
    expect(kept.words).toEqual(["Can", "handwriting", "now"]);
    expect(kept.ink).toEqual([["a1"], ["w1", "w2", "w3"], ["b1", "b2"]]);
    expect(kept.rewrite).toEqual([true, false, false]);
    expect(kept.sure).toEqual([0.9, 1, 0.2]);
    expect(kept.known).toEqual([true, true, false]);
  });

  it("leaves a word with some ink of the writer's own as it was", () => {
    const kept = keepWritten(line, new Set(["w1", "w3"]));
    expect(kept.words).toEqual(line.words);
    expect(kept.rewrite).toEqual([true, true, false, false]);
    expect(kept.sure).toEqual([0.9, 0.4, 1, 0.2]);
  });

  it("returns the line unchanged when nothing was written", () => {
    expect(keepWritten(line, new Set())).toBe(line);
    expect(keepWritten(line, new Set(["zz"]))).toEqual(line);
  });

  it("isWrittenWord needs all of a word's ink, and some ink", () => {
    expect(isWrittenWord(["w1", "w2"], written)).toBe(true);
    expect(isWrittenWord(["w1", "a1"], written)).toBe(false);
    expect(isWrittenWord([], written)).toBe(false);
  });
});
