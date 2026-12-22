import { describe, expect, it } from "vitest";
import { findMarks, shownText } from "../../src/model/note-links";
import { moveLines } from "../../src/model/note-move";
import {
  blockText,
  captioned,
  removeBlock,
  textBlock,
  typedFormula,
  type ImageBlock,
  type TextBlock,
  type TextNote,
} from "../../src/model/text-note";
import { buildNoteFile, encodeNote, parseNoteFile } from "../../src/model/text-note-file";

let n = 0;
const id = (): string => `n${++n}`;
const read = (text: string): TextNote => parseNoteFile(text, id).note;
const texts = (note: TextNote): string[] => note.blocks.map((b) => blockText(b) || b.type);
/** The note with `more` typed at the end of line `index`. */
const typed = (note: TextNote, index: number, more: string): TextNote => {
  const block = note.blocks[index] as TextBlock;
  const blocks = note.blocks.slice();
  blocks[index] = textBlock(block.id, block.kind, [...block.runs, { text: more, marks: 0 }], block);
  return { blocks };
};

describe("an escaped dollar", () => {
  const line = "It costs \\$20 to US\\$ now";

  it("is money, not a formula, and stays escaped when its line is typed in", () => {
    const note = read(`# T\n${line}`);
    const text = blockText(note.blocks[1]);
    expect(findMarks(text).map((m) => m.kind)).toEqual(["escape", "escape"]);
    expect(shownText(text)).toBe("It costs $20 to US$ now");
    expect(encodeNote(typed(note, 1, "!"))).toBe(`# T\n${line}!`);
  });

  it("stays so beside bold words and code", () => {
    const mixed = "**\\$5** and `x` and \\$6";
    const note = read(`# T\n${mixed}`);
    expect(encodeNote(typed(note, 1, "!"))).toBe(`# T\n${mixed}!`);
  });
});

describe("what a file could read as something else", () => {
  it("keeps two callouts two when what stood between them goes", () => {
    const note = read("> [!note] A\n- item\n> [!tip] B");
    const text = encodeNote(removeBlock(note, 1));
    const again = read(text);
    expect(again.blocks.map((b) => (b.type === "text" ? b.callout?.type : null))).toEqual([
      "note",
      "tip",
    ]);
  });

  it("never turns the top of a note into properties", () => {
    let note = read("intro\n\n---\nA\n\n---\nB");
    while (note.blocks[0].type !== "rule") note = removeBlock(note, 0);
    const text = buildNoteFile("", note);
    const again = parseNoteFile(text, id);
    expect(again.frontmatter).toBe("");
    expect(texts(again.note)).toContain("A");
  });

  it("holds a caption's brackets as round ones, on the page too", () => {
    const image: ImageBlock = { type: "image", id: "i", path: "a.png" };
    const next = captioned(image, "See [1] ok");
    expect(next.caption).toBe("See (1) ok");
    expect(encodeNote({ blocks: [next] })).toContain("![[a.png|See (1) ok]]");
  });
});

describe("a formula typed over lines", () => {
  it("becomes one when it is closed", () => {
    const note = read("# T\n$$\nx^2\n+ 1\n$$");
    const lines = ["$$", "x^2", "+ 1", "$$"].map((text) =>
      textBlock(id(), "body", [{ text, marks: 0 }]),
    );
    const open: TextNote = { blocks: [note.blocks[0], ...lines] };
    const edit = typedFormula(open, 4, id);
    expect(edit && texts(edit.note)).toEqual(["T", "$$x^2 + 1$$", "text"]);
    expect(edit?.caret).toEqual({ block: 2, offset: 0 });
    expect(typedFormula(open, 1, id)).toBeNull();
  });
});

describe("moving a folded heading", () => {
  it("takes what it hides along", () => {
    const note = read("## A\nin a\n## B\nin b");
    const range = { start: { block: 2, offset: 0 }, end: { block: 2, offset: 0 } };
    const moved = moveLines(note, range, -1, new Set([note.blocks[2].id]));
    expect(moved && texts(moved.note)).toEqual(["A", "B", "in b", "in a"]);
  });
});
