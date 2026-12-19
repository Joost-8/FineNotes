import { describe, expect, it } from "vitest";
import { blockText, type TextBlock, type TextNote } from "../../src/model/text-note";
import { encodeNote, parseNoteFile } from "../../src/model/text-note-file";
import { findInNote, firstFrom, replaceHits } from "../../src/search/note-find";
import { notePageText } from "../../src/search/note-search";

function read(text: string): TextNote {
  let n = 0;
  return parseNoteFile(text, () => `b${n++}`).note;
}

const TEXT = [
  "# Sets",
  "A set and **another set**, set.",
  "",
  "| Set | Size |",
  "| --- | --- |",
  "| the set A | 3 |",
  "",
  "last set",
].join("\n");

function withInk(): TextNote {
  const note = read(TEXT);
  const ink = {
    type: "ink" as const,
    id: "ink",
    height: 200,
    strokes: [],
    reading: { text: "a set drawn", of: "h" },
  };
  return { blocks: [...note.blocks.slice(0, 2), ink, ...note.blocks.slice(2)] };
}

describe("finding in a note", () => {
  it("finds typed words, cells and handwriting in the order they are read", () => {
    const { hits, exact } = findInNote(withInk(), "SET");
    expect(exact).toBe(true);
    const kinds = ["text", "text", "text", "text", "ink", "cell", "cell", "text"];
    expect(hits.map((hit) => hit.kind)).toEqual(kinds);
    const blocks = hits.map((hit) => hit.block);
    expect(blocks).toEqual([...blocks].sort((a, b) => a - b));
  });

  it("finds nothing for no words, and several words one by one when they are apart", () => {
    const note = read(TEXT);
    expect(findInNote(note, "  ")).toEqual({ hits: [], exact: false });
    expect(findInNote(note, "nowhere").hits).toEqual([]);
    expect(findInNote(note, "another set")).toMatchObject({ exact: true, hits: [{ block: 1 }] });
    expect(findInNote(note, "last another").exact).toBe(false);
  });

  it("starts at what is on screen, else at the top", () => {
    const { hits } = findInNote(read(TEXT), "set");
    expect(hits[firstFrom(hits, 1)].block).toBe(1);
    expect(firstFrom(hits, 99)).toBe(0);
  });

  it("reads a table's cells in every search", () => {
    expect(notePageText(read(TEXT)).sources[0].text).toContain("the set A");
  });
});

describe("replacing", () => {
  it("replaces every place and leaves the marks, the cells and the drawings", () => {
    const note = withInk();
    const done = replaceHits(note, findInNote(note, "set").hits, "group");
    expect(done.count).toBe(7);
    expect(done.note.blocks[2]).toBe(note.blocks[2]);
    const words = { blocks: done.note.blocks.filter((b) => b.type !== "ink") };
    expect(encodeNote(words)).toBe(
      TEXT.replace(/set\b/g, "group").replace("Sets", "groups").replace("| Set |", "| group |"),
    );
  });

  it("replaces one and no other", () => {
    const note = read(TEXT);
    const { hits } = findInNote(note, "set");
    const done = replaceHits(note, hits.slice(2, 3), "");
    expect(blockText(done.note.blocks[1])).toBe("A set and another , set.");
    expect((done.note.blocks[1] as TextBlock).runs[1]).toEqual({ text: "another ", marks: 1 });
    expect(done.note.blocks[0]).toBe(note.blocks[0]);
  });

  it("keeps what words say outside the match, accents and all", () => {
    const note = read("Le café, un CAFE, des cafés");
    const done = replaceHits(note, findInNote(note, "cafe").hits, "thé");
    expect(blockText(done.note.blocks[0])).toBe("Le thé, un thé, des thés");
  });
});
