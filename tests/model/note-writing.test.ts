import { describe, expect, it } from "vitest";
import {
  calloutLines,
  calloutLook,
  setCalloutType,
  toggleCallout,
  typedCallout,
} from "../../src/model/note-callout";
import {
  findMarks,
  lineFormula,
  linkAround,
  mayOpen,
  onlyAddress,
  shownText,
} from "../../src/model/note-links";
import { groupAt, headingGroup, moveGroup, moveLines } from "../../src/model/note-move";
import { formulaIndex, shownRuns } from "../../src/model/note-shown";
import { countWords, noteWords } from "../../src/model/note-words";
import {
  blockText,
  splitBlock,
  textBlock,
  typedRule,
  type ImageBlock,
  type TextBlock,
  type TextNote,
} from "../../src/model/text-note";
import { decodeNote, encodeNote } from "../../src/model/text-note-file";

let n = 0;
const id = (): string => `t${++n}`;
const read = (text: string): TextNote => decodeNote(text, id);
const fresh = (note: TextNote): string => encodeNote(note, { fresh: true });
const texts = (note: TextNote): string[] => note.blocks.map((b) => blockText(b) || `(${b.type})`);
const range = (from: number, to = from): Parameters<typeof toggleCallout>[1] => ({
  start: { block: from, offset: 0 },
  end: { block: to, offset: 0 },
});

describe("links and formulas in a line", () => {
  it("finds every kind, with what shows of it", () => {
    const text = "See [[Plan|the plan]], [site](https://a.b/c_(d)) and https://x.org/y. So $a^2$!";
    const marks = findMarks(text);
    expect(marks.map((m) => [m.kind, m.target])).toEqual([
      ["link", "Plan"],
      ["url", "https://a.b/c_(d)"],
      ["url", "https://x.org/y"],
      ["formula", "a^2"],
    ]);
    expect(shownText(text)).toBe("See the plan, site and https://x.org/y. So $a^2$!");
  });

  it("takes money, escapes and empty brackets for text", () => {
    for (const text of [
      "$5 and $6",
      "a $ b $ c",
      "\\$x$",
      "[a]()",
      "[ ](b)",
      "$$$$",
      "xhttps://a.b",
    ]) {
      expect(
        findMarks(text).filter((m) => m.kind !== "escape"),
        text,
      ).toEqual([]);
    }
  });

  it("knows a formula that has its line to itself", () => {
    const of = (text: string): string | undefined => lineFormula(text, findMarks(text))?.target;
    expect(of("$$x+1$$ ")).toBe("x+1");
    expect(of("so $$x$$")).toBeUndefined();
    expect(of("$x$")).toBeUndefined();
  });

  it("makes links of words", () => {
    const note = (name: string): boolean => name === "Plan";
    const made = (words: string, to: string): string | null => {
      const link = linkAround(words, to, note);
      return link && link.before + words + link.after;
    };
    expect(made("words", "example.org/a b")).toBe("[words](https://example.org/a%20b)");
    expect(made("words", "Plan")).toBe("[[Plan|words]]");
    expect(made("", "Plan")).toBe("[[Plan]]");
    expect(made("", "https://a.b")).toBe("https://a.b");
    expect(made("mail", "a@b.org")).toBe("[mail](mailto:a@b.org)");
    expect(made("words", "no such note")).toBeNull();
    expect(made("a]b", "https://a.b")).toBeNull();
    expect(onlyAddress(" https://a.b/(c) ")).toBe("https://a.b/%28c%29");
    expect(onlyAddress("see https://a.b")).toBeNull();
  });

  it("never opens a script or a file", () => {
    expect(mayOpen("https://a.b")).toBe(true);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///c:/x"]) {
      expect(mayOpen(bad), bad).toBe(false);
    }
  });

  it("draws links by their words and formulas by a sign", () => {
    const line = textBlock("a", "body", [{ text: "[[A|b]] is $x$ or `$y$`", marks: 0 }]);
    const { runs, formulas } = shownRuns(line);
    const text = runs.map((run) => run.text).join("");
    expect(formulas[0]).toEqual({ tex: "x", display: false });
    expect(text.startsWith("b is ")).toBe(true);
    expect(formulaIndex(text[5])).toBe(0);
  });
});

describe("dividers", () => {
  it("reads them, and dashes under a line of text as that text's", () => {
    const text = "One\n\n---\nTwo\n---\n***\n- item\n\n---";
    const note = read(text);
    expect(note.blocks.map((b) => b.type)).toEqual([
      ...["text", "text", "rule", "text", "text", "rule", "text", "rule"],
    ]);
    expect(encodeNote(note)).toBe(text);
    expect(texts(read(fresh(note)))).toEqual(texts(note));
  });

  it("writes one so that the line above stays text", () => {
    const note = read("One\n\n---");
    const joined = { blocks: [note.blocks[0], note.blocks[2]] };
    expect(encodeNote(joined)).toBe("One\n***");
  });

  it("is made by three dashes, also as the iPad joins them", () => {
    for (const typed of ["---", "—-", "***", "——"]) {
      const edit = typedRule(
        { blocks: [textBlock("a", "body", [{ text: typed, marks: 0 }])] },
        0,
        id,
      );
      expect(
        edit?.note.blocks.map((b) => b.type),
        typed,
      ).toEqual(["rule", "text"]);
      expect(edit?.caret).toEqual({ block: 1, offset: 0 });
    }
    expect(typedRule(read("--"), 0, id)).toBeNull();
    expect(typedRule(read("a---"), 0, id)).toBeNull();
  });
});

describe("callouts", () => {
  const TEXT = "> [!warning]- Mind the step\n> It is wet\n\n> A quote\n\n> [!tip]\n> Hold on";

  it("reads them and writes them back", () => {
    const note = read(TEXT);
    expect((note.blocks[0] as TextBlock).callout).toEqual({ type: "warning", fold: "-" });
    expect(blockText(note.blocks[0])).toBe("Mind the step");
    expect(encodeNote(note)).toBe(TEXT);
    expect(fresh(note)).toBe(TEXT);
    expect(calloutLines(note.blocks)).toEqual([
      { look: "warning", start: true, end: false },
      { look: "warning", start: false, end: true },
      null,
      { look: "tip", start: true, end: false },
      { look: "tip", start: false, end: true },
    ]);
  });

  it("keeps two apart, and words that only look like one", () => {
    const note = read("> [!note] A\n\n> [!note] B");
    expect(encodeNote({ blocks: [...note.blocks] })).toBe("> [!note] A\n\n> [!note] B");
    const words = { blocks: [textBlock("a", "quote", [{ text: "[!note] A", marks: 0 }])] };
    const back = read(fresh(words));
    expect((back.blocks[0] as TextBlock).callout).toBeUndefined();
    expect(blockText(back.blocks[0])).toBe("[!note] A");
  });

  it("knows Obsidian's other names", () => {
    expect(["FAQ", "bug", "hint", "my-own", "info|left"].map(calloutLook)).toEqual([
      ...["question", "danger", "tip", "note", "info"],
    ]);
  });

  it("is made by typing its opener, and by the button", () => {
    const typed = { blocks: [textBlock("a", "body", [{ text: "[!tip]rest", marks: 0 }])] };
    const made = typedCallout(typed, 0, 6);
    expect(made && encodeNote(made)).toBe("> [!tip] rest");
    expect(typedCallout(typed, 0, 5)).toBeNull();

    const note = read("One\nTwo\nThree");
    const on = toggleCallout(note, range(0, 1));
    expect(encodeNote(on)).toBe("> [!note] One\n> Two\n\nThree");
    expect(texts(toggleCallout(on, range(1)))).toEqual(["One", "Two", "Three"]);
    expect(encodeNote(toggleCallout(on, range(1)))).toBe("One\nTwo\nThree");
    expect(encodeNote(setCalloutType(on, 0, "danger"))).toBe("> [!danger] One\n> Two\n\nThree");
  });

  it("goes on from an empty title to what it says", () => {
    const edit = splitBlock(read("> [!note]"), { block: 0, offset: 0 }, id);
    expect(edit.note.blocks).toHaveLength(2);
    expect((edit.note.blocks[0] as TextBlock).callout).toBeDefined();
    expect((edit.note.blocks[1] as TextBlock).kind).toBe("quote");
    expect((edit.note.blocks[1] as TextBlock).callout).toBeUndefined();
  });
});

describe("a formula over several lines", () => {
  it("is one line of the note, and the file keeps its own", () => {
    const text = "Before\n$$\na = b \\\\\nc = d\n$$\nAfter";
    const note = read(text);
    expect(texts(note)).toEqual(["Before", "$$a = b \\\\ c = d$$", "After"]);
    expect(encodeNote(note)).toBe(text);
    expect(texts(read(fresh(note)))).toEqual(texts(note));
  });

  it("stays as it is where its lines cannot be joined", () => {
    for (const text of ["$$\na % note\nb\n$$", "$$\na", "$$\n$$"]) {
      expect(encodeNote(read(text))).toBe(text);
      expect(read(text).blocks.length, text).toBeGreaterThan(1);
    }
  });
});

describe("captions", () => {
  const image = (extra: Partial<ImageBlock>): ImageBlock => ({
    type: "image",
    id: "p",
    path: "a b.png",
    ...extra,
  });

  it("go with the picture, whatever they say", () => {
    for (const caption of ["A cat", "2024", "Fig. 1 | left", "300x200", "ends ]] here"]) {
      for (const width of [undefined, 300]) {
        const line = encodeNote({ blocks: [image({ caption, ...(width ? { width } : {}) })] });
        const back = read(line).blocks[0] as ImageBlock;
        expect(back.type, line).toBe("image");
        expect(back.caption, line).toBe(caption.replace("]]", "))"));
        if (width) expect(back.width).toBe(width);
      }
    }
  });

  it("leave a picture without one as it was", () => {
    for (const line of ["![[a.png]]", "![[a.png|300]]"]) {
      expect((read(line).blocks[0] as ImageBlock).caption).toBeUndefined();
      expect(fresh(read(line))).toBe(line);
    }
    expect(read("![[a.png|300x200]]").blocks[0].type).toBe("text");
  });
});

describe("words", () => {
  it("counts typed text, tables, captions and handwriting that was read", () => {
    expect(countWords("It's a 3.5-point plan — really")).toBe(5);
    expect(countWords("漢字 and カナ")).toBe(5);
    const note = read("# A title\nsee [[Plan|the plan]]\n\n| a | b c |\n| --- | --- |\n| d | |");
    expect(noteWords(note)).toBe(2 + 3 + 4);
  });
});

describe("moving lines", () => {
  const LIST = "# T\n- a\n\t- a1\n\t- a2\n- b\n- c";
  const at = (block: number): Parameters<typeof moveLines>[1] => range(block);
  const moved = (text: string, block: number, by: -1 | 1): string[] | null => {
    const out = moveLines(read(text), at(block), by);
    return out && texts(out.note);
  };

  it("takes an item's own items along, and steps over another's", () => {
    expect(moved(LIST, 1, 1)).toEqual(["T", "b", "a", "a1", "a2", "c"]);
    expect(moved(LIST, 4, -1)).toEqual(["T", "b", "a", "a1", "a2", "c"]);
    expect(moved(LIST, 3, -1)).toEqual(["T", "a", "a2", "a1", "b", "c"]);
  });

  it("stops at the title and at the end", () => {
    expect(moved(LIST, 1, -1)).toBeNull();
    expect(moved(LIST, 0, 1)).toBeNull();
    expect(moved(LIST, 5, 1)).toBeNull();
  });

  it("keeps the selection on what moved", () => {
    const out = moveLines(read("a\nb\nc\nd"), range(1, 2), 1);
    expect(out && texts(out.note)).toEqual(["a", "d", "b", "c"]);
    expect(out?.range).toEqual(range(2, 3));
  });

  it("moves a callout, a code block and a heading whole", () => {
    const note = read("> [!note] A\n> b\n\nx\n```\n1\n2\n```\n## H\nh1\n### H2\nh2\n## I");
    expect(groupAt(note.blocks, 1)).toEqual({ from: 0, to: 1 });
    expect(groupAt(note.blocks, 3)).toEqual({ from: 3, to: 4 });
    expect(headingGroup(note.blocks, 5)).toEqual({ from: 5, to: 8 });
    const next = moveGroup(note, { from: 5, to: 8 }, note.blocks.length);
    expect(texts(next).slice(-5)).toEqual(["I", "H", "h1", "H2", "h2"]);
    expect(moveGroup(note, { from: 5, to: 8 }, 7)).toBe(note);
  });
});
