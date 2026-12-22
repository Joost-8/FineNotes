import { describe, expect, it } from "vitest";
import {
  codeBlockAt,
  codeLanguage,
  codeSpans,
  codeText,
  languageName,
  leaveCode,
  setCodeLanguage,
  typedFence,
  withLanguage,
  wordsOutsideCode,
} from "../../src/model/note-code";
import {
  BOLD,
  CODE,
  blockText,
  closeCode,
  kindIn,
  levelIn,
  normalizeRuns,
  setKind,
  shortcutKind,
  shortcutLevel,
  textBlock,
  type TextBlock,
  type TextNote,
} from "../../src/model/text-note";
import { encodeNote, parseNoteFile } from "../../src/model/text-note-file";
import { encodeTable, setCell } from "../../src/model/note-table";

function read(text: string): TextNote {
  let n = 0;
  return parseNoteFile(text, () => `b${n++}`).note;
}
const fresh = (note: TextNote): string => encodeNote(note, { fresh: true });

describe("a code block's language", () => {
  it("is the fence's first word, its short name made whole", () => {
    expect(codeLanguage("python")).toBe("python");
    expect(codeLanguage("Py {1,3}")).toBe("python");
    expect(codeLanguage("js{2}")).toBe("javascript");
    expect(codeLanguage(undefined)).toBe("");
    expect(languageName("cpp")).toBe("C++");
    expect(languageName("zig")).toBe("zig");
  });

  it("changes for the whole block and nothing else", () => {
    const note = read("```python\na\nb\n```\nwords\n```\nc\n```");
    const next = setCodeLanguage(note, 1, "rust");
    expect(fresh(next)).toBe("```rust\na\nb\n```\nwords\n```\nc\n```");
    expect(fresh(setCodeLanguage(next, 0, ""))).toBe("```\na\nb\n```\nwords\n```\nc\n```");
    expect(setCodeLanguage(note, 2, "rust")).toBe(note);
  });

  it("does not join two blocks that now share it", () => {
    const note = read("```python\na\n```\n```rust\nb\n```");
    const next = setCodeLanguage(note, 1, "python");
    expect(fresh(next)).toBe("```python\na\n```\n```python\nb\n```");
    expect(codeBlockAt(next.blocks, 1)).toEqual({ from: 1, to: 1 });
  });

  it("splits where one block follows another", () => {
    const note = read("```python\na\nb\n```\n```rust\nc\n```");
    expect(codeBlockAt(note.blocks, 1)).toEqual({ from: 0, to: 1 });
    expect(codeText(note.blocks, 1)).toBe("a\nb");
    expect(codeText(note.blocks, 2)).toBe("c");
  });

  it("leaves what follows it on the fence", () => {
    expect(withLanguage("python {1,3}", "rust")).toBe("rust {1,3}");
    expect(withLanguage(undefined, "rust")).toBe("rust");
    expect(withLanguage('py title="x"', "")).toBe("");
  });

  it("ends at the closing fence, or at a second empty line", () => {
    const at = (note: TextNote, block: number, offset = 0): ReturnType<typeof leaveCode> =>
      leaveCode(note, { block, offset });
    const typed = read("````python\nx = 1\n```\n````");
    const left = at(typed, 1, 3);
    expect(left && fresh(left.note)).toBe("```python\nx = 1\n```\n");
    expect(left?.caret).toEqual({ block: 1, offset: 0 });
    const empty = read("```\nx\n\n\n```");
    expect(at(empty, 1)).toBeNull();
    const out = at(empty, 2);
    expect(out && fresh(out.note)).toBe("```\nx\n```\n");
    expect(out?.caret).toEqual({ block: 1, offset: 0 });
    // A line with code under it, or one that only holds code, goes on.
    expect(at(read("```\nx\n\n\ny\n```"), 2)).toBeNull();
    expect(at(read("```\nx\n```"), 0, 1)).toBeNull();
    expect(at(read("words"), 0)).toBeNull();
  });

  it("is typed as an opening fence", () => {
    expect(typedFence("```")).toBe("");
    expect(typedFence("```python")).toBe("python");
    expect(typedFence("``` c++ ")).toBe("c++");
    expect(typedFence("```a b")).toBeNull();
    expect(typedFence("``")).toBeNull();
  });
});

describe("a code block's colours", () => {
  it("cuts a token at each line break", () => {
    const spans = codeSpans([
      { type: "keyword", content: "def" },
      " f(",
      { type: "string", content: '"a\nbc"' },
      ")",
    ]);
    expect(spans).toEqual([
      { line: 0, from: 0, to: 3, colour: "keyword" },
      { line: 0, from: 6, to: 8, colour: "string" },
      { line: 1, from: 0, to: 3, colour: "string" },
    ]);
  });

  it("colours what is inside a token of no colour, and gives the rest its outer one", () => {
    const spans = codeSpans({
      type: "template-string",
      content: ["a", { type: "interpolation", content: [{ type: "number", content: "1" }, "b"] }],
    });
    expect(spans.map((s) => [s.from, s.to, s.colour])).toEqual([
      [0, 1, "string"],
      [1, 2, "value"],
      [2, 3, "string"],
    ]);
  });
});

describe("code inside a line", () => {
  it("is a mark, and is written back as it was", () => {
    for (const [line, text] of [
      ["run `npm i` now", "run npm i now"],
      ["**a `b` c**", "a b c"],
      ["``a ` b``", "a ` b"],
      ["`` `a` ``", "`a`"],
      ["`a*b_c\\`", "a*b_c\\"],
    ]) {
      const note = read(line);
      const block = note.blocks[0] as TextBlock;
      expect(block.runs.some((run) => run.marks & CODE)).toBe(true);
      expect(blockText(block)).toBe(text);
      expect(blockText(read(fresh(note)).blocks[0]), line).toBe(blockText(block));
    }
  });

  it("keeps its own spaces when the line around it is written again", () => {
    for (const span of ["` `", "`, `", "`git `", "`  a  `", "`` ` ``"]) {
      const line = `Use ${span} as separator`;
      expect(fresh(read(line)), line).toBe(line);
    }
  });

  it("keeps its stars and links as they are typed", () => {
    const block = read("see `[[a]] **b**` and [[c]]").blocks[0] as TextBlock;
    expect(blockText(block)).toBe("see [[a]] **b** and [[c]]");
    expect(wordsOutsideCode(block)).toBe(`see ${" ".repeat(11)} and [[c]]`);
  });

  it("is made by the second tick", () => {
    const note: TextNote = {
      blocks: [
        textBlock("a", "body", [
          { text: "run `npm", marks: 0 },
          { text: " i", marks: BOLD },
        ]),
      ],
    };
    const edit = closeCode(note, { block: 0, offset: 10 });
    expect((edit?.note.blocks[0] as TextBlock).runs).toEqual([
      { text: "run ", marks: 0 },
      { text: "npm", marks: CODE },
      { text: " i", marks: CODE | BOLD },
    ]);
    expect(edit?.caret).toEqual({ block: 0, offset: 9 });
  });

  it("is not made of nothing, in a code block, or from a fence being typed", () => {
    const at = (text: string, kind: "body" | "mono" = "body"): unknown =>
      closeCode(
        { blocks: [textBlock("a", kind, [{ text, marks: 0 }])] },
        { block: 0, offset: text.length },
      );
    expect(at("a`")).toBeNull();
    expect(at("``")).toBeNull();
    expect(at("``a")).toBeNull();
    expect(at("no tick")).toBeNull();
    expect(at("`a", "mono")).toBeNull();
  });

  it("comes back from the file whatever its text holds", () => {
    let seed = 7;
    const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const parts = ["`", "``", " ", "*", "a", "b", "\\", "[[", "]]", "=", "_", "|", "<", "1. "];
    for (let i = 0; i < 4000; i++) {
      const runs = normalizeRuns(
        Array.from({ length: 1 + next(4) }, () => ({
          text: Array.from({ length: 1 + next(5) }, () => parts[next(parts.length)]).join(""),
          marks: next(2) ? CODE : next(2) ? BOLD : 0,
        })),
      );
      const note: TextNote = { blocks: [textBlock("a", "body", runs)] };
      const back = read(fresh(note)).blocks[0] as TextBlock;
      // Markdown strips a line's own outer spaces; what is inside must all come back.
      const what = JSON.stringify(runs);
      expect(blockText(back).trim(), what).toBe(blockText(note.blocks[0]).trim());
      // The code, too, letter for letter, unless a link before it would have swallowed its ticks.
      const code = (block: TextBlock): string[] =>
        block.runs.filter((run) => run.marks & CODE).map((run) => run.text);
      if (code(back).length === 0 && /\[\[|\]/.test(what)) continue;
      expect(code(back), what).toEqual(code(note.blocks[0] as TextBlock));
    }
  });
});

describe("headings 4 to 6", () => {
  const range = { start: { block: 0, offset: 0 }, end: { block: 0, offset: 0 } };
  it("are set, changed and switched off as the other styles are", () => {
    let note: TextNote = { blocks: [textBlock("a", "body", [{ text: "x", marks: 0 }])] };
    note = setKind(note, range, "subheading", 5);
    expect(levelIn(note, range)).toBe(5);
    expect(fresh(note)).toBe("##### x");
    note = setKind(note, range, "subheading", 4);
    expect(fresh(note)).toBe("#### x");
    expect(fresh(setKind(note, range, "subheading"))).toBe("### x");
    expect(kindIn(setKind(note, range, "subheading", 4), range)).toBe("body");
  });

  it("are typed as in Markdown", () => {
    expect(shortcutKind("body", "#####")).toBe("subheading");
    expect(shortcutLevel("#####")).toBe(5);
    expect(shortcutLevel("###")).toBeUndefined();
    expect(shortcutKind("body", "#######")).toBeNull();
  });
});

describe("a line break in a table's cell", () => {
  it("is a <br> in the file", () => {
    const block = read("| a | b |\n| --- | --- |\n| 1 | 2 |").blocks[0];
    if (block.type !== "table") throw new Error("no table");
    const next = setCell(block, 1, 0, "one\ntwo");
    expect(encodeTable(next)).toEqual(["| a | b |", "| --- | --- |", "| one<br>two | 2 |"]);
    expect(read(encodeTable(next).join("\n")).blocks[0]).toMatchObject({ rows: next.rows });
  });

  it("is read from any way of writing it, and a row not edited is kept", () => {
    const text = "| a | b |\n| --- | --- |\n| 1 <br/> 2 | x<BR>y |";
    const note = read(text);
    const block = note.blocks[0];
    expect(block.type === "table" && block.rows[1]).toEqual(["1\n2", "x\ny"]);
    expect(encodeNote(note)).toBe(text);
  });
});
