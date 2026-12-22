import { describe, expect, it } from "vitest";
import { blockText, type TextBlock, type TextNote } from "../../src/model/text-note";
import { encodeNote, parseNoteFile } from "../../src/model/text-note-file";
import { canReplace, findInNote, firstFrom, replaceHits } from "../../src/search/note-find";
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
    const hits = findInNote(withInk(), "SET");
    expect(hits.filter(canReplace)).toHaveLength(7);
    const kinds = ["text", "text", "text", "text", "ink", "cell", "cell", "text"];
    expect(hits.map((hit) => hit.kind)).toEqual(kinds);
    const blocks = hits.map((hit) => hit.block);
    expect(blocks).toEqual([...blocks].sort((a, b) => a - b));
  });

  it("finds nothing for no words, and several words one by one when they are apart", () => {
    const note = read(TEXT);
    expect(findInNote(note, "  ")).toEqual([]);
    expect(findInNote(note, "nowhere")).toEqual([]);
    expect(findInNote(note, "another set")).toMatchObject([{ block: 1, same: true }]);
    const apart = findInNote(note, "last another");
    expect(apart).toHaveLength(2);
    expect(apart.some(canReplace)).toBe(false);
  });

  it("takes no phrase from the end of one line and the start of the next", () => {
    const note = read("About a set\ntheory of it\n\n| Set | Size |\n| --- | --- |\n");
    expect(findInNote(note, "set theory").length).toBeGreaterThan(0);
    expect(findInNote(note, "set size").length).toBeGreaterThan(0);
    expect(findInNote(note, "set size").some(canReplace)).toBe(false);
  });

  it("starts at what is on screen, else at the top", () => {
    const hits = findInNote(read(TEXT), "set");
    expect(hits[firstFrom(hits, 1)].block).toBe(1);
    expect(firstFrom(hits, 99)).toBe(0);
  });

  it("reads a table's cells in every search", () => {
    expect(notePageText(read(TEXT)).sources[0].text).toContain("the set A");
  });
});

describe("a picture's caption", () => {
  it("is found and replaced like the text", () => {
    const note = read("a set\n\n![[a.png|The set here|300]]");
    const hits = findInNote(note, "set");
    expect(hits.map((hit) => hit.kind)).toEqual(["text", "caption"]);
    const done = replaceHits(note, hits, "bag");
    expect(done.count).toBe(2);
    expect(encodeNote(done.note)).toContain("![[a.png|The bag here|300]]");
    expect(notePageText(note).sources[0].text).toBe("a set\nThe set here");
  });
});

describe("replacing", () => {
  it("replaces every place and leaves the marks, the cells and the drawings", () => {
    const note = withInk();
    const done = replaceHits(note, findInNote(note, "set"), "group");
    expect(done.count).toBe(7);
    expect(done.note.blocks[2]).toBe(note.blocks[2]);
    const words = { blocks: done.note.blocks.filter((b) => b.type !== "ink") };
    expect(encodeNote(words)).toBe(
      TEXT.replace(/set\b/g, "group").replace("Sets", "groups").replace("| Set |", "| group |"),
    );
  });

  it("replaces one and no other", () => {
    const note = read(TEXT);
    const done = replaceHits(note, findInNote(note, "set").slice(2, 3), "");
    expect(blockText(done.note.blocks[1])).toBe("A set and another , set.");
    expect((done.note.blocks[1] as TextBlock).runs[1]).toEqual({ text: "another ", marks: 1 });
    expect(done.note.blocks[0]).toBe(note.blocks[0]);
  });

  it("keeps what words say outside the match, accents and all", () => {
    const note = read("Le café, un CAFE, des cafés");
    const done = replaceHits(note, findInNote(note, "cafe"), "thé");
    expect(blockText(done.note.blocks[0])).toBe("Le thé, un thé, des thés");
  });

  it("replaces only what was typed, not what a search finds near enough", () => {
    const after = (line: string, query: string, text: string): string => {
      const note = read(line);
      return blockText(replaceHits(note, findInNote(note, query), text).note.blocks[0]);
    };
    const apart = "Something new. York is old.";
    expect(after(apart, "new york", "Boston")).toBe(apart);
    expect(after("In New  York now", "new york", "Boston")).toBe("In Boston now");
    expect(after("that and have", "ha ha", "x")).toBe("that and have");
    expect(after("he said ha ha!", "ha ha", "x")).toBe("he said x!");
    expect(after("a cat, concatenate", "cat ", "dog")).toBe("a dog, concatenate");
    expect(after("a cat, concatenate", "cat", "dog")).toBe("a dog, condogenate");
  });
});
